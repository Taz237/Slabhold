import { CACHE_TTL_MS } from "@/lib/comps/cache-ttl";
import { listedParallelNames } from "@/lib/comps/known-run";
import { readSaysReprint } from "./reprint";
import type { CatalogCard } from "@/lib/card-catalog";
import type { ChecklistProduct } from "@/lib/cards/checklists";
import type { ProductRecord } from "@/lib/cards/product-data";
import { listingsFromTitles, poolListings } from "@/lib/comps/card-sales";
import { sharedCompValue } from "@/lib/comps/shared-value";
import { usdListing } from "@/lib/comps/currency";
import type { CleanedSale, TrawlSoldResult } from "@/lib/comps/types";
import type { IndexedDirectoryPlayer } from "@/lib/players/types";
import { toMatchCard, type QuickCompIdentity } from "@/lib/quick-comp/identity";
import type { QuickCompLimitReason } from "@/lib/quick-comp/limits";
import { compIdentityFromMatch, gradeOpen, isAuthenticGrade, scanCompGrade, type ScanCompResult } from "./comp";
import { type QuickCompCachedSale } from "./comp-lookup";
import { cleanCardSales, cleanGroups, groupListings, priceScanGroup, scanCompFromCardSales, scanMatchCard } from "./clean-sales";
import { checkedAtFor, fetchedAtForSales } from "./updated-at";
import { keepPinned, matchFromPin, pinOf, samePinnedCard, type ScanPin } from "./pin";
import { namesAgree } from "./player-lookup";
import {
  MAX_LADDER_RUNGS,
  cardSearchQuery,
  liveSearchLadder,
  rankScanMatches,
  scanChecklistKey,
  scanPlayerName,
  type ScanChecklistKey,
  type ScanMatch,
  type SoldTitle,
  unreadNumberChecklistKey,
  versionOptionsFor,
} from "./match";
import { comparableSales, ESTIMATE_MAX_CALLS, ESTIMATE_MIN_SALES, estimateFrom, estimateQueries, yearAgoParallels, type ScanEstimateResult } from "./estimate";
import { withListingPhotos } from "./listing-photo";
import { newLookupBudget, type LookupBudget } from "./live-search";
import { groupByParallel, groupFor, groupForPick, isFullerName, isUnnamedLabel, scanSalesFor, type ParallelGroup, type ScanSale, type ScanSalesResult } from "./scan-sales";
import { scanReadFrom, type ScanCapture } from "./session";

/** The match with its version open again: asked, with what it offered still on the list. */
function reopenedVersion(match: ScanMatch): ScanMatch {
  const open: ScanMatch = { ...match, parallel: "", sureness: { ...match.sureness, parallel: "unsure" } };
  delete open.parallelSource;
  return open;
}

/** One rung of the search ladder, for the dev log. Queries carry card names only, never user data. */
export type LadderLog =
  | { rung: number; query: string; ok: true; results: number; kept: number; dropped: ScanSalesResult["dropped"] }
  | { rung: number; query: string; ok: false; reason: string };

/**
 * One scan's last eBay solds. Identify first (what the card prints, plus sold
 * listings we already saved), then:
 *
 * 1. Cache first. When the card is pinned down and Quick Comp's shared cache
 *    or our saved sold listings already have sales for it, and that batch was
 *    fetched within 6 hours, those show: no cap spent, no Trawl. An older batch
 *    is not the price. The live search below refreshes it.
 * 2. Otherwise one live eBay sold search through Trawl, built from what we
 *    know (a partial identity is fine). It spends Quick Comp's caps (10 a day,
 *    and the shared 5 an hour) only on a miss, right before Trawl. The same
 *    search is shared across collectors for 6 hours.
 * 3. The sold titles help finish the identity (set, #, parallel), like saved
 *    ones do, so a logo-only Mosaic is found.
 * 4. Only sales of this exact card count: player, year, set, #, parallel, print
 *    run, and raw vs graded (a raw card never shows graded sales, a PSA 9 only
 *    PSA 9). They're stored in Quick Comp's shared cache for the next scan.
 *
 * The player is a lookup once the card's year, set and # are read: the checklist
 * (no search at all), then the sold titles for that year, set and # when most of
 * them name one player. With the player still open, that one search by the card
 * itself ("2025-26 Panini Prizm 103 /175") runs on the same caps and the same
 * shared 6-hour cache as any other, keyed by set and card #, so the next scan of
 * that card by anyone spends nothing. Its results are the card's sales too.
 *
 * A card # the card didn't print is never taken from sold titles on their word: the checklist for
 * that year and set must list the player at it. When the # is open and the checklist lists him at
 * more than one, it stays open (his cards are offered to pick from) and nothing is priced: sales
 * of his other cards are never this card's price.
 *
 * Never a made-up price: no matching sale is an honest "none", a cap is the
 * cap message, a Trawl failure is "unavailable". The identity shows either way.
 */

export type LiveSearchResult =
  | { ok: true; results: TrawlSoldResult[]; fetchedAt: string }
  | { ok: false; reason: QuickCompLimitReason; resetAt: string }
  | { ok: false; reason: "unavailable" };

export type LiveSoldsDeps = {
  directory: readonly IndexedDirectoryPlayer[];
  products: () => Promise<readonly ProductRecord[]>;
  /** The checklists for the year and set the scan read. Bundled files: never a search. */
  checklists?: (card: ScanChecklistKey) => Promise<readonly ChecklistProduct[]>;
  /** Saved sold listings (sold_comps_cache) naming this player. */
  cachedTitles: (player: string) => Promise<SoldTitle[]>;
  /** Quick Comp's shared cache for this exact card and grade. Null on a miss; never fetches. */
  quickCompCache: (identity: QuickCompIdentity) => Promise<{ comps: QuickCompCachedSale[]; fetchedAt: string | null; sample?: boolean } | null>;
  /** One Trawl sold search, shared per query. Spends the caps only on a miss, once per lookup (the budget). */
  liveSearch: (query: string, userId: string, budget?: LookupBudget) => Promise<LiveSearchResult>;
  /** Dev-only trace of each rung: the query, results back, kept, and why the rest were dropped. No user data. */
  log?: (event: LadderLog) => void;
  /** The clock, for "this year's and last year's products". Defaults to now. */
  now?: () => number;
  /** Puts this card's live sales in Quick Comp's shared cache. */
  storeQuickComp: (identity: QuickCompIdentity, sales: CleanedSale[], results: TrawlSoldResult[], meta: { query: string; fetchedAt: string }) => Promise<void>;
};

export type LiveSoldsInput = {
  capture: Pick<ScanCapture, "lines" | "backLines" | "kind" | "border" | "look" | "versionLine" | "gradeLine" | "labelOnly" | "labelUnsure" | "labelMargin" | "named" | "slabRead">;
  /** The rows the phone already ranked (catalog cards), so the re-rank keeps them. */
  rows: CatalogCard[];
  /**
   * The card the phone's own read pinned (an insert and its card #). Used when this side's read
   * comes out weaker; never over a pin of its own, and only for the same player.
   */
  pin?: ScanPin | null;
};

export type LiveSoldsResult = {
  matches: ScanMatch[];
  comp: ScanCompResult;
  /** The live search that ran, so another parallel or grade on the sheet can reuse it. */
  query: string | null;
  /**
   * Every search that answered on this lookup, in order. The sales shown (and the split by parallel)
   * are counted from all of them together, so a re-filter for another parallel reads them all.
   */
  queries?: string[];
  /**
   * Only with "No sales yet" (the search worked and found none): an estimate from last year's
   * similar cards, and last year's parallels at this print run. Never this card's price, never saved.
   */
  similar?: ScanEstimateResult;
  /** The photo check is switched on (lib/scan/ai-check.ts). Left out when it is off. */
  photoCheck?: true;
};

/** A slab with its parallel open and versions to choose from ("Which version?"), even if Base is the only one. */
export function awaitsVersion(match: ScanMatch | undefined): boolean {
  if (!match?.grade || match.parallel) return false;
  return Boolean(match.versionAsked) || (match.serialRun == null && match.parallelOptions.length > 0);
}

/** A slab whose grader (or grade) wasn't read ("Which grader?"): never priced as a raw card, never as a guessed grade. */
export function awaitsGrade(match: ScanMatch | undefined): boolean {
  return Boolean(match) && gradeOpen(match!);
}

/** An Authentic slab (no grade number): sold listings can't be matched to it, so nothing is searched or priced. Never raw prices. */
export function authenticSlab(match: ScanMatch | undefined): boolean {
  return Boolean(match) && isAuthenticGrade(scanCompGrade(match!));
}

/** The card # is open among several of the player's cards on the checklist: a pick list, never a price. */
export function awaitsCardPick(match: ScanMatch | undefined): boolean {
  return Boolean(match && !match.cardNumber && match.cardChoices?.length);
}

/** Pinned down enough to trust a cached price: the card backed the set and the number (or a slab label did). */
/** The phone's pin, for the player this side read (or, with none read, as sent). */
function phonePin(pin: ScanPin | null | undefined, player: string): ScanPin | null {
  if (!pin) return null;
  return !player || namesAgree(player, pin.playerName) ? pin : null;
}

function confident(match: ScanMatch | undefined): match is ScanMatch {
  if (!match) return false;
  return match.sureness.player !== "unsure" && match.sureness.set !== "unsure" && match.sureness.number === "sure";
}

function identityOf(match: ScanMatch): QuickCompIdentity | null {
  return compIdentityFromMatch(match, scanCompGrade(match))?.identity ?? null;
}

/** The parallels on this card's own product list, so a sale that names one is filed under it and never under Base. */
function listedFor(products: readonly ProductRecord[] | null, match: Pick<ScanMatch, "yearLabel" | "setBrand" | "cardNumber" | "sport">): string[] {
  return listedParallelNames(products, { yearLabel: match.yearLabel, year: 0, setBrand: match.setBrand, cardNumber: match.cardNumber, sport: match.sport });
}

/**
 * A saved batch is still the scan's price only inside the shared 6-hour window. No clock (tests
 * that don't set one): undated batches stay, as they always have. A dated batch older than the
 * window is ignored, and the live search runs.
 */
function batchIsFresh(fetchedAt: string | null | undefined, now: number | null): boolean {
  if (now == null || !fetchedAt) return true;
  const at = new Date(fetchedAt).getTime();
  if (Number.isNaN(at)) return false;
  const age = now - at;
  return age <= CACHE_TTL_MS && age >= -60_000;
}

async function cachedComp(
  top: ScanMatch,
  identity: QuickCompIdentity,
  titles: readonly SoldTitle[],
  deps: LiveSoldsDeps,
  products: readonly ProductRecord[] | null = null,
): Promise<ScanCompResult | null> {
  const listed = listedFor(products, top);
  // An insert with its version open (plain, Refractor, Holo) is never priced as Base: its cached
  // sales show by version, to pick, like the live search's.
  // A patch card with its run unread is the same: which version it is isn't known yet.
  const versionOpen = !top.parallel && top.serialRun == null && (Boolean(top.insertName) || Boolean(top.isRelic));
  // Pricing fix 8: Quick Comp's cache and the saved sold titles are one pool, each sale once,
  // filtered like a live sale (titles only, junk and grades out) and priced by the card page's matcher.
  const now = deps.now?.() ?? null;
  let quick: TrawlSoldResult[] = [];
  let quickAt: string | null = null;
  try {
    const cached = await deps.quickCompCache(identity);
    if (cached && !cached.sample && cached.comps.length > 0 && batchIsFresh(cached.fetchedAt, now)) {
      quick = listingsFromTitles(cached.comps.filter((comp) => comp.title?.trim()).map((comp) => ({ title: comp.title!, price: comp.soldPrice, soldAt: comp.soldDate })));
      quickAt = cached.fetchedAt;
    }
  } catch {
    // A failed cache read leaves the saved listings, then a live search.
  }
  const savedItems = titles
    .filter((item) => batchIsFresh(item.fetchedAt, now))
    .map((item) => ({ title: item.title, price: Number(item.price), soldAt: item.soldAt ?? null, fetchedAt: item.fetchedAt ?? null }));
  const saved = listingsFromTitles(savedItems);
  const pool = poolListings(quick, saved);
  if (pool.length === 0) return null;
  if (versionOpen) {
    const groups = cleanGroups(identity, pool, deps.directory, top.serialRun, Boolean(top.isRelic), listed);
    return groups.length > 0 ? { status: "split", groups: groups.map(groupSummary) } : null;
  }
  const priced = cleanCardSales(identity, pool, deps.directory, { serialRun: top.serialRun, runPicked: top.parallelSource === "run", listedParallels: listed, products, isRelic: Boolean(top.isRelic) });
  if (!priced || priced.count === 0) return null;
  const ids = priced.sales.map((sale) => sale.itemId);
  const fromQuick = quick.some((listing) => ids.includes(listing.item_id));
  // "Updated" is when these sales were checked. A sale day stays on the sale line.
  const result = scanCompFromCardSales(priced, {
    asOf: checkedAtFor(fromQuick ? "quick-comp" : "sold-cache", {
      quickAt,
      savedAt: fetchedAtForSales(savedItems, saved, ids),
    }),
    source: fromQuick ? "quick-comp" : "sold-cache",
  });
  return result.status === "ok" ? result : null;
}

function liveTitles(results: readonly TrawlSoldResult[]): SoldTitle[] {
  return results
    .flatMap((result) => usdListing(result) ?? [])
    .filter((result) => typeof result?.title === "string" && result.title.trim())
    .map((result) => ({ title: result.title, price: result.sale_price, soldAt: result.date_sold }));
}

/** This exact card's sales from the live results: the card-page rules, print run and grade included. */
export function liveSalesFor(match: ScanMatch, identity: QuickCompIdentity, results: readonly TrawlSoldResult[]): CleanedSale[] {
  return sharedCompValue({ ...toMatchCard(identity), serialRun: match.serialRun }, [...results]).sales;
}

export async function lookupLiveSolds(
  input: LiveSoldsInput,
  userId: string,
  deps: LiveSoldsDeps,
): Promise<LiveSoldsResult> {
  // The listings the search returned also give each match a photo of that exact card. No extra search.
  const results: TrawlSoldResult[] = [];
  const found = await lookupSolds(input, userId, deps, results);
  return { ...found, matches: withListingPhotos(found.matches, results, deps.directory) };
}

async function lookupSolds(
  input: LiveSoldsInput,
  userId: string,
  deps: LiveSoldsDeps,
  results: TrawlSoldResult[],
): Promise<LiveSoldsResult> {
  const read = scanReadFrom({ ...input.capture, image: null }, deps.directory);
  // A reprint is never priced from the original card's sales: no cache read, no search, no card,
  // and no pin from the phone brings one back.
  if (readSaysReprint(read)) return { matches: [], comp: { status: "none" }, query: null };
  const player = scanPlayerName(read, deps.directory);
  let products: readonly ProductRecord[] | null = null;
  try {
    products = await deps.products();
  } catch {
    products = null;
  }
  let checklists: readonly ChecklistProduct[] | null = null;
  const card = scanChecklistKey(read, deps.directory);
  if (card && deps.checklists) {
    try {
      checklists = await deps.checklists(card);
    } catch {
      checklists = null;
    }
  }
  const rankRaw = (soldTitles: readonly SoldTitle[]) =>
    rankScanMatches(read, input.rows, { directory: deps.directory, products, soldTitles, checklists }).matches;
  // The card alone. When it pins an insert and its # (or the phone's read did), nothing later
  // replaces or drops that card: sold titles and caches only add to it (parallel, price, photo).
  const readTop = rankRaw([])[0] ?? null;
  const pin = pinOf(readTop) ?? phonePin(input.pin, player || readTop?.playerName || "");
  let fallback: ScanMatch | null = readTop && pin && samePinnedCard(pin, readTop) ? readTop : null;
  if (pin && !fallback) {
    let pinLists = checklists;
    if (deps.checklists) {
      try {
        pinLists = [...(checklists ?? []), ...(await deps.checklists({ years: [pin.yearLabel], setBrand: pin.setBrand, sport: pin.sport }))];
      } catch {
        pinLists = checklists;
      }
    }
    fallback = matchFromPin(pin, versionOptionsFor(products, pin, pinLists));
  }
  const rankOnce = (soldTitles: readonly SoldTitle[]) => keepPinned(pin, rankRaw(soldTitles), fallback);
  // Sold titles named a year, set and # the card didn't print: that set's checklist is loaded (a
  // bundled file, never a search) and the # checked against it before anything is shown or priced.
  const rank = async (soldTitles: readonly SoldTitle[]): Promise<ScanMatch[]> => {
    const ranked = rankOnce(soldTitles);
    const more = unreadNumberChecklistKey(ranked[0], checklists);
    if (!more || !deps.checklists) return ranked;
    try {
      const extra = await deps.checklists(more);
      if (extra.length === 0) return ranked;
      checklists = [...(checklists ?? []), ...extra];
    } catch {
      return ranked;
    }
    return rankOnce(soldTitles);
  };

  // The name the card printed, or the one the checklist puts on this card #.
  const named = player || rankOnce([])[0]?.playerName || "";
  let saved: SoldTitle[] = [];
  if (named) {
    try {
      saved = await deps.cachedTitles(named);
    } catch {
      saved = [];
    }
  }
  const first = await rank(saved);
  const top = first[0];
  // The search by the card itself (year, set, #): only while the player is open.
  const byCard = top && !top.playerName ? cardSearchQuery(read, top, deps.directory) : "";

  // No player read and no card to look one up by: no search, ever.
  if (!named && !byCard) return { matches: first, comp: { status: "none" }, query: null };

  // The card # is open and the checklist lists him at more than one in this year and set: his cards
  // are offered to pick from. No search and no price until one is picked: open beats wrong.
  if (awaitsCardPick(top)) return { matches: first, comp: { status: "none" }, query: null };

  // A slab whose grader or grade wasn't read: the sheet asks "Which grader?" first. No cache read,
  // no search, no price until the collector says. Never a raw card's price for a slab.
  if (awaitsGrade(top)) return { matches: first, comp: { status: "grade" }, query: null };

  // A slab whose label named no parallel, in a set with versions that look like Base: the sheet
  // asks "Which version?" first. No cache read, no search, no price until the collector picks.
  if (awaitsVersion(top)) return { matches: first, comp: { status: "version" }, query: null };

  // An Authentic slab: no cache read, no search, no price. Its sales can't be told from raw or
  // numbered-grade sales by their titles, so it shows none instead of someone else's.
  if (authenticSlab(top)) return { matches: first, comp: { status: "none" }, query: null };

  // 1. Cache first, only for a card the scan pinned down.
  if (confident(top)) {
    const identity = identityOf(top);
    if (identity) {
      const cached = await cachedComp(top, identity, saved, deps, products);
      if (cached) return { matches: first, comp: cached, query: null };
    }
  }

  // 2. The search ladder, built from what we know: stop at the first rung that finds this card's sales.
  // With the player open, the search by the card goes first: one precise search whose titles can
  // name the player and are this card's sales. A name nothing backs yet keeps its ladder after it.
  const ladder = named ? liveSearchLadder(read, top, deps.directory) : [];
  let queue = byCard ? [byCard, ...ladder] : ladder;
  if (queue.length === 0) return { matches: first, comp: { status: "none" }, query: null };
  const budget = newLookupBudget();
  let fetchedAt = "";
  let usedQuery: string | null = null;
  // Every rung that answered: their results are grouped together, so a later re-filter needs them all.
  const answered: string[] = [];
  let matches = first;
  let found: ScanSalesResult = { kept: [], dropped: emptyDropped() };
  const tried = new Set<string>();
  let searchedAs = top?.playerName || named;
  while (queue.length > 0 && tried.size < MAX_LADDER_RUNGS) {
    const query = queue.shift()!;
    if (tried.has(query)) continue;
    const index = tried.size;
    tried.add(query);
    const live = await deps.liveSearch(query, userId, budget).catch((): LiveSearchResult => ({ ok: false, reason: "unavailable" }));
    if (!live.ok) {
      deps.log?.({ rung: index, query, ok: false, reason: live.reason });
      // A cap: say so, never "no sales".
      if (live.reason === "daily" || live.reason === "hourly" || live.reason === "safety") {
        return { matches, comp: { status: "limited", reason: live.reason, resetAt: live.resetAt }, query: usedQuery, queries: answered };
      }
      // Out of credits: no more Trawl calls this lookup, and nothing to show but that.
      if (budget.outOfCredits) return { matches, comp: { status: "unavailable" }, query: usedQuery, queries: answered };
      // One failed search never wipes out the others: try the next rung. "Unavailable" only when none answered.
      continue;
    }
    usedQuery = query;
    answered.push(query);
    fetchedAt = live.fetchedAt;
    results.push(...live.results);
    // 3. The sold titles help finish the identity (set, #, parallel).
    matches = await rank([...saved, ...liveTitles(results)]);
    const best = matches[0];
    // The titles named the year and set, and the checklist lists him at more than one # there: the
    // sales are of several of his cards. None is this card's price until its # is picked.
    if (awaitsCardPick(best)) return { matches, comp: { status: "none", searched: true }, query: usedQuery, queries: answered };
    // The re-rank left a slab with its grade open: nothing is priced until the collector says.
    const grade = best ? scanCompGrade(best) : null;
    if (best && grade == null) return { matches, comp: { status: "grade" }, query: usedQuery, queries: answered };
    found = best?.playerName && grade != null
      ? scanSalesFor(
          { ...best, neverPlain: Boolean(best.isRelic) },
          { grade, setBrand: best.setBrand, parallel: best.parallel, insertName: best.insertName, isAuto: best.isAuto, listedParallels: listedFor(products, best) },
          results,
          deps.directory,
        )
      : found;
    deps.log?.({ rung: index, query, ok: true, results: live.results.length, kept: found.kept.length, dropped: found.dropped });
    if (found.kept.length > 0) break;
    // The titles just named the player: the rest of the ladder searches by that name.
    if (best?.playerName && best.playerName !== searchedAs) {
      searchedAs = best.playerName;
      queue = liveSearchLadder(read, best, deps.directory);
    }
  }

  if (!usedQuery) return { matches, comp: { status: "unavailable" }, query: null };
  // Base settled by the card's era alone (a raw card from before parallels): one sale that names
  // another version (Tiffany, Gold) and it is asked again, with that version's row to pick.
  if (matches[0]?.parallelSource === "era" && groupByParallel(found.kept).some((group) => group.label !== "Base" && !isUnnamedLabel(group.label))) {
    matches = [reopenedVersion(matches[0]), ...matches.slice(1)];
  }
  const best = matches[0];
  if (!best) return { matches: first, comp: { status: "none", searched: true }, query: usedQuery, queries: answered };
  // The player is still open (an unverified name no title carried): nothing is priced for nobody.
  if (!best.playerName) return { matches, comp: { status: "none", searched: true }, query: usedQuery, queries: answered };
  if (found.kept.length === 0) {
    // "No sales yet": the search worked and found none. Only then, last year's similar cards.
    const similar = await similarCards(best, userId, budget, deps);
    return { matches, comp: { status: "none", searched: true }, query: usedQuery, queries: answered, ...(similar ? { similar } : {}) };
  }

  // Each live sale once, however many rungs returned it.
  const pooled = poolListings(results);
  // 4. Sales by parallel: the picked parallel's group, labelled. With the parallel open, only a group
  // that's most of the sales (2+) is priced, and the card takes its name; otherwise the groups show.
  const groups = groupByParallel(found.kept);
  const leader = groups[0];
  // An unnumbered card with its parallel open shows Base: priced from Base sales only, with the
  // other parallels offered to tap. Never Silver from a title majority.
  // An autograph or a named variation is never Base: its parallel stays open until its sales name it.
  if (!best.parallel && best.serialRun == null && !best.isAuto && !best.subset) {
    const base = groupFor(groups, "Base");
    // Never a silent Base on a card that isn't pinned down: with its card # open, "Base" is every
    // plain card of his (the device's Rookie Code RC-3 priced from 31 of them), and an insert's
    // plain version is the insert, not the base card. Its sales show by version, to pick.
    if (!base || !best.cardNumber || best.insertName) {
      return { matches, comp: { status: "split", groups: groups.map(groupSummary), ...(base ? {} : { missing: "Base" }) }, query: usedQuery, queries: answered };
    }
    const baseIdentity = identityOf(best);
    if (!baseIdentity) return { matches, comp: { status: "none", searched: true }, query: usedQuery, queries: answered };
    const priced = priceScanGroup(scanMatchCard(baseIdentity, best.serialRun, products, { isRelic: best.isRelic }), groupListings(base.sales, pooled), { asOf: fetchedAt || null, source: "live" });
    if (priced.status !== "ok") return { matches, comp: { status: "none", searched: true }, query: usedQuery, queries: answered };
    return {
      matches,
      comp: { ...priced, parallel: base.label, groups: groupCounts(groups, base, priced.nSales) },
      query: usedQuery,
      queries: answered,
    };
  }
  // A patch card whose serial wasn't read (foil, glare, printed sideways): nothing says which version
  // it is, so no group is its price. The sales show by version and run, to pick. Never a guess.
  if (!best.parallel && best.serialRun == null && best.isRelic) {
    return { matches, comp: { status: "split", groups: groups.map(groupSummary) }, query: usedQuery, queries: answered };
  }
  if (!best.parallel && !isMajority(leader, found.kept.length)) {
    return { matches, comp: { status: "split", groups: groups.map(groupSummary) }, query: usedQuery, queries: answered };
  }
  // The card showed a color and a print run that fits more than one parallel (blue /150 is Blue
  // Rainbow and Blue Holo Foil). A sales majority must not pick one. The groups stay, to tap.
  if (!best.parallel && best.colorRunOpen) {
    return { matches, comp: { status: "split", groups: groups.map(groupSummary) }, query: usedQuery, queries: answered };
  }
  // A colored group takes the card's parallel chip. A Base majority, or a numbered card's sales that
  // name no color ("/299, parallel not named"), leave it open.
  if (!best.parallel && leader.label !== "Base" && !isUnnamedLabel(leader.label)) matches = [withSalesParallel(best, leader.label), ...matches.slice(1)];
  // A parallel the print run alone picked off the checklist prices from the run's clear majority,
  // whatever those titles call it: "Pink/Red" sales are the Fuchsia Border /299.
  // A parallel read off sold titles is only their color ("Gold"). When most of this card's own sales
  // spell it out ("Gold Rainbow"), that is the card's parallel, and only those sales price it.
  const fuller =
    best.parallel && best.parallelSource === "sales" && !groupFor(groups, best.parallel) && isMajority(leader, found.kept.length) && isFullerName(leader.label, best.parallel)
      ? leader
      : null;
  if (fuller) matches = [withSalesParallel(best, fuller.label), ...matches.slice(1)];
  const group = fuller ?? (best.parallel ? groupForPick(groups, best.parallel, best.parallelSource === "run" && best.serialRun != null) : leader);
  if (!group) return { matches, comp: { status: "split", groups: groups.map(groupSummary) }, query: usedQuery, queries: answered };
  // The picked parallel's price comes from the card page's matcher (pricing fix 8): the version the
  // scan settled on, its grade, run and product list. Identity open: nothing to price.
  const identity = identityOf(matches[0]);
  if (!identity) return { matches, comp: { status: "none", searched: true }, query: usedQuery, queries: answered };
  const comp = priceScanGroup(scanMatchCard(identity, matches[0].serialRun, products, { isRelic: matches[0].isRelic, runUnique: matches[0].parallelSource === "run" }), groupListings(group.sales, pooled), { asOf: fetchedAt || null, source: "live" });
  if (comp.status !== "ok") return { matches, comp: { status: "none", searched: true }, query: usedQuery, queries: answered };

  // Stored for the next scan or Quick Comp only when the parallel was known: an open one would file under Base.
  if (identity && best.parallel && usedQuery) {
    try {
      await deps.storeQuickComp(identity, group.sales.map(toCleanedSale), results, { query: usedQuery, fetchedAt });
    } catch {
      // The prices still show; the next scan searches again.
    }
  }
  return {
    matches,
    comp: { ...comp, parallel: group.label, groups: groupCounts(groups, group, comp.nSales) },
    query: usedQuery,
      queries: answered,
  };
}

/**
 * Last year's similar cards for a card with no sales: at most ESTIMATE_MAX_CALLS more Trawl calls
 * on the same lookup (no second cap spent), none once Trawl says the account is out of credits.
 * A failed search here is just no estimate: the sheet still says "No sales yet".
 */
async function similarCards(best: ScanMatch, userId: string, budget: LookupBudget, deps: LiveSoldsDeps): Promise<ScanEstimateResult | null> {
  // Only this year's and last year's products: an older card with no sales spends no extra searches.
  const thisYear = new Date((deps.now ?? Date.now)()).getUTCFullYear();
  const cardYear = Number(/^(\d{4})/.exec(best.yearLabel)?.[1] ?? Number.NaN);
  if (!(cardYear >= thisYear - 1)) return null;
  const queries = estimateQueries(best);
  if (queries.length === 0 || budget.outOfCredits) return null;
  budget.maxCalls = budget.calls + ESTIMATE_MAX_CALLS;
  const results: TrawlSoldResult[] = [];
  let answered = false;
  for (const query of queries) {
    const live = await deps.liveSearch(query, userId, budget).catch((): LiveSearchResult => ({ ok: false, reason: "unavailable" }));
    if (!live.ok) {
      if (budget.outOfCredits || live.reason !== "unavailable") break;
      continue;
    }
    answered = true;
    results.push(...live.results);
    const sales = comparableSales(best, results, deps.directory);
    const narrowed = best.parallel ? sales.filter((sale) => sale.parallel.toLowerCase() === best.parallel.toLowerCase()) : sales;
    if (narrowed.length >= ESTIMATE_MIN_SALES) break;
  }
  if (!answered) return null;
  const sales = comparableSales(best, results, deps.directory);
  const estimate = estimateFrom(best, sales);
  const parallels = yearAgoParallels(best, sales);
  return estimate || parallels.length > 0 ? { estimate, parallels } : null;
}

/** Most of the sales (and at least 2) name this parallel. */
function isMajority(group: { sales: readonly unknown[] } | undefined, total: number): group is ParallelGroup {
  return Boolean(group) && group!.sales.length >= 2 && group!.sales.length * 2 > total;
}

/** The card with the parallel most of its sales name, preselected and marked as from sales. */
export function withSalesParallel(match: ScanMatch, label: string): ScanMatch {
  const option = { name: label, serialRun: match.serialRun };
  return {
    ...match,
    parallel: label,
    parallelSource: "sales",
    sureness: { ...match.sureness, parallel: "likely" },
    parallelOptions: [option, ...match.parallelOptions.filter((item) => item.name !== label)],
  };
}

/** A parallel's sales in one line: how many, and the newest price. */
/**
 * Each version's sale count for the "Which version?" list. The priced one shows the count its price
 * stands on (the shared matcher's, pricing fix 11), so its chip and the price never disagree.
 */
export function groupCounts(groups: readonly ParallelGroup[], priced: ParallelGroup, nSales: number): { label: string; nSales: number }[] {
  return groups.map((item) => ({ label: item.label, nSales: item === priced ? nSales : item.sales.length }));
}

function groupSummary(group: ParallelGroup) {
  const newest = [...group.sales].sort((a, b) => (b.soldAt ?? "").localeCompare(a.soldAt ?? ""))[0];
  return {
    label: group.label,
    nSales: group.sales.length,
    lastPriceCents: newest ? Math.round(newest.price * 100) : null,
    lastSoldAt: newest?.soldAt ?? null,
  };
}

function emptyDropped(): ScanSalesResult["dropped"] {
  return { junk: 0, player: 0, number: 0, run: 0, year: 0, grade: 0, removed: 0, set: 0, currency: 0 };
}

function toCleanedSale(sale: ScanSale): CleanedSale {
  return {
    itemId: sale.itemId,
    title: sale.title,
    price: sale.price,
    currency: "USD",
    soldAt: sale.soldAt ?? "",
    grader: null,
    grade: null,
    url: "",
  };
}

