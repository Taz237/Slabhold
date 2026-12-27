import { listedParallelNames } from "@/lib/comps/known-run";
import { onlyParallelAtRun, type ProductRecord } from "@/lib/cards/product-data";
import { cardSales, listingsFromTitles, poolListings } from "@/lib/comps/card-sales";
import { filterPriceOutliers } from "@/lib/comps/stats";
import type { CleanedSale, TrawlSoldResult } from "@/lib/comps/types";
import type { CachedLiveSearch } from "./live-search";
import type { LiveSearchResult } from "./live-solds";
import { exactPickQuery } from "./pick-search";
import { checkedAtFor, fetchedAtForSales, latestCheck } from "./updated-at";
import type { QuickCompIdentity } from "@/lib/quick-comp/identity";
import type { CardValueSale } from "@/lib/value/types";
import { isAuthenticGrade, summarizeSales, type ScanCompResult, type ScanCompSource } from "./comp";
import type { IndexedDirectoryPlayer } from "@/lib/players/types";
import type { SoldTitle } from "./match";
import { titleParallel } from "./scan-sales";
import { cleanCardSales, scanCompFromCardSales, scanMatchCard } from "./clean-sales";

/**
 * Sold prices for a scanned card from caches only. Never calls Trawl and
 * never spends a quick comp cap, with one exception: a parallel the collector picked on a raw
 * card (options.exact) runs one shared search for it, on its own cap (lib/scan/pick-search.ts),
 * and its sales join the same pool. One pool of listings (pricing fix 8):
 * quick comp's shared cache for this exact card and grade, the scan's own live
 * searches read back from the cache, and saved sold listings naming the player,
 * merged with each sale once and priced once by the card page's matcher
 * (lib/comps/card-sales.ts). Stored sales on public copies of the same card in
 * collections are the last resort. No sales is an honest "none", never a price.
 */

export type QuickCompCacheRead = (
  identity: QuickCompIdentity,
) => Promise<{ comps: QuickCompCachedSale[]; fetchedAt: string | null; sample?: boolean } | null>;

export type QuickCompCachedSale = { soldPrice: number; soldDate: string; title?: string };

/**
 * Quick Comp's cached sales for Base keep only titles that are Base: a cache filled before the
 * scan grouped by parallel can hold Fuchsia /299 sales under Base, and those never price as Base.
 */
export function cachedSalesFor(
  identity: Pick<QuickCompIdentity, "parallel">,
  comps: readonly QuickCompCachedSale[],
  directory: readonly IndexedDirectoryPlayer[] | undefined,
): QuickCompCachedSale[] {
  if (!directory || (identity.parallel || "Base").toLowerCase() !== "base") return [...comps];
  return comps.filter((comp) => !comp.title || titleParallel(comp.title, directory) === "Base");
}

export type ScanCompDeps = {
  /** A read that returns null on a miss instead of fetching. */
  quickCompCache: QuickCompCacheRead;
  /** Exact-identity stored sales from public copies (lib/value/price-context.ts). */
  collectionSales: (identity: QuickCompIdentity, viewerId: string) => Promise<CardValueSale[]>;
  /** Cached sold listings whose titles name the player. Filtered to this card here. */
  soldCache?: (playerName: string) => Promise<SoldTitle[]>;
  /** A live eBay search this scan already ran, from the shared cache. Never Trawl. */
  liveCache?: (query: string) => Promise<TrawlSoldResult[] | CachedLiveSearch | null>;
  /** One live search for the parallel picked on a raw card, on its own cap. Left out: caches only. */
  pickSearch?: (query: string, userId: string) => Promise<LiveSearchResult>;
  /** The player directory, so a re-filtered live search groups sales by parallel like the scan did. */
  directory?: readonly IndexedDirectoryPlayer[];
  /** The checklist files, to tell when the print run alone names the parallel (the only one at that run). */
  products?: () => Promise<readonly ProductRecord[]>;
};

export type ScanCompOptions = {
  /** The print run the card shows (/199), so numbered listings for it count. */
  serialRun?: number | null;
  /** The live search the scan ran (from /api/scan/solds), so another parallel or grade reuses it. */
  query?: string | null;
  /** Every search the scan ran that answered. Read together: the scan counted its sales from all of them. */
  queries?: readonly string[];
  /** The collector picked this parallel on a raw card: search for exactly it (or read that search back). */
  exact?: boolean;
};

export async function lookupScanComp(
  identity: QuickCompIdentity,
  viewerId: string,
  deps: ScanCompDeps,
  options: ScanCompOptions = {},
): Promise<ScanCompResult> {
  // An Authentic slab has no grade number to match sold listings by: nothing is read or priced.
  if (isAuthenticGrade(identity.grade)) return { status: "none" };
  let failures = 0;
  let sources = 2;
  // The only parallel at this run: the run's clear majority of sales is this card, whatever the titles call it.
  let runPicked = false;
  // The parallels on the card's own product list: a sale naming one is that version's, as the scan counted it.
  let listedParallels: string[] = [];
  let products: readonly ProductRecord[] | null = null;
  if (deps.products) {
    try {
      products = await deps.products();
      if (options.serialRun) runPicked = onlyParallelAtRun(products, identity, options.serialRun);
      listedParallels = listedParallelNames(products, { yearLabel: identity.yearLabel, year: identity.year, setBrand: identity.setBrand, cardNumber: identity.cardNumber });
    } catch {
      runPicked = false;
    }
  }

  // Pricing fix 8: Quick Comp's cache, the scan's live searches and the saved sold titles are one
  // pool of listings, each sale once, priced once by the card page's matcher. Not "first source wins".
  let quick: TrawlSoldResult[] = [];
  let quickAt: string | null = null;
  // A Quick Comp entry saved without titles: matched when Quick Comp saved it, nothing to pool by.
  let untitled: QuickCompCachedSale[] = [];
  try {
    const cached = await deps.quickCompCache(identity);
    if (cached && !cached.sample && cached.comps.length > 0) {
      const titled = cached.comps.filter((comp) => comp.title?.trim());
      quick = listingsFromTitles(titled.map((comp) => ({ title: comp.title!, price: comp.soldPrice, soldAt: comp.soldDate })));
      quickAt = cached.fetchedAt;
      // As before, only without the player directory (the scan always has it): nothing to match by.
      if (titled.length === 0 && !deps.directory) untitled = [...cached.comps];
    }
  } catch {
    failures += 1;
  }

  // Another parallel or grade on the same scan: the live search already ran, so filter it again.
  const queries = [...new Set([...(options.queries ?? []), ...(options.query ? [options.query] : [])])];
  let live: TrawlSoldResult[] | null = null;
  let liveAt: string | null = null;
  if (queries.length > 0 && deps.liveCache) {
    try {
      const hit = await cachedSearches(queries, deps.liveCache);
      if (hit) {
        live = hit.results;
        liveAt = hit.fetchedAt;
      }
    } catch {
      live = null;
    }
  }

  // The scan searched before anyone knew the parallel, so its page can be full of other versions.
  // Now it's known: one search for exactly this card, added to what the scan already found.
  const exactQuery = options.exact && deps.pickSearch ? exactPickQuery(identity) : "";
  // A search that didn't run or failed. Shown only when no other source has a sale of this card.
  let missed: ScanCompResult | null = null;
  if (exactQuery) {
    const found = await deps.pickSearch!(exactQuery, viewerId).catch((): LiveSearchResult => ({ ok: false, reason: "unavailable" }));
    if (found.ok) {
      live = poolListings(live, found.results);
      liveAt = latestCheck([liveAt, found.fetchedAt]);
    } else {
      missed = found.reason === "unavailable" ? { status: "unavailable" } : { status: "limited", reason: found.reason, resetAt: found.resetAt };
    }
  }

  let savedItems: { title: string; price: number; soldAt: string | null; fetchedAt: string | null }[] = [];
  let saved: TrawlSoldResult[] = [];
  if (deps.soldCache) {
    sources += 1;
    try {
      const titles = await deps.soldCache(identity.playerName);
      savedItems = titles.map((item) => ({ title: item.title, price: Number(item.price), soldAt: item.soldAt ?? null, fetchedAt: item.fetchedAt ?? null }));
      saved = listingsFromTitles(savedItems);
    } catch {
      failures += 1;
    }
  }

  if (untitled.length > 0) {
    const result = summarizeSales(
      filterPriceOutliers(untitled.map((comp) => ({ price: comp.soldPrice, soldAt: comp.soldDate }))),
      { asOf: checkedAtFor("quick-comp", { quickAt }), source: "quick-comp" },
    );
    if (result.status === "ok") return result;
  }

  const pool = poolListings(quick, live, saved);
  if (pool.length > 0) {
    const priced = deps.directory
      ? cleanCardSales(identity, pool, deps.directory, { runPicked, listedParallels, serialRun: options.serialRun, products, picked: Boolean(options.exact) })
      : cardSales(scanMatchCard(identity, options.serialRun, products), pool);
    if (priced && priced.count > 0) {
      const source = poolSource(priced.sales, { quick, live: live ?? [] });
      const ids = priced.sales.map((sale) => sale.itemId);
      // "Updated" is when these sales were checked. A sale day stays on the sale line.
      const asOf = checkedAtFor(source, { quickAt, liveAt, savedAt: fetchedAtForSales(savedItems, saved, ids) });
      const result = scanCompFromCardSales(priced, { asOf, source });
      if (result.status === "ok") return result;
    }
  }
  // The scan's live search answered: it found none for this pick. Said so, not borrowed from collections.
  // A search for this pick that never ran is said as that, not as "No sales yet".
  if (live) return missed ?? { status: "none", searched: true };

  try {
    const sales = await deps.collectionSales(identity, viewerId);
    // Collections are the last resort, priced with the one outlier pass.
    const result = summarizeSales(
      filterPriceOutliers(sales.filter((sale) => !isSelfReported(sale.source))),
      { asOf: null, source: "collections" },
    );
    if (result.status === "ok") return result;
  } catch {
    failures += 1;
  }

  return missed ?? (failures === sources ? { status: "unavailable" } : { status: "none" });
}

/** Which source a pooled price stands on: Quick Comp's cache, then the live search, then saved titles. */
function poolSource(
  sales: readonly CleanedSale[],
  from: { quick: readonly TrawlSoldResult[]; live: readonly TrawlSoldResult[] },
): ScanCompSource {
  const ids = new Set(sales.map((sale) => sale.itemId));
  if (from.quick.some((listing) => ids.has(listing.item_id))) return "quick-comp";
  if (from.live.some((listing) => ids.has(listing.item_id))) return "live";
  return "sold-cache";
}

/**
 * The scan's searches read back from the shared cache, as one list with each sale once (the same
 * listing can answer two searches). Null when none of them is cached.
 */
function liveHit(value: TrawlSoldResult[] | CachedLiveSearch | null): { results: TrawlSoldResult[]; fetchedAt: string | null } | null {
  if (!value) return null;
  if (Array.isArray(value)) return { results: value, fetchedAt: null };
  if (!Array.isArray(value.results)) return null;
  return { results: value.results, fetchedAt: value.fetchedAt ?? null };
}

async function cachedSearches(
  queries: readonly string[],
  read: (query: string) => Promise<TrawlSoldResult[] | CachedLiveSearch | null>,
): Promise<{ results: TrawlSoldResult[]; fetchedAt: string | null } | null> {
  const answers = await Promise.all(queries.map((query) => read(query).then(liveHit).catch(() => null)));
  if (answers.every((answer) => answer === null)) return null;
  const seen = new Set<string>();
  const out: TrawlSoldResult[] = [];
  for (const result of answers.flatMap((answer) => answer?.results ?? [])) {
    const key = `${result.item_id}|${result.date_sold}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(result);
  }
  return { results: out, fetchedAt: latestCheck(answers.map((answer) => answer?.fetchedAt)) };
}

/** A collector's own entered price is not a sale anyone can check. */
function isSelfReported(source: string | null | undefined): boolean {
  const value = (source ?? "").trim().toLowerCase();
  return value === "self" || value === "owner" || value === "reported";
}
