import { addDays } from "@/lib/chart/range";
import { MIN_BASE } from "@/lib/collection/performance";
import { RECAP_MIN_SALES } from "@/lib/collection/week-recap";
import { saleSourceIsSelfReported } from "@/lib/leaderboard/self-reported";
import type { SportsCard } from "@/lib/types";
import type { CardValueResult } from "@/lib/value/types";

/**
 * "Since Saturday": what moved in a collection since its owner last looked. This device remembers the
 * prices it last showed, and for exactly which card (its details, hashed), so the answer is what they
 * saw then against what they see now. A card whose details changed is a different card, never a gain.
 * The weekly recap's rules hold: 2 or more sales, none typed in by the owner. Pure: no storage, no clock.
 */

/** A price as shown: whole cents, and the card it was for. */
export type SeenPrice = readonly [cents: number, card: string];
export type SeenPrices = Readonly<Record<string, SeenPrice>>;
/** What one day's last look showed. */
export type Look = { day: string; at: number; prices: SeenPrices };
export type VisitRecord = Look & { base: Look | null };

/** Enough for a big collection. Past it, the rest just never show as moved. */
export const VISIT_CARDS_MAX = 1500;

export function visitKey(userId: string): string {
  return `slabhold.collection.visit.${userId}`;
}

/** A short stamp of the details that decide which card this is. Any edit to them changes it. */
export function cardStamp(card: SportsCard): string {
  const text = [
    card.playerName,
    card.year,
    card.yearLabel,
    card.setBrand,
    card.insertName ?? "",
    card.cardNumber,
    card.noNumber,
    card.parallel,
    card.serialRun ?? "",
    card.isAuto,
    card.isRelic,
    card.conditionType,
    card.grade,
    card.gradeQualifier,
    card.sport,
  ]
    .map((part) => String(part).trim().toLowerCase())
    .join("|");
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  return (hash >>> 0).toString(36);
}

const YMD = /^\d{4}-\d{2}-\d{2}$/;

function parseLook(value: unknown): Look | null {
  const look = value as Partial<Look> | null;
  if (!look || typeof look !== "object" || typeof look.day !== "string" || !YMD.test(look.day)) return null;
  if (typeof look.at !== "number" || !Number.isFinite(look.at) || !look.prices || typeof look.prices !== "object") return null;
  const prices: Record<string, SeenPrice> = {};
  for (const [id, seen] of Object.entries(look.prices)) {
    if (Array.isArray(seen) && Number.isInteger(seen[0]) && seen[0] > 0 && typeof seen[1] === "string") prices[id] = [seen[0], seen[1]];
  }
  return { day: look.day, at: look.at, prices };
}

export function parseVisit(raw: string | null): VisitRecord | null {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    const look = parseLook(value);
    return look ? { ...look, base: parseLook((value as { base?: unknown }).base) } : null;
  } catch {
    return null;
  }
}

/**
 * Looking at Collection now. The first look of a new day compares with the last look before it, and
 * keeps comparing with it all day. Each look also becomes what the next day compares with.
 */
export function openVisit(saved: VisitRecord | null, now: Look): VisitRecord {
  if (!saved || saved.day > now.day) return { ...now, base: null };
  if (saved.day === now.day) return { ...now, base: saved.base };
  return { ...now, base: { day: saved.day, at: saved.at, prices: saved.prices } };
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

/** The price on screen, in cents, when it may be compared. */
export function trustedCents(shown: number | null, value: CardValueResult | undefined): number | null {
  if (shown == null || !(shown >= MIN_BASE) || value?.status !== "ok" || value.nSales < RECAP_MIN_SALES) return null;
  if (value.sales?.some((sale) => saleSourceIsSelfReported(sale.source))) return null;
  return Math.round(shown * 100);
}

export type LivePrice = {
  cents: number;
  stamp: string;
  /** Looked up after the card was last edited, so it can't be the price of what the card was before. */
  fresh: boolean;
};

/** Checked after the last edit. An edit shows the old card's price until its new lookup lands. */
export function checkedSinceEdit(matchedAt: string | null | undefined, updatedAt: string | null | undefined): boolean {
  const checked = matchedAt ? Date.parse(matchedAt) : Number.NaN;
  const edited = updatedAt ? Date.parse(updatedAt) : Number.NaN;
  return Number.isFinite(checked) && (!Number.isFinite(edited) || checked > edited);
}

/**
 * The prices to remember from what is on screen: only ones looked up since the card was last edited.
 * With any doubt, what was remembered before stays, stamped as the card it was, so it says nothing
 * rather than something wrong. An edited card still at the old card's exact price is doubt too: a
 * lookup that failed keeps the old price but counts as a check.
 */
export function pricesToSave(live: ReadonlyMap<string, LivePrice>, saved: SeenPrices | null): SeenPrices {
  const prices: Record<string, SeenPrice> = {};
  let count = 0;
  for (const [id, now] of live) {
    if (count >= VISIT_CARDS_MAX) break;
    const before = saved?.[id];
    const carriedOver = before !== undefined && before[1] !== now.stamp && before[0] === now.cents;
    if (now.fresh && !carriedOver) prices[id] = [now.cents, now.stamp];
    else if (before) prices[id] = before;
    else continue;
    count += 1;
  }
  return prices;
}

export type VisitMove = { cardId: string; from: number; to: number; delta: number; pct: number };

export type SinceVisit = {
  /** "Saturday", "yesterday", "Dec 3". */
  since: string;
  /** Cards that moved, most dollars first. */
  moves: VisitMove[];
  /** Cards showing the same price as then. */
  held: string[];
};

export function sinceVisit(base: Look | null, live: ReadonlyMap<string, LivePrice>, today: string): SinceVisit | null {
  if (!base) return null;
  const moves: VisitMove[] = [];
  const held: string[] = [];
  for (const [cardId, now] of live) {
    const seen = base.prices[cardId];
    // Not looked up since its last edit: this may be the price of what it was a minute ago.
    if (!seen || seen[1] !== now.stamp || !now.fresh) continue;
    const change = now.cents - seen[0];
    if (change === 0) {
      held.push(cardId);
      continue;
    }
    moves.push({ cardId, from: seen[0] / 100, to: now.cents / 100, delta: change / 100, pct: (change / seen[0]) * 100 });
  }
  if (moves.length === 0 && held.length === 0) return null;
  moves.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta) || a.cardId.localeCompare(b.cardId));
  return { since: visitDayName(base.day, today), moves, held };
}
