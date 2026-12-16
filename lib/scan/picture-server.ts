import "server-only";

import { consumeRateLimit } from "@/lib/comps/rate-limit";
import { isAdmin } from "@/lib/safety/admin";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { scanPreviewAllowed } from "./confirm";
import { hashToBigintText } from "./photo-hash";
import type { PictureCard, ScanFeedback } from "./picture";
import type { FeedbackRouteDeps, IdentifyRouteDeps } from "./picture-respond";

/**
 * The picture match's server side: the CardSight call, the memory of confirmed cards and the
 * month's call count. The key is read here, from the server's environment, and goes nowhere but
 * the X-API-Key header of that one call. The two tables come from
 * supabase/migrations/20261215120000_scan_feedback.sql; until it is applied every read and write
 * here fails quietly, and the scan reads the card's text as before.
 */

const CARDSIGHT_URL = "https://api.cardsight.ai/v1/identify/card";
const WINDOW_MS = 10 * 60 * 1000;
/** Per collector per 10 minutes: one per scan, the same bound as the other scan routes. */
const IDENTIFY_LIMIT = 60;
const FEEDBACK_LIMIT = 60;

async function askCardSight(image: Blob, apiKey: string, signal: AbortSignal): Promise<unknown> {
  const form = new FormData();
  form.set("image", image, "front.jpg");
  const response = await fetch(CARDSIGHT_URL, { method: "POST", cache: "no-store", signal, headers: { "X-API-Key": apiKey }, body: form });
  // Over the plan's limit (429), a bad key, their outage: all one thing to the scan, which carries on without it.
  if (!response.ok) throw new Error(`status ${response.status}`);
  return response.json();
}

async function remember(hash: string, maxDistance: number): Promise<PictureCard | null> {
  const client = createSupabaseAdmin();
  const value = hashToBigintText(hash);
  if (!client || value === null) return null;
  const { data, error } = await client.rpc("match_scan_feedback", { p_hash: value, p_max_distance: maxDistance });
  if (error || !Array.isArray(data) || data.length === 0) return null;
  const row = data[0] as { player_name?: unknown; sport?: unknown; year_label?: unknown; set_brand?: unknown; card_number?: unknown };
  if (typeof row.player_name !== "string" || typeof row.year_label !== "string" || typeof row.set_brand !== "string") return null;
  return {
    playerName: row.player_name,
    year: row.year_label,
    setBrand: row.set_brand,
    cardNumber: typeof row.card_number === "string" ? row.card_number : "",
    ...(typeof row.sport === "string" && row.sport ? { sport: row.sport } : {}),
  };
}

async function countCall(month: string, limit: number): Promise<number | "stop" | "unavailable"> {
  const client = createSupabaseAdmin();
  if (!client) return "unavailable";
  const { data, error } = await client.rpc("count_cardsight_call", { p_month: month, p_limit: limit });
  if (error || typeof data !== "number") return "unavailable";
  return data < 0 ? "stop" : data;
}

async function saveFeedback(userId: string, feedback: ScanFeedback): Promise<void> {
  const client = createSupabaseAdmin();
  const hash = hashToBigintText(feedback.hash);
  if (!client || hash === null) throw new Error("not stored");
  const { error } = await client.from("scan_feedback").insert({
    user_id: userId,
    image_hash: hash,
    player_name: feedback.playerName,
    sport: feedback.sport,
    year_label: feedback.yearLabel,
    set_brand: feedback.setBrand,
    card_number: feedback.cardNumber,
    parallel: feedback.parallel,
    grade_company: feedback.gradeCompany,
    grade: feedback.grade,
    source: feedback.source,
    was_corrected: feedback.wasCorrected,
    cardsight_confidence: feedback.confidence,
  });
  if (error) throw new Error("not stored");
}

export function serverIdentifyDeps(userId: () => Promise<string | null>): IdentifyRouteDeps {
  return {
    enabled: () => scanPreviewAllowed(),
    userId,
    allow: (id) => consumeRateLimit(id, "scan_identify", WINDOW_MS, IDENTIFY_LIMIT),
    isAdmin: (id) => isAdmin(id),
    apiKey: () => process.env.CARDSIGHT_API_KEY?.trim() ?? "",
    remember,
    count: countCall,
    ask: askCardSight,
    now: Date.now,
    // Counts and timings only, for the Vercel log.
    log: (event) => console.info("[scan-picture]", JSON.stringify(event)),
  };
}

export function serverFeedbackDeps(userId: () => Promise<string | null>): FeedbackRouteDeps {
  return {
    enabled: () => scanPreviewAllowed(),
    userId,
    allow: (id) => consumeRateLimit(id, "scan_feedback", WINDOW_MS, FEEDBACK_LIMIT),
    save: saveFeedback,
  };
}
