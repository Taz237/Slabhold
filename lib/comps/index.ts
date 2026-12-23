import { loadProductData } from "@/lib/cards/product-data";
import { consumeNumberlessSearch } from "./rate-limit";
import { readPriceCard } from "./read-card";
import "server-only";

import { runAfterResponse } from "@/lib/server/after-response";
import { mockValueHistory } from "@/lib/value-history";
import { notifyMatchedSales } from "@/lib/wants/dispatch";
import { fairLowFromPrices } from "@/lib/wants/effective-target";
import {
  listCachedItemIds,
  readLatestSoldCompsBatch,
  readLatestSoldCompsBatchStrict,
  readSoldCompsCache,
  writeSoldCompsCache,
} from "./cache";
import { keptAndDroppedTitles } from "./classify-titles";
import { trawlSkipReason, type TrawlSkipReason } from "./lookup-guard";
import { isLowConfidence } from "./clean";
import { lastKnownSale } from "./last-known-sale";
import { cleanedToCompListings, historyFromSales } from "./map";
import {
  buildSoldSearchPlan,
  buildSoldSearchQuery,
  matchComps,
  type MatchCard,
} from "./match";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { readOwnerFlaggedItemIds } from "./owner-flags";
import { buildQueryKey } from "./query-key";
import { mockCompsForCard } from "./sample";
import {
  compListingToCleaned,
  screenValueFromComps,
  sharedCompValue,
} from "./shared-value";
import { runSoldSearch } from "./sold-search";
import { fetchTrawlSold, getTrawlApiKey } from "./trawl";
import type { CleanedSale, SoldCompCard, SoldCompsPayload } from "./types";

export type { CleanedSale, SoldCompCard, SoldCompsPayload } from "./types";
export { isLowConfidence } from "./clean";
export { filterComps, buildCompsQuery, prepareSales } from "./match";
export { sharedCompValue, screenValueFromComps } from "./shared-value";
export { buildQueryKey } from "./query-key";
export { trawlSkipReason, type TrawlSkipReason } from "./lookup-guard";
export { filterPriceOutliers } from "./stats";

/** "none": no sold data at all (production with no COMPS_SOURCE). Never sample listings, never Trawl. */
export type CompsSource = "trawl" | "sample" | "off" | "none";

export type CompClassification = {
  keptTitles: string[];
  droppedTitles: string[];
  matched: number;
  /**
   * How many listings the match ran on (pricing fix 11): the raw sold listings Trawl sent back on
   * a fresh lookup, or the saved sales on a cached read (cached: true). Missing when no match ran.
   */
  listings?: number;
  cached?: boolean;
};

export type GetSoldCompsOptions = {
  /** Called on cache miss before any work (counts toward request limit). */
  beforeRequest?: () => Promise<boolean>;
  /** Called only when about to hit Trawl (cache miss). Return false to abort with rate limit. */
  beforeTrawl?: () => Promise<boolean>;
  /** Price the latest stored batch and do not call Trawl, even if that batch is stale. */
  cacheOnly?: boolean;
  /** Titles kept and dropped by the shared filter. Does not change the price. */
  onClassified?: (info: CompClassification) => void;
};

function reportClassification(
  options: GetSoldCompsOptions | undefined,
  input: ReadonlyArray<{ title?: string | null; itemId?: string | null; item_id?: string | null }>,
  kept: CleanedSale[],
  cached: boolean,
) {
  if (!options?.onClassified) return;
  const titles = keptAndDroppedTitles(input, kept);
  const listings = input.filter((row) => (("itemId" in row && row.itemId) || ("item_id" in row && row.item_id)) !== "__empty__").length;
  options.onClassified({ ...titles, matched: kept.length, listings, cached });
}

export type GetSoldCompsResult =
  | { ok: true; payload: SoldCompsPayload }
  | { ok: false; rateLimited: true }
  | { ok: false; unavailable: true; skipped?: TrawlSkipReason };

type CompsEnv = { COMPS_SOURCE?: string; NODE_ENV?: string; VERCEL_ENV?: string };

/**
 * The sold-data source for this env. With no COMPS_SOURCE, local dev and tests
 * use labelled sample listings; production (NODE_ENV or VERCEL_ENV) fails
 * closed to "none", so real collectors never see made-up sales.
 */
export function compsSourceFor(env: CompsEnv): CompsSource {
  const raw = env.COMPS_SOURCE?.trim().toLowerCase();
  if (raw === "trawl" || raw === "sample" || raw === "off") return raw;
  if (env.NODE_ENV === "production" || env.VERCEL_ENV === "production") return "none";
  return "sample";
}

let warnedNoSource = false;

export function getCompsSource(): CompsSource {
  const source = compsSourceFor(process.env);
  if (source === "none" && !warnedNoSource) {
    warnedNoSource = true;
    console.warn("[comps] COMPS_SOURCE is not set in production: showing no sales, not sample listings.");
  }
  return source;
}

/** The normal no-sales answer, the same as a lookup that found nothing. */
export function noSalesPayload(query: string): SoldCompsPayload {
  return payloadFromSales([], { source: "trawl", cached: true, fetchedAt: null, query });
}

function toMatchCard(card: SoldCompCard): MatchCard {
  return {
    playerName: card.playerName,
    year: card.year,
    yearLabel: card.yearLabel,
    setBrand: card.setBrand,
    cardNumber: card.cardNumber,
    noNumber: card.noNumber,
    parallel: card.parallel,
    serialRun: card.serialRun,
    isAuto: card.isAuto,
    isRelic: card.isRelic,
    conditionType: card.conditionType,
    grade: card.grade,
    gradeQualifier: card.gradeQualifier,
    sport: card.sport,
  };
}

export function samplePayload(card: SoldCompCard): SoldCompsPayload {
  const matchCard = toMatchCard(card);
  const mocks = mockCompsForCard({
    playerName: card.playerName,
    year: card.year,
    setBrand: card.setBrand,
    cardNumber: card.cardNumber || "—",
    estimatedSellPrice: card.estimatedSellPrice ?? 120,
  });
  const valued = sharedCompValue(matchCard, mocks.map(compListingToCleaned));
  const priced = screenValueFromComps(cleanedToCompListings(valued.sales));
  return {
    comps: priced.comps,
    history: mockValueHistory({
      id: card.id || `${card.playerName}-${card.year}-${card.setBrand}`,
      estimatedSellPrice: priced.median ?? mocks[0]?.soldPrice ?? 120,
      purchasePrice: priced.comps[0]?.soldPrice ?? mocks[0]?.soldPrice ?? 100,
    }),
    median: priced.median,
    p25: priced.low,
    p75: priced.high,
    count: priced.count,
    source: getCompsSource() === "off" ? "off" : "sample",
    cached: false,
    fetchedAt: null,
    query: buildSoldSearchQuery(matchCard),
    lowConfidence: isLowConfidence(priced.count),
    sample: true,
  };
}

export function payloadFromSales(
  sales: CleanedSale[],
  opts: {
    source: "trawl";
    cached: boolean;
    fetchedAt: string | null;
    query: string;
  },
): SoldCompsPayload {
  const priced = screenValueFromComps(cleanedToCompListings(sales));
  return {
    comps: priced.comps,
    history: historyFromSales(sales),
    median: priced.median,
    p25: priced.low,
    p75: priced.high,
    count: priced.count,
    source: opts.source,
    cached: opts.cached,
    fetchedAt: opts.fetchedAt,
    query: opts.query,
    lowConfidence: isLowConfidence(priced.count),
    sample: false,
  };
}

/**
 * The last known sale of a card the new search found nothing for. A sale its owner flagged as wrong
 * counts as nothing, and is never the one kept.
 */
async function keptSale(cardId: string, card: MatchCard, queryKey: string, found: readonly CleanedSale[]): Promise<CleanedSale | null> {
  const client = createSupabaseAdmin();
  const flagged = client ? await readOwnerFlaggedItemIds(client, cardId) : new Set<string>();
  if (found.some((sale) => !flagged?.has(sale.itemId))) return null;
  if (!flagged) throw new Error("the owner's flags can't be read");
  return lastKnownSale(card, await readLatestSoldCompsBatchStrict(queryKey), flagged);
}

/**
 * Generic sold-comps resolver. Trawl key stays server-side.
 * A fresh Trawl lookup runs sharedCompValue (match + the outlier pass) and
 * stores those sales. Saved sales go through sharedCompValue again on every
 * read, so a wild saved sale is dropped too. A fresh answer is priced the same
 * way from the rows it just saved, so the fresh price equals the saved one.
 * Cards that cannot use a lookup (sold, no card number, unparsed grade) never
 * reach Trawl: they get stored comps only, else unavailable with `skipped`.
 */
export async function getSoldComps(
  card: SoldCompCard,
  options?: GetSoldCompsOptions,
): Promise<GetSoldCompsResult> {
  const source = getCompsSource();
  if (source === "none") {
    options?.onClassified?.({ keptTitles: [], droppedTitles: [], matched: 0 });
    return { ok: true, payload: noSalesPayload(buildSoldSearchQuery(toMatchCard(card))) };
  }
  if (source === "sample" || source === "off") {
    const payload = samplePayload(card);
    options?.onClassified?.({
      keptTitles: payload.comps.map((comp) => comp.title),
      droppedTitles: [],
      matched: payload.count,
    });
    return { ok: true, payload };
  }

  // The search is the card as saved. The filter adds the parallel's known print run (the
  // checklist's /50 for a Gold Refractor saved with no run), so a numbered parallel keeps its own
  // /run sales and no others. The search text and its cache are unchanged.
  const { search: searchCard, match: matchCard, complete } = await readPriceCard({ ...toMatchCard(card), insertName: card.insertName }, await loadProductData().catch(() => null));
  const query = buildSoldSearchQuery(searchCard);
  if (!query || !card.id) {
    return { ok: false, unavailable: true };
  }

  if (!getTrawlApiKey()) {
    return { ok: false, unavailable: true };
  }

  const queryKey = buildQueryKey(card);
  const cached = await readSoldCompsCache(queryKey);
  if (cached) {
    // Re-match saved rows with the current rules, then the outlier pass.
    const sales = sharedCompValue(matchCard, cached.sales).sales;
    reportClassification(options, cached.sales, sales, true);
    return {
      ok: true,
      payload: payloadFromSales(sales, {
        source: "trawl",
        cached: true,
        fetchedAt: cached.fetchedAt,
        query,
      }),
    };
  }

  // A card that cannot use a lookup gets its stored comps only, like cacheOnly.
  const skipped = trawlSkipReason(card);
  if (options?.cacheOnly || skipped) {
    const stale = await readLatestSoldCompsBatch(queryKey);
    if (!stale) {
      return skipped ? { ok: false, unavailable: true, skipped } : { ok: false, unavailable: true };
    }
    const sales = sharedCompValue(matchCard, stale.sales).sales;
    reportClassification(options, stale.sales, sales, true);
    return {
      ok: true,
      payload: payloadFromSales(sales, {
        source: "trawl",
        cached: true,
        fetchedAt: stale.fetchedAt,
        query,
      }),
    };
  }

  // A saved sale can need the checklist to count. Without it a refresh would save "no sales" over it.
  if (!complete) return { ok: false, unavailable: true };

  if (options?.beforeRequest) {
    const allowed = await options.beforeRequest();
    if (!allowed) return { ok: false, rateLimited: true };
  }

  if (options?.beforeTrawl) {
    const allowed = await options.beforeTrawl();
    if (!allowed) return { ok: false, rateLimited: true };
  }

  try {
    // 1 Trawl call, 2 at most (lib/comps/sold-search.ts). The search is wide and the filter strict.
    const result = await runSoldSearch({
      // The filter's card: the checklist says whether a title with no card number can count.
      plan: buildSoldSearchPlan(matchCard),
      fetchSold: fetchTrawlSold,
      kept: (found) => matchComps(matchCard, found).length,
      allowSecond: options?.beforeTrawl,
      allowNumberless: consumeNumberlessSearch,
    });

    if (!result.ok) {
      return { ok: false, unavailable: true };
    }

    const results = result.results;
    const found = sharedCompValue(matchCard, results).sales;
    // Saving replaces the last batch, so a card with nothing new keeps its last known sale.
    // If that batch can't be read this throws, so nothing is saved over it and the card keeps its price.
    const kept = await keptSale(card.id, matchCard, queryKey, found);
    const saved = kept ? [kept] : found;
    // Price what was saved the way every saved read does, so fresh equals saved.
    const sales = sharedCompValue(matchCard, saved).sales;
    reportClassification(options, results, sales, false);
    const previousIds = await listCachedItemIds(queryKey);
    const writtenAt = await writeSoldCompsCache(card.id, queryKey, saved);
    const fetchedAt = writtenAt ?? new Date().toISOString();

    if (writtenAt && previousIds) {
      const fresh = sales.filter(
        (sale) => sale.itemId && sale.itemId !== "__empty__" && !previousIds.has(sale.itemId),
      );
      if (fresh.length > 0) {
        // Alerts loop over every fresh sale and every want. The sold prices
        // don't need them, so they go out after the response.
        const fairLow = fairLowFromPrices(sales.map((sale) => sale.price));
        await runAfterResponse(async () => {
          try {
            await notifyMatchedSales(card, fresh, fairLow);
          } catch (err) {
            console.warn(
              "[want_alerts]",
              err instanceof Error ? err.message : "sale alerts failed",
            );
          }
        });
      }
    }

    return {
      ok: true,
      payload: payloadFromSales(sales, {
        source: "trawl",
        cached: false,
        fetchedAt,
        query,
      }),
    };
  } catch (err) {
    console.warn(
      "[comps] Trawl error:",
      err instanceof Error ? err.message : err,
    );
    return { ok: false, unavailable: true };
  }
}
