import { addDays } from "@/lib/chart/range";
import { numericFromUnknown } from "@/lib/collection/card-value-history";
import { MIN_BASE } from "@/lib/collection/performance";

/**
 * The week's change in a collection, from the nightly saved card values
 * (card_value_snapshots: the same sold-price data the collection value is
 * built from). It compares the last full day with the day a week before it,
 * and only over cards held and priced on both. The weekly recap push, the
 * card moved push and Collection's "This week" strip all read this one
 * answer, so the push and the screen it opens always agree. Pure: no reads,
 * no clock.
 */

/** One card's saved value on one day. */
export type RecapDay = {
  cardId: string;
  /** YYYY-MM-DD, New York. */
  date: string;
  median: number | null;
  /** Matched sales behind the median. Null is not a trusted price. */
  nSales: number | null;
  selfReported: boolean;
  status: string | null;
  /** False once the card is sold. Null on rows saved before the column. */
  held: boolean | null;
  /** What the price was looked up as. A card edited mid-week changes it. */
  queryKey?: string | null;
};

/** The card_value_snapshots columns a RecapDay is read from. */
export const RECAP_DAY_COLUMNS = "card_id, snapshot_date, median, n_sales, self_reported, status, held, query_key, player";

export type RecapDayRow = {
  card_id: unknown;
  snapshot_date: unknown;
  median: unknown;
  n_sales: unknown;
  self_reported: unknown;
  status: unknown;
  held: unknown;
  query_key?: unknown;
  player?: unknown;
};

/** A saved row as the recap reads it. The push sweep and the browser share it. */
export function recapDayFromRow(row: RecapDayRow): RecapDay | null {
  if (typeof row.card_id !== "string" || !row.card_id) return null;
  return {
    cardId: row.card_id,
    date: String(row.snapshot_date),
    median: numericFromUnknown(row.median),
    nSales: numericFromUnknown(row.n_sales),
    selfReported: row.self_reported === true,
    status: typeof row.status === "string" ? row.status : null,
    held: typeof row.held === "boolean" ? row.held : null,
    // The lookup key leaves out the player, so a corrected name is added to it.
    queryKey:
      typeof row.query_key === "string" && row.query_key.trim()
        ? `${row.query_key}|${typeof row.player === "string" ? row.player.trim().toLowerCase() : ""}`
        : null,
  };
}

/** A change is never shown from fewer sales than this, on either day. */
export const RECAP_MIN_SALES = 2;
export const RECAP_WEEK_DAYS = 7;
/** A missed nightly save: the week may end, and start, up to this many days early. */
export const RECAP_SLACK_DAYS = 2;
/** Days read back from the cutoff, so the oldest day the recap may use is there. */
export const RECAP_READ_DAYS = RECAP_WEEK_DAYS + 2 * RECAP_SLACK_DAYS;

/** The last full day: today's values are still moving. */
export function recapCutoff(today: string): string {
  return addDays(today, -1);
}

/** The Sunday that starts this date's week: what "hide until next week" is keyed on. */
export function recapWeekKey(today: string): string {
  const [year, month, day] = today.split("-").map(Number);
  const weekday = new Date(Date.UTC(year || 1970, (month || 1) - 1, day || 1)).getUTCDay();
  return addDays(today, -weekday);
}

export function recapReadFrom(cutoff: string): string {
  return addDays(cutoff, -RECAP_READ_DAYS);
}

function held(row: RecapDay): boolean {
  return row.held !== false;
}

/** A price the recap may compare: matched, from 2 or more sales that were not typed in by the owner. */
export function trustedDay(row: RecapDay): boolean {
  if (!held(row) || row.selfReported) return false;
  if (row.status != null && row.status !== "ok") return false;
  if (row.median == null || !Number.isFinite(row.median) || row.median <= 0) return false;
  return row.nSales != null && row.nSales >= RECAP_MIN_SALES;
}

export type CardMove = {
  cardId: string;
  from: number;
  to: number;
  delta: number;
  /** Percent change over the week. Never from a base under $1. */
  pct: number;
};

export type WeekRecap = {
  startDate: string;
  endDate: string;
  /** Cards held on the end day. */
  cards: number;
  /** Cards compared: held and priced from 2+ sales on both days. */
  priced: number;
  /** What the compared cards were worth on the start day. */
  base: number;
  /** Dollars the compared cards moved. Added and sold cards never count. */
  delta: number;
  pct: number | null;
  up: number;
  down: number;
  /** Every compared card, biggest gain first. */
  moves: CardMove[];
  topUp: CardMove | null;
  topDown: CardMove | null;
};

function cents(value: number): number {
  return Math.round(value * 100) / 100;
}

/** The newest date in `dates` from `oldest` up to `newest`. */
function newestWithin(dates: readonly string[], oldest: string, newest: string): string | null {
  let found: string | null = null;
  for (const date of dates) {
    if (date < oldest || date > newest) continue;
    if (!found || date > found) found = date;
  }
  return found;
}

/**
 * The week ending on the newest saved day up to `cutoff`. Null when there is
 * no day to end on or no day a week before it: there is nothing to compare.
 */
export function weekRecap(rows: readonly RecapDay[], cutoff: string): WeekRecap | null {
  const dates = [...new Set(rows.filter((row) => row.cardId && row.date).map((row) => row.date))];
  const endDate = newestWithin(dates, addDays(cutoff, -RECAP_SLACK_DAYS), cutoff);
  if (!endDate) return null;
  const weekAgo = addDays(endDate, -RECAP_WEEK_DAYS);
  const startDate = newestWithin(dates, addDays(weekAgo, -RECAP_SLACK_DAYS), weekAgo);
  if (!startDate) return null;

  const start = new Map<string, RecapDay>();
  const end = new Map<string, RecapDay>();
  for (const row of rows) {
    if (!row.cardId) continue;
    if (row.date === startDate) start.set(row.cardId, row);
    if (row.date === endDate) end.set(row.cardId, row);
  }

  const moves: CardMove[] = [];
  let cards = 0;
  let base = 0;
  let total = 0;
  for (const [cardId, now] of end) {
    if (held(now)) cards += 1;
    const before = start.get(cardId);
    if (!before || !trustedDay(now) || !trustedDay(before)) continue;
    // Edited in between (raw to PSA 10, a fixed parallel): two different cards, not a price move.
    if (before.queryKey && now.queryKey && before.queryKey !== now.queryKey) continue;
    const from = before.median as number;
    const to = now.median as number;
    if (from < MIN_BASE) continue;
    const delta = cents(to - from);
    base += from;
    total += to - from;
    moves.push({ cardId, from, to, delta, pct: ((to - from) / from) * 100 });
  }
  moves.sort((a, b) => b.pct - a.pct || a.cardId.localeCompare(b.cardId));

  const delta = cents(total);
  const first = moves[0];
  const last = moves[moves.length - 1];
  return {
    startDate,
    endDate,
    cards,
    priced: moves.length,
    base: cents(base),
    delta,
    pct: base >= MIN_BASE ? (total / base) * 100 : null,
    up: moves.filter((move) => move.delta > 0).length,
    down: moves.filter((move) => move.delta < 0).length,
    moves,
    topUp: first && first.delta > 0 ? first : null,
    topDown: last && last.delta < 0 ? last : null,
  };
}
