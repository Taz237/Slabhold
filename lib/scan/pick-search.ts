import { buildSoldSearchQuery } from "@/lib/comps/match";
import { RAW_GRADE } from "@/lib/card-options";
import { toMatchCard, type QuickCompIdentity } from "@/lib/quick-comp/identity";
import { SCAN_PICK_DAY_BUCKET } from "@/lib/comps/rate-limit-loop";
import { makeLiveSearch, type LiveSearchDeps } from "./live-search";
import type { LiveSearchResult } from "./live-solds";
import { isUnnamedLabel } from "./scan-sales";

/**
 * The sold search for the exact parallel a collector picks on a raw card. The scan searches the
 * card before anyone knows its parallel, and one page holds about 50 sales, so a hot rookie's page
 * can be all plain ones and its Silvers never show. After the pick, this searches the way the saved
 * card's own page does ("2025 Prizm Dart 332 Silver"). A slab already reads again for its version.
 *
 * At most one Trawl call a pick (2 credits, 0 when nothing matches), shared by everyone for 6 hours
 * through the scan's own cache.
 */

export { SCAN_PICK_DAY_BUCKET };

/**
 * New searches a collector's picks may start per UTC day. Its own count: on the scan's caps, a raw
 * card would spend two of the day's lookups instead of one. A pick already in the cache is never counted.
 */
export const SCAN_PICK_DAILY_LIMIT = 10;

/** Finish words sellers skip: "Aqua Refractor" sells as "Aqua". The matcher still tells them apart. */
const SKIPPED_FINISH = /\s+(?:refractor|border)$/i;

/** The search for this exact card, or "" when there isn't one: Base has no word sellers write, and a slab has its own read. */
export function exactPickQuery(identity: QuickCompIdentity): string {
  const parallel = identity.parallel.trim();
  if (identity.grade !== RAW_GRADE || !identity.playerName.trim() || !identity.setBrand.trim() || !identity.cardNumber.trim()) return "";
  if (!parallel || parallel.toLowerCase() === "base" || isUnnamedLabel(parallel)) return "";
  // "Mosaic" in the Mosaic set: every sale of the card says it, so no search can tell them apart.
  const words = (text: string) => text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  if (words(parallel).every((word) => words(identity.setBrand).includes(word))) return "";
  const search = (name: string) => buildSoldSearchQuery(toMatchCard({ ...identity, parallel: name }));
  const query = search(parallel.replace(SKIPPED_FINISH, ""));
  // Nothing of the parallel made it into the search: that is the scan's own search again.
  return query === search("Base") ? "" : query;
}

/** One search for one pick, on its own daily count. A failure isn't tried again. */
export function makePickSearch(deps: LiveSearchDeps) {
  const search = makeLiveSearch(deps);
  return (query: string, userId: string): Promise<LiveSearchResult> => search(query, userId, { spent: false, calls: 0, maxCalls: 1 });
}
