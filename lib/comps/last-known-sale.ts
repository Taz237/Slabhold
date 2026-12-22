import type { CachedSoldBatch } from "./cache";
import { sharedCompValue } from "./shared-value";
import type { CleanedSale } from "./types";
import type { MatchCard } from "./match";

/** How far back a sold search reaches. An older sale can't be looked up again: once we drop it, it's gone. */
export const SOLD_SEARCH_DAYS = 90;
/** A year on, a sale says little about today's price. */
export const LAST_KNOWN_MAX_DAYS = 365;

const DAY_MS = 86_400_000;

/**
 * The newest sale from this card's last saved batch, to keep when a new search finds nothing. The card
 * then says "Last sold $1,000 on Aug 12" and not "No sales yet".
 *
 * Only a sale too old for the search to find. One it should have found and didn't may have been
 * undone, so that goes. It is matched to the card again with today's rules.
 */
export function lastKnownSale(card: MatchCard, saved: CachedSoldBatch | null, flagged: ReadonlySet<string> = new Set(), now = Date.now()): CleanedSale | null {
  if (!saved) return null;
  // The search counts whole UTC days.
  const reach = Math.floor(now / DAY_MS) * DAY_MS - SOLD_SEARCH_DAYS * DAY_MS;
  const old = saved.sales.filter((sale) => {
    // The owner said this one isn't their card.
    if (flagged.has(sale.itemId)) return false;
    // A sale saved with no date reads as sold the moment it was saved.
    const at = sale.soldAt === saved.fetchedAt ? NaN : Date.parse(sale.soldAt);
    return at < reach && now - at <= LAST_KNOWN_MAX_DAYS * DAY_MS;
  });
  return sharedCompValue(card, old).sales.sort((a, b) => b.soldAt.localeCompare(a.soldAt))[0] ?? null;
}

/** A saved sale already too old for the search that saved it: a last known sale, kept on purpose. */
export function isKeptSale(soldAt: string | null, fetchedAt: string | null): boolean {
  return Date.parse(fetchedAt ?? "") - Date.parse(soldAt ?? "") > (SOLD_SEARCH_DAYS + 1) * DAY_MS;
}
