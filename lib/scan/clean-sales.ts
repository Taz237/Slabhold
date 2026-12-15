import { cardSales, type CardSales } from "@/lib/comps/card-sales";
import { withProductList } from "@/lib/comps/known-run";
import type { MatchCard } from "@/lib/comps/match";
import type { TrawlSoldResult } from "@/lib/comps/types";
import type { ProductRecord } from "@/lib/cards/product-data";
import type { IndexedDirectoryPlayer } from "@/lib/players/types";
import { toMatchCard, type QuickCompIdentity } from "@/lib/quick-comp/identity";
import { summarizeSales, type ScanCompResult, type ScanCompSource } from "./comp";
import { groupByParallel, groupForPick, scanSalesFor, unnamedRunLabel, type ParallelGroup, type ScanSale } from "./scan-sales";

/**
 * One way to turn sold listings into a card's price, whichever source they came from (the live
 * search, Quick Comp's cache, saved listings). The scan's own filter files each title under the
 * parallel it names, so the sheet can offer the versions ("Which version?", print-run picking).
 * Once a parallel is picked, its price comes from the card page's matcher (pricing fix 8):
 * lib/comps/card-sales.ts, the same title rules, dedupe and one outlier pass as the card page.
 */

/** The group a picked parallel prices from. Open: Base, or a numbered card's run. */
export function wantedGroup(parallel: string, serialRun: number | null | undefined): string {
  const open = !parallel || parallel.toLowerCase() === "base";
  if (open && serialRun) return unnamedRunLabel(serialRun);
  return open ? "Base" : parallel;
}

/**
 * The card as the card page and Quick Comp match it: the picked parallel and grade, its print run,
 * and its own product list (the other parallels a title must not name).
 */
export function scanMatchCard(
  identity: QuickCompIdentity,
  serialRun: number | null | undefined,
  products: readonly ProductRecord[] | null | undefined,
  /**
   * isRelic: the scan read a patch, matched as one, as the card page does (card.isRelic).
   * runUnique: the print run alone picked the parallel off the checklist (onlyParallelAtRun), the
   * same fact the card page reads off its product list.
   */
  flags: { isRelic?: boolean; runUnique?: boolean } = {},
): MatchCard {
  const run = serialRun ?? identity.serialRun ?? null;
  // No openRun: like a card saved with no run, a numbered title only counts when the run is known.
  const card: MatchCard = toMatchCard({ ...identity, serialRun: run });
  // A signed card is matched as one, as the card page does (card.isAuto).
  if (identity.isAuto) card.isAuto = true;
  if (flags.isRelic) card.isRelic = true;
  const listed = withProductList(card, products ?? null);
  // Never on a /1 (fix 11): a 1/1 title that names another color is another card, as runIsUnique says.
  return flags.runUnique && run && run !== 1 ? { ...listed, runUnique: true } : listed;
}

/** The listings a group's sales came from, so the shared matcher reads each with its grade details. */
export function groupListings(sales: readonly ScanSale[], listings: readonly TrawlSoldResult[]): TrawlSoldResult[] {
  const ids = new Set(sales.map((sale) => sale.itemId));
  return listings.filter((listing) => ids.has(listing.item_id));
}

/**
 * The picked parallel's sales, as the card page counts them: title match, dedupe, one outlier
 * pass. Two sales 10x apart show, but aren't a clean last sold.
 */
export function priceScanGroup(
  card: MatchCard,
  listings: readonly TrawlSoldResult[],
  meta: { asOf: string | null; source: ScanCompSource },
): ScanCompResult {
  return scanCompFromCardSales(cardSales(card, listings), meta);
}

/** The sheet's result for sales the shared matcher already counted. */
export function scanCompFromCardSales(priced: CardSales, meta: { asOf: string | null; source: ScanCompSource }): ScanCompResult {
  const result = summarizeSales(
    priced.sales.map((sale) => ({ price: sale.price, soldAt: sale.soldAt || null })),
    meta,
  );
  return result.status === "ok" && priced.unclean ? { ...result, unclean: true } : result;
}

/** This card's sales from any source, grouped by parallel. */
export function cleanGroups(
  identity: QuickCompIdentity,
  results: readonly TrawlSoldResult[],
  directory: readonly IndexedDirectoryPlayer[],
  serialRun: number | null | undefined,
  /** The card is never a plain version (a patch card). */
  neverPlain = false,
  /** The parallels on the card's own product list, so a title naming one is never counted as Base. */
  listedParallels?: readonly string[],
): ParallelGroup[] {
  const { kept } = scanSalesFor(
    { playerName: identity.playerName, cardNumber: identity.cardNumber, serialRun: serialRun ?? null, yearLabel: identity.yearLabel, neverPlain },
    { grade: identity.grade, setBrand: identity.setBrand, parallel: identity.parallel, insertName: identity.insertName, isAuto: identity.isAuto, listedParallels },
    results,
    directory,
  );
  return groupByParallel(kept);
}

export type CleanCompOptions = {
  serialRun?: number | null;
  asOf: string | null;
  source: ScanCompSource;
  /** The print run alone picked the parallel off the checklist: the run's clear majority of sales is this card. */
  runPicked?: boolean;
  /** The parallels on the card's own product list (lib/comps/known-run.ts listedParallelNames). */
  listedParallels?: readonly string[];
  /** The checklist files, so the card is matched with its own product list, as on the card page. */
  products?: readonly ProductRecord[] | null;
  /** The scan read a patch card. */
  isRelic?: boolean;
};

/**
 * The picked parallel's sales, counted by the shared matcher. Null when the scan's filter files no
 * sale under the picked parallel.
 */
export function cleanCardSales(
  identity: QuickCompIdentity,
  results: readonly TrawlSoldResult[],
  directory: readonly IndexedDirectoryPlayer[],
  options: Omit<CleanCompOptions, "asOf" | "source">,
): CardSales | null {
  const groups = cleanGroups(identity, results, directory, options.serialRun, false, options.listedParallels);
  const group = groupForPick(groups, wantedGroup(identity.parallel, options.serialRun), Boolean(options.runPicked && options.serialRun));
  if (!group) return null;
  const card = scanMatchCard(identity, options.serialRun, options.products, { isRelic: options.isRelic, runUnique: Boolean(options.runPicked && options.serialRun) });
  return cardSales(card, groupListings(group.sales, results));
}

/** The picked parallel's clean price from any source. "none" when it has no clean sale. */
export function cleanCompFor(
  identity: QuickCompIdentity,
  results: readonly TrawlSoldResult[],
  directory: readonly IndexedDirectoryPlayer[],
  options: CleanCompOptions,
): ScanCompResult {
  const priced = cleanCardSales(identity, results, directory, options);
  if (!priced) return { status: "none" };
  return scanCompFromCardSales(priced, { asOf: options.asOf, source: options.source });
}
