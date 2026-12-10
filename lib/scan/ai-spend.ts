/**
 * The photo check's money: what a call costs, and the month's running total with its cap.
 * Pure. The store is one row per month in a table we already have (lib/scan/ai-check-server.ts),
 * so nothing here needs a database change.
 *
 * Money is counted in millionths of a dollar ("micro-dollars"), whole numbers only. A model's
 * price per million tokens in dollars is, handily, its price per token in micro-dollars.
 *
 * Every call is paid for twice over on paper before it is made: its worst case is added to the
 * month first (reserve), and the call only goes out if that still fits under the cap. After the
 * call the month is corrected down to what the model's own token counts say it cost (settle).
 * Anything that goes wrong on the way (no store, a failed read or write, a lost race) blocks the
 * call. So the month can be over-counted, never under-counted, and the cap can't be passed.
 */

/** The most the photo check may spend in a calendar month (UTC), whatever the setting says. */
export const AI_MONTHLY_CAP_CEILING_USD = 100;
/** The model used when SCAN_AI_MODEL is not set. Change the setting, not this, to try another. */
export const AI_DEFAULT_MODEL = "claude-opus-5-5";
/** The most the model may write back, thinking included. The answer itself is a few dozen tokens. */
export const AI_MAX_OUTPUT_TOKENS = 2048;
/** The most tokens one image can cost on the current models, whatever its size. */
export const AI_MAX_IMAGE_TOKENS = 4784;
/** Checks one collector can run per UTC day. */
export const AI_USER_DAILY_LIMIT = 40;

/** The ledger's rows in anon_rate_limits: this subject, one row per counter per month. */
export const AI_LEDGER_SUBJECT = "global:scan_ai";
/** The per-collector daily bucket in comps_rate_limits. It blocks when it can't be read (rate-limit-loop.ts). */
export const AI_USER_DAY_BUCKET = "scan_ai_day";

const MICRO = 1_000_000;

/** List prices, dollars per million tokens (docs/scanner-plan.md has the dated table). */
const PRICES: Record<string, { input: number; output: number }> = {
  "claude-fable-5-2": { input: 8, output: 40 },
  "claude-opus-5-5": { input: 4, output: 20 },
  "claude-sonnet-5-5": { input: 2, output: 10 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5 },
};

/** A model we have no price for is counted at the dearest price we know, so the cap trips early, never late. */
export function aiPriceFor(model: string): { input: number; output: number } {
  return PRICES[model] ?? PRICES["claude-fable-5-2"];
}

/** The cap in micro-dollars from the setting. Unset or unreadable: the ceiling. Never above the ceiling, never below zero. */
export function aiMonthlyCapMicro(setting: string | undefined): number {
  const dollars = setting?.trim() ? Number(setting) : AI_MONTHLY_CAP_CEILING_USD;
  if (!Number.isFinite(dollars)) return AI_MONTHLY_CAP_CEILING_USD * MICRO;
  return Math.round(Math.min(AI_MONTHLY_CAP_CEILING_USD, Math.max(0, dollars)) * MICRO);
}

export type AiUsage = { inputTokens: number; outputTokens: number };

/** What a finished call cost, from the token counts the model reported. Rounded up. */
export function aiCostMicro(model: string, usage: AiUsage): number {
  const price = aiPriceFor(model);
  return Math.ceil(Math.max(0, usage.inputTokens) * price.input + Math.max(0, usage.outputTokens) * price.output);
}

/**
 * The most one call can cost: the dearest an image can be, a generous count of the words sent
 * (two characters a token), and every output token allowed.
 */
export function aiWorstCaseMicro(model: string, textLength: number): number {
  return aiCostMicro(model, { inputTokens: AI_MAX_IMAGE_TOKENS + Math.ceil(textLength / 2) + 200, outputTokens: AI_MAX_OUTPUT_TOKENS });
}

/** The first instant of the UTC month `now` is in: the ledger row's key. */
export function aiMonthStart(now: number): string {
  const date = new Date(now);
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1)).toISOString();
}

export type LedgerRead = { value: number | null; error?: string };
export type LedgerWrite = { ok: true } | { ok: false; conflict: boolean };

/** One counter per month. `set` writes only while the stored value is still `from` (null: no row yet). */
export type LedgerStore = {
  read(counter: "usd_micro" | "calls", month: string): Promise<LedgerRead>;
  set(counter: "usd_micro" | "calls", month: string, from: number | null, to: number): Promise<LedgerWrite>;
};

const ATTEMPTS = 6;

/** Adds to a counter, re-reading after a lost write. False when it couldn't be written. */
async function addTo(store: LedgerStore, counter: "usd_micro" | "calls", month: string, delta: number, limit?: number): Promise<"ok" | "over" | "failed"> {
  for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
    const read = await store.read(counter, month).catch(() => ({ value: null, error: "read failed" }) as LedgerRead);
    if (read.error) return "failed";
    const current = read.value ?? 0;
    const next = Math.max(0, current + delta);
    if (limit != null && next > limit) return "over";
    const write = await store.set(counter, month, read.value, next).catch(() => ({ ok: false, conflict: false }) as LedgerWrite);
    if (write.ok) return "ok";
    if (!write.conflict) return "failed";
  }
  return "failed";
}

export type Reservation = { ok: true; month: string; reservedMicro: number } | { ok: false; reason: "cap" | "error" };

/**
 * Sets aside a call's worst case in this month's total. Not ok when that would pass the cap
 * ("cap"), or when the total couldn't be read or written ("error"): either way no call is made.
 */
export async function reserveAiSpend(store: LedgerStore, options: { now: number; capMicro: number; worstCaseMicro: number }): Promise<Reservation> {
  const month = aiMonthStart(options.now);
  if (options.worstCaseMicro <= 0 || options.capMicro <= 0) return { ok: false, reason: "cap" };
  const added = await addTo(store, "usd_micro", month, options.worstCaseMicro, options.capMicro);
  if (added === "over") return { ok: false, reason: "cap" };
  if (added === "failed") return { ok: false, reason: "error" };
  return { ok: true, month, reservedMicro: options.worstCaseMicro };
}

/**
 * After the call: the month's total is corrected from the worst case to what the call cost, and
 * the month's call count goes up by one. A call that never reached the model costs nothing
 * (`costMicro` 0, `called` false). If the correction can't be written the worst case stays
 * counted, which only ever makes the cap trip sooner.
 */
export async function settleAiSpend(store: LedgerStore, reservation: { month: string; reservedMicro: number }, result: { costMicro: number; called: boolean }): Promise<void> {
  const cost = Math.max(0, Math.ceil(result.costMicro));
  if (cost !== reservation.reservedMicro) await addTo(store, "usd_micro", reservation.month, cost - reservation.reservedMicro);
  if (result.called) await addTo(store, "calls", reservation.month, 1);
}
