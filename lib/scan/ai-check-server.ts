import "server-only";

import { loadChecklistsFor } from "@/lib/cards/checklist-load";
import { parallelMatchKey } from "@/lib/cards/parallels";
import { loadProductData, type ProductParallel } from "@/lib/cards/product-data";
import { consumeRateLimit } from "@/lib/comps/rate-limit";
import { makeTeamCheck } from "@/lib/social/team-check-server";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import type { AiCheckCard } from "./ai-check";
import type { AiCheckRouteDeps, AiModelInput, AiModelReply } from "./ai-check-respond";
import { aiCheckFor, aiCheckSettings } from "./ai-check-settings";
import { AI_LEDGER_SUBJECT, AI_MAX_OUTPUT_TOKENS, AI_USER_DAILY_LIMIT, AI_USER_DAY_BUCKET, type LedgerStore } from "./ai-spend";
import { scanPreviewAllowed } from "./confirm";
import { sectionVersionsFor, versionOptionsFor } from "./match";

/**
 * The photo check's server side: the settings, the model call and the month's ledger.
 * Nothing here runs unless SCAN_AI_CHECK is "1" or "test" and a key is set (aiCheckSettings).
 */

const MESSAGES_URL = "https://api.anthropic.com/v1/messages";
const API_VERSION = "2026-10-21";
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * One call to the Claude Messages API over plain fetch (no SDK: the repo takes no new packages).
 * The answer is held to the JSON schema, so the version can only be a name on the list or
 * "Not sure". No retries: a failure falls back to the picker.
 */
async function askModel(input: AiModelInput, apiKey: string): Promise<AiModelReply> {
  const response = await fetch(MESSAGES_URL, {
    method: "POST",
    cache: "no-store",
    signal: input.signal,
    headers: { "content-type": "application/json", "x-api-key": apiKey, "anthropic-version": API_VERSION },
    body: JSON.stringify({
      model: input.model,
      max_tokens: AI_MAX_OUTPUT_TOKENS,
      system: input.system,
      output_config: { effort: "medium", format: { type: "json_schema", schema: input.schema } },
      messages: [
        {
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: input.image.mediaType, data: input.image.data } },
            { type: "text", text: input.text },
          ],
        },
      ],
    }),
  });
  if (!response.ok) return { kind: "rejected", status: response.status };
  const body = (await response.json()) as {
    content?: { type?: string; text?: string }[];
    stop_reason?: string | null;
    usage?: { input_tokens?: number; output_tokens?: number; cache_creation_input_tokens?: number; cache_read_input_tokens?: number };
  };
  const text = (body.content ?? [])
    .filter((block) => block?.type === "text" && typeof block.text === "string")
    .map((block) => block.text)
    .join("");
  const usage = body.usage;
  return {
    kind: "reply",
    text,
    stopReason: body.stop_reason ?? null,
    usage:
      usage && typeof usage.input_tokens === "number" && typeof usage.output_tokens === "number"
        ? { inputTokens: usage.input_tokens + (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0), outputTokens: usage.output_tokens }
        : null,
  };
}

/**
 * The month's totals, kept in anon_rate_limits (a table we already have): subject "global:scan_ai",
 * one row per counter per month, the month's first instant as its window. No migration. The daily
 * prune of that table skips this subject (lib/comps/rate-limit.ts), so past months stay as a record.
 */
function ledgerStore(): LedgerStore | null {
  const client = createSupabaseAdmin();
  if (!client) return null;
  return {
    async read(counter, month) {
      const { data, error } = await client
        .from("anon_rate_limits")
        .select("count")
        .eq("subject", AI_LEDGER_SUBJECT)
        .eq("bucket", counter)
        .eq("window_start", month)
        .maybeSingle();
      if (error) return { value: null, error: error.message };
      return { value: data && typeof data.count === "number" ? data.count : null };
    },
    async set(counter, month, from, to) {
      if (from == null) {
        const { error } = await client.from("anon_rate_limits").insert({ subject: AI_LEDGER_SUBJECT, bucket: counter, window_start: month, count: to });
        if (!error) return { ok: true };
        return { ok: false, conflict: error.code === "23505" };
      }
      const { data, error } = await client
        .from("anon_rate_limits")
        .update({ count: to })
        .eq("subject", AI_LEDGER_SUBJECT)
        .eq("bucket", counter)
        .eq("window_start", month)
        .eq("count", from)
        .select("count");
      if (error) return { ok: false, conflict: false };
      return (data?.length ?? 0) > 0 ? { ok: true } : { ok: false, conflict: true };
    },
  };
}

const key = (name: string) => parallelMatchKey(name) || name.trim().toLowerCase();

/** Every version our own checklist files list for this card and set: its own section's, and the set's. */
async function checklistVersions(card: AiCheckCard): Promise<ProductParallel[]> {
  const [products, checklists] = await Promise.all([loadProductData(), loadChecklistsFor({ years: [card.yearLabel], setBrand: card.setBrand, sport: card.sport })]);
  const out: ProductParallel[] = [];
  for (const option of [...sectionVersionsFor(card, checklists), ...versionOptionsFor(products, card, checklists)]) {
    if (!out.some((item) => key(item.name) === key(option.name))) out.push(option);
  }
  return out;
}

/** The team's accounts: the team badge list (lib/social/team-badge.ts), by the account's username. */
const isTeam = makeTeamCheck();

/**
 * Whether the photo check runs for this collector, asked by both routes: everyone when
 * SCAN_AI_CHECK is "1", the team's accounts when it is "test", no one otherwise.
 */
export function aiCheckAllowedFor(userId: string): Promise<boolean> {
  return aiCheckFor(userId, aiCheckSettings(), isTeam);
}

export function serverAiCheckDeps(userId: () => Promise<string | null>): AiCheckRouteDeps {
  const settings = aiCheckSettings();
  return {
    enabled: () => scanPreviewAllowed() && settings.mode !== "off",
    userId,
    allowedUser: aiCheckAllowedFor,
    allow: (id) => consumeRateLimit(id, AI_USER_DAY_BUCKET, DAY_MS, AI_USER_DAILY_LIMIT),
    checklist: checklistVersions,
    model: settings.model,
    capMicro: settings.capMicro,
    ledger: settings.mode !== "off" ? ledgerStore() : null,
    ask: (input) => askModel(input, settings.apiKey),
    now: Date.now,
    // Counts only, for the Vercel log: how often it settles, how long it takes, what it costs.
    log: (event) => console.info("[scan-ai]", JSON.stringify(event)),
  };
}
