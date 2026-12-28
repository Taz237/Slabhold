import { withoutSetWord } from "./set-word";
import { cardSales, type CardSales } from "@/lib/comps/card-sales";
import { withProductList } from "@/lib/comps/known-run";
import { stripTeamNames, type MatchCard } from "@/lib/comps/match";
import type { TrawlSoldResult } from "@/lib/comps/types";
import type { ProductRecord } from "@/lib/cards/product-data";
import type { IndexedDirectoryPlayer } from "@/lib/players/types";
import { toMatchCard, type QuickCompIdentity } from "@/lib/quick-comp/identity";
import { summarizeSales, type ScanCompResult, type ScanCompSource } from "./comp";
import { groupByParallel, groupForPick, isUnnamedLabel, scanSalesFor, unnamedRunLabel, type ParallelGroup, type ScanSale } from "./scan-sales";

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
  /**
   * The collector picked this parallel, so it's known: every title that names nothing the pick
   * doesn't ("Aqua" for Aqua Refractor, "Zebra" for Concourse Zebra) goes to the card page's matcher,
   * which decides. Without it, only the one group under the pick's own name is read.
   */
  picked?: boolean;
};

const wordsOf = (text: string) => text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
/** Words a listed name can carry that a title says about any card of the set. */
const SAYS_NOTHING = ["refractor", "border", "prizm", "prizms", "basketball", "football", "baseball", "hockey"];

/**
 * The title's own words for its parallel are all in the pick ("Yellow Xfractor" in Yellow X-Fractor).
 * "Blue Wave" isn't in Blue. A plain title counts only when the pick has a word of its own to look
 * for: in Mosaic, "Mosaic" is also the name of the set.
 */
function namesNothingElse(label: string, identity: Pick<QuickCompIdentity, "parallel" | "setBrand">): boolean {
  if (label === "Base" || isUnnamedLabel(label)) return wordsOf(identity.parallel).some((word) => !wordsOf(identity.setBrand).includes(word));
  const pick = wordsOf(identity.parallel).join("");
  return wordsOf(label).every((word) => word === "refractor" || word === "border" || pick.includes(word));
}

/**
 * A pick no title can be trusted to name on its own, so it keeps the strict reading: a part of the
 * set with its own versions (Mosaic's "Hall of Fame" beside "Hall of Fame Mosaic Green"), or a name
 * only the set's own word sets apart from another ("Topps Refractor" and "Refractor").
 */
function pickIsUnclear(identity: Pick<QuickCompIdentity, "parallel" | "setBrand">, listed: readonly string[]): boolean {
  const names = listed.map((name) => wordsOf(name).join(" "));
  const pick = wordsOf(identity.parallel);
  const name = pick.join(" ");
  if (!names.includes(name) && names.filter((item) => item.startsWith(`${name} `)).length >= 3) return true;
  const bare = pick.filter((word) => !wordsOf(identity.setBrand).includes(word)).join(" ");
  return bare !== name && names.includes(bare);
}

/** The title says a longer version on the card's own list: "Gold International" is never the Gold, even at the same /10. */
function namesLongerVersion(title: string, identity: Pick<QuickCompIdentity, "parallel" | "setBrand" | "playerName">, listed: readonly string[]): boolean {
  const pick = wordsOf(identity.parallel);
  const skip = new Set([...pick, ...wordsOf(identity.setBrand), ...wordsOf(identity.playerName), ...SAYS_NOTHING]);
  const said = new Set(wordsOf(stripTeamNames(title)));
  return listed.some((name) => {
    const words = wordsOf(name);
    const more = words.filter((word) => !skip.has(word));
    return more.length > 0 && pick.every((word) => words.includes(word)) && more.every((word) => said.has(word));
  });
}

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
  const group = groupForPick(groups, wantedGroup(withoutSetWord(identity.parallel, options.listedParallels ?? [], identity.setBrand), options.serialRun), Boolean(options.runPicked && options.serialRun));
  const picked = Boolean(options.picked) && !pickIsUnclear(identity, options.listedParallels ?? []);
  const read = picked ? groups.filter((item) => item === group || namesNothingElse(item.label, identity)) : group ? [group] : [];
  if (read.length === 0) return null;
  const found = read.flatMap((item) => item.sales);
  const sales = picked ? found.filter((sale) => !namesLongerVersion(sale.title, identity, options.listedParallels ?? [])) : found;
  const card = scanMatchCard(identity, options.serialRun, options.products, { isRelic: options.isRelic, runUnique: Boolean(options.runPicked && options.serialRun) });
  return cardSales(card, groupListings(sales, results));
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
