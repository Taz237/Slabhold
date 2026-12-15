/**
 * How many sales a price stands on, and when they sold: "5 sales, Sep 12 to Dec 1".
 * No imports on purpose: the card page shell and the scanner sheet use it
 * without pulling the comps matching code into first load.
 */

export type SaleSpan = {
  /** Every sale the price was worked out from, dated or not. */
  count: number;
  /** Oldest dated sale, YYYY-MM-DD. Null when none is dated. */
  first: string | null;
  /** Newest dated sale, YYYY-MM-DD. Null when none is dated. */
  last: string | null;
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-12-01" from "2026-12-01" or an ISO timestamp. Null when it is not a real day. */
export function saleDay(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const day = value.trim().slice(0, 10);
  const match = day.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const date = new Date(`${day}T12:00:00Z`);
  if (Number.isNaN(date.getTime())) return null;
  // Rejects days that roll over, like Feb 30.
  if (date.getUTCMonth() + 1 !== Number(match[2]) || date.getUTCDate() !== Number(match[3])) return null;
  return day;
}

/** The count and the oldest and newest dated sale. Undated sales count, but set no date. */
export function saleSpan(sales: readonly { soldAt?: string | null }[]): SaleSpan {
  const days = sales
    .map((sale) => saleDay(sale.soldAt))
    .filter((day): day is string => day != null)
    .sort();
  return {
    count: sales.length,
    first: days[0] ?? null,
    last: days[days.length - 1] ?? null,
  };
}

function dayText(day: string, withYear: boolean): string {
  const [year, month, date] = day.split("-");
  const text = `${MONTHS[Number(month) - 1]} ${Number(date)}`;
  return withYear ? `${text}, ${year}` : text;
}

/** "1 sale", "5 sales". Empty under 1. The short form for a tile. */
export function salesCountLabel(count: number): string {
  if (!Number.isFinite(count) || count < 1) return "";
  const n = Math.floor(count);
  return n === 1 ? "1 sale" : `${n} sales`;
}

/** "Sep 12 to Dec 1", "Dec 1", "Nov 30, 2025 to Dec 1". Empty when no sale is dated. */
export function saleDatesLabel(span: Pick<SaleSpan, "first" | "last"> | null | undefined): string {
  const first = saleDay(span?.first ?? null);
  const last = saleDay(span?.last ?? null);
  if (!first && !last) return "";
  const from = first ?? last!;
  const to = last ?? first!;
  if (from === to) return dayText(from, false);
  const [older, newer] = from < to ? [from, to] : [to, from];
  const yearsDiffer = older.slice(0, 4) !== newer.slice(0, 4);
  return `${dayText(older, yearsDiffer)} to ${dayText(newer, false)}`;
}

/**
 * "5 sales, Sep 12 to Dec 1", "1 sale, Dec 1", "4 sales" when none is dated.
 * Empty with no sales, so the no-sales words stand alone.
 */
export function saleSpanLabel(span: SaleSpan | null | undefined): string {
  const count = salesCountLabel(span?.count ?? 0);
  if (!count) return "";
  const dates = saleDatesLabel(span);
  return dates ? `${count}, ${dates}` : count;
}
