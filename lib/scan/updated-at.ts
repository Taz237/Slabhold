import { formatRelativeTime } from "@/lib/relative-time";
import type { ScanCompSource } from "./comp";

/**
 * The latest time we actually checked. A blank or unreadable stamp is skipped.
 * A sale date is never passed in here.
 */
export function latestCheck(times: readonly (string | null | undefined)[]): string | null {
  let best: string | null = null;
  let bestMs = Number.NEGATIVE_INFINITY;
  for (const time of times) {
    if (!time) continue;
    const ms = Date.parse(time);
    if (Number.isNaN(ms)) continue;
    if (ms > bestMs) {
      best = time;
      bestMs = ms;
    }
  }
  return best;
}

/**
 * The scan sheet's "updated …" suffix. Empty when there is no check time,
 * so a sale day is never shown as the update.
 */
export function updatedCredit(asOf: string | null | undefined, now: number = Date.now()): string {
  if (!asOf) return "";
  return ` · updated ${formatRelativeTime(asOf, now)}`;
}

/** Which check the sheet's updated line names. Collections have none. */
export function checkedAtFor(
  source: ScanCompSource,
  times: { quickAt?: string | null; liveAt?: string | null; savedAt?: readonly (string | null | undefined)[] },
): string | null {
  if (source === "quick-comp") return latestCheck([times.quickAt]);
  if (source === "live") return latestCheck([times.liveAt]);
  if (source === "sold-cache") return latestCheck(times.savedAt ?? []);
  return null;
}

/**
 * Fetch times for the listings just built from `items`, in that same order.
 * Look up only the sales that were priced, so a different card's newer batch
 * does not move this card's updated line.
 */
export function fetchedAtForSales(
  items: readonly { fetchedAt?: string | null }[],
  listings: readonly { item_id: string }[],
  saleIds: readonly string[],
): (string | null)[] {
  const byId = new Map<string, string | null>();
  listings.forEach((listing, index) => {
    byId.set(listing.item_id, items[index]?.fetchedAt ?? null);
  });
  return saleIds.map((id) => byId.get(id) ?? null);
}
