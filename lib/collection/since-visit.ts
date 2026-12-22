import { addDays } from "@/lib/chart/range";
import { MIN_BASE } from "@/lib/collection/performance";
import { RECAP_MIN_SALES, RECAP_SLACK_DAYS, trustedDay, type CardMove, type RecapDay } from "@/lib/collection/week-recap";
import { saleSourceIsSelfReported } from "@/lib/leaderboard/self-reported";
import type { CardValueResult } from "@/lib/value/types";

/**
 * "Since Saturday": what moved in a collection since its owner last opened it.
 * This device keeps two dates and nothing else, no values. The prices come from
 * the days already saved for the chart, under the weekly recap's own rules: a
 * card held and priced from 2 or more sales both then and now. Pure: no reads,
 * no clock.
 */

/** The last day Collection was opened here, and the day to compare with while it is that day. */
export type VisitRecord = { day: string; base: string | null };

export function visitKey(userId: string): string {
  return `slabhold.collection.visit.${userId}`;
}

const YMD = /^\d{4}-\d{2}-\d{2}$/;

export function parseVisit(raw: string | null): VisitRecord | null {
  if (!raw) return null;
  const [day, base] = raw.split("|");
  if (!YMD.test(day)) return null;
  return { day, base: base && YMD.test(base) ? base : null };
}

export function formatVisit(record: VisitRecord): string {
  return `${record.day}|${record.base ?? ""}`;
}

/** Opening Collection today. The rest of today keeps comparing with the same earlier day. */
export function openVisit(saved: VisitRecord | null, today: string): VisitRecord {
  if (!saved || saved.day > today) return { day: today, base: null };
  if (saved.day === today) return saved;
  return { day: today, base: saved.day };
}

/** "yesterday", "Saturday", or "Dec 3" once a weekday could mean two days. */
export function visitDayName(base: string, today: string): string {
  if (base === addDays(today, -1)) return "yesterday";
  const [year, month, day] = base.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  const options: Intl.DateTimeFormatOptions =
    base > addDays(today, -7)
      ? { weekday: "long" }
      : base.slice(0, 4) === today.slice(0, 4)
        ? { month: "short", day: "numeric" }
        : { month: "short", day: "numeric", year: "numeric" };
  return new Intl.DateTimeFormat("en-US", { ...options, timeZone: "UTC" }).format(date);
}

/** The saved days worth reading for `base`: that day, or up to 2 before it if a save was missed. */
export function visitReadFrom(base: string): string {
  return addDays(base, -RECAP_SLACK_DAYS);
}

/** Today's price, when it may be compared: the recap's rules, on the value the screen shows. */
export function liveTrusted(shown: number | null, value: CardValueResult | undefined): number | null {
  if (shown == null || !(shown > 0) || value?.status !== "ok" || value.nSales < RECAP_MIN_SALES) return null;
  if (value.sales?.some((sale) => saleSourceIsSelfReported(sale.source))) return null;
  return shown;
}

export type SinceVisit = {
  /** "Saturday", "yesterday", "Dec 3". */
  since: string;
  /** Cards that moved, biggest change first. */
  moves: CardMove[];
  delta: number;
  /** Cards priced both then and now. */
  compared: number;
};

export function sinceVisit(
  rows: readonly RecapDay[],
  live: ReadonlyMap<string, number>,
  { base, today }: { base: string; today: string },
): SinceVisit | null {
  const before = new Map<string, RecapDay>();
  for (const row of rows) {
    if (row.date > base || row.date < visitReadFrom(base)) continue;
    const kept = before.get(row.cardId);
    if (!kept || row.date > kept.date) before.set(row.cardId, row);
  }
  const moves: CardMove[] = [];
  let compared = 0;
  let cents = 0;
  for (const [cardId, to] of live) {
    const row = before.get(cardId);
    if (!row || !trustedDay(row)) continue;
    const from = row.median as number;
    if (from < MIN_BASE) continue;
    compared += 1;
    const moved = Math.round(to * 100) - Math.round(from * 100);
    if (moved === 0) continue;
    cents += moved;
    moves.push({ cardId, from, to, delta: moved / 100, pct: ((to - from) / from) * 100 });
  }
  if (compared === 0) return null;
  moves.sort((a, b) => Math.abs(b.pct) - Math.abs(a.pct) || a.cardId.localeCompare(b.cardId));
  return { since: visitDayName(base, today), moves, delta: cents / 100, compared };
}
