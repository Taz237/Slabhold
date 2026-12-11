import { parallelMatchKey } from "@/lib/cards/parallels";
import type { ProductParallel } from "@/lib/cards/product-data";
import { aiCheckRequestFromBody, listedChoices, settleFromAnswer, type AiCheckCard, type AiCheckOpenReason, type AiCheckOutcome } from "./ai-check";
import { AI_CHECK_SYSTEM, aiCheckAnswerFromText, aiCheckSchema, aiCheckUserText } from "./ai-check-prompt";
import { aiCostMicro, aiWorstCaseMicro, reserveAiSpend, settleAiSpend, type AiUsage, type LedgerStore } from "./ai-spend";
import { looksLikeSlabLabel } from "./slab-label";

/** What one model call is given. The photo is passed through and never kept or logged. */
export type AiModelInput = {
  model: string;
  system: string;
  text: string;
  image: { mediaType: "image/jpeg" | "image/png"; data: string };
  schema: ReturnType<typeof aiCheckSchema>;
  signal: AbortSignal;
};

/**
 * What came back. "reply": the model answered (it is billed). "rejected": the service turned the
 * request away before running it (an error status: not billed). A throw is a call that may or may
 * not have run: it is counted as if it did.
 */
export type AiModelReply = { kind: "reply"; text: string; stopReason: string | null; usage: AiUsage | null } | { kind: "rejected"; status: number };

export type AiCheckRouteDeps = {
  /** The scanner is on, SCAN_AI_CHECK is "1" or "test" and a key is set. Anything less: the route doesn't exist. */
  enabled: () => boolean;
  userId: () => Promise<string | null>;
  /**
   * Whether the check runs for this collector (aiCheckFor): everyone on "1", the listed test usernames
   * on "test". False: the route doesn't exist for them, and nothing is read, called or spent.
   * Left out: everyone.
   */
  allowedUser?: (userId: string) => Promise<boolean>;
  /** This collector's daily allowance. False (or a store that can't be read): no call. */
  allow: (userId: string) => Promise<boolean>;
  /** Our own checklist's versions for this card and set. Empty: we have no list, so nothing is asked. */
  checklist: (card: AiCheckCard) => Promise<ProductParallel[]>;
  model: string;
  capMicro: number;
  /** The month's running total. Null (no store): no call. */
  ledger: LedgerStore | null;
  ask: (input: AiModelInput) => Promise<AiModelReply>;
  now: () => number;
  timeoutMs?: number;
  /** Counts only: the outcome, the model, how long it took and what it cost. Never the photo, the card or the collector. */
  log?: (event: { outcome: "settled" | AiCheckOpenReason; model: string; choices: number; ms: number; costMicro: number }) => void;
};

/** One call, no retries: past this the collector is already looking at the picker. */
export const AI_CHECK_TIMEOUT_MS = 12_000;

const PRIVATE = { "Cache-Control": "private, no-store" };
const key = (name: string) => parallelMatchKey(name) || name.trim().toLowerCase();

function open(reason: AiCheckOpenReason): Response {
  return Response.json({ status: "open", reason } satisfies AiCheckOutcome, { headers: PRIVATE });
}

/**
 * The versions the model is asked about: the phone's choices our checklist also has, fitted to
 * what the card printed. A numbered card keeps only versions at its print run, and a numbered card
 * or an autograph is never offered an unnumbered Base (the picker's own rules, version-list.ts).
 */
function choicesFor(card: AiCheckCard, offered: readonly ProductParallel[], checklist: readonly ProductParallel[]): ProductParallel[] {
  const listed = listedChoices(offered, checklist);
  const neverPlain = card.serialRun != null || card.isAuto;
  return listed.filter((option) => {
    if (card.serialRun != null && !(option.runVaries || option.serialRun === card.serialRun)) return false;
    return !(neverPlain && option.serialRun == null && !option.runVaries && key(option.name) === "base");
  });
}

/**
 * POST /api/scan/version: the photo check. The front photo, the card as the scan knows it, and
 * the versions "Which version?" shows. Answers { status: "settled", version } only for a confident
 * pick from our own list; everything else is { status: "open", reason } and the collector picks,
 * as today. Signed-in collectors only. The photo goes to the model and nowhere else.
 */
export async function respondAiCheck(request: Request, deps: AiCheckRouteDeps): Promise<Response> {
  if (!deps.enabled()) return Response.json({ error: "Not found" }, { status: 404 });
  const userId = await deps.userId();
  if (!userId) return Response.json({ error: "Log in to scan" }, { status: 401 });
  if (deps.allowedUser && !(await deps.allowedUser(userId).catch(() => false))) return Response.json({ error: "Not found" }, { status: 404 });
  const body = aiCheckRequestFromBody(await request.json().catch(() => null));
  if (!body) return Response.json({ error: "A photo, the card and its versions are required" }, { status: 400 });

  const started = deps.now();
  const done = (outcome: AiCheckOutcome, choices: number, costMicro: number): Response => {
    deps.log?.({ outcome: outcome.status === "settled" ? "settled" : outcome.reason, model: deps.model, choices, ms: deps.now() - started, costMicro });
    return Response.json(outcome, { headers: PRIVATE });
  };

  const { card } = body;
  // A slab's label names its version, and the label wins: a slab is never sent to the model.
  if (looksLikeSlabLabel(body.lines)) return open("not_eligible");
  if (!card.playerName || !card.yearLabel || !card.setBrand) return open("not_eligible");
  const checklist = await deps.checklist(card).catch(() => []);
  const choices = choicesFor(card, body.choices, checklist);
  if (choices.length < 2 || choices.every((option) => key(option.name) === "base")) return open("not_eligible");

  if (!(await deps.allow(userId).catch(() => false))) return open("limit");
  if (!deps.ledger) return open("error");
  const text = aiCheckUserText(card, choices);
  const reservation = await reserveAiSpend(deps.ledger, {
    now: started,
    capMicro: deps.capMicro,
    worstCaseMicro: aiWorstCaseMicro(deps.model, AI_CHECK_SYSTEM.length + text.length + JSON.stringify(aiCheckSchema(choices)).length),
  });
  if (!reservation.ok) return done({ status: "open", reason: reservation.reason }, choices.length, 0);

  const comma = body.image.indexOf(",");
  const timer = new AbortController();
  const timeout = setTimeout(() => timer.abort(), deps.timeoutMs ?? AI_CHECK_TIMEOUT_MS);
  let reply: AiModelReply | null = null;
  try {
    reply = await deps.ask({
      model: deps.model,
      system: AI_CHECK_SYSTEM,
      text,
      image: { mediaType: body.image.startsWith("data:image/png") ? "image/png" : "image/jpeg", data: body.image.slice(comma + 1) },
      schema: aiCheckSchema(choices),
      signal: timer.signal,
    });
  } catch {
    reply = null;
  } finally {
    clearTimeout(timeout);
  }

  // The service turned it away before running it: nothing was spent.
  if (reply?.kind === "rejected") {
    await settleAiSpend(deps.ledger, reservation, { costMicro: 0, called: false });
    return done({ status: "open", reason: "error" }, choices.length, 0);
  }
  // No answer (a timeout, a dropped connection): it may still have run, so the worst case stays counted.
  if (!reply) {
    await settleAiSpend(deps.ledger, reservation, { costMicro: reservation.reservedMicro, called: true });
    return done({ status: "open", reason: timer.signal.aborted ? "timeout" : "error" }, choices.length, reservation.reservedMicro);
  }
  // Token counts missing from the reply: the worst case stays counted.
  const costMicro = reply.usage ? aiCostMicro(deps.model, reply.usage) : reservation.reservedMicro;
  await settleAiSpend(deps.ledger, reservation, { costMicro, called: true });
  // Cut off, or declined: whatever text came back is not an answer.
  if (reply.stopReason !== "end_turn") return done({ status: "open", reason: "error" }, choices.length, costMicro);
  return done(settleFromAnswer(choices, aiCheckAnswerFromText(reply.text), card), choices.length, costMicro);
}
