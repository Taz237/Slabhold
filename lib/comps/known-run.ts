import { parallelMatchKey, sameParallelLoosely } from "@/lib/cards/parallels";
import { displayParallelName, onlyParallelAtRun, parallelsIn, productPhrase, rowsForCard, sameSeason, type ProductParallelRow, type ProductRecord } from "@/lib/cards/product-data";
import { SEARCH_COLOR_WORDS, type MatchCard } from "./match";

type RunCard = Pick<MatchCard, "yearLabel" | "year" | "setBrand" | "cardNumber" | "parallel" | "sport">;

/**
 * The print run the checklist gives this card's parallel ("Gold Refractor" in 2025 Topps Chrome
 * is /50). The exact name first, else the one name that matches give or take "Refractor" or
 * "Border" ("Gold" is Gold Refractor). Null for Base, an unnumbered or unknown parallel, a run
 * that varies, or lists that disagree. With no sport saved, every list for that year and set
 * has to agree.
 */
export function knownPrintRun(products: readonly ProductRecord[] | null, card: RunCard): number | null {
  const parallel = (card.parallel ?? "").trim();
  if (!products?.length || !parallel || parallelMatchKey(parallel) === "base") return null;
  const yearLabel = (card.yearLabel ?? "").trim() || (card.year > 0 ? String(card.year) : "");
  const phrase = productPhrase(card.setBrand);
  if (!yearLabel || !phrase) return null;
  const sport = (card.sport ?? "").trim().toLowerCase();
  const lists = products.filter(
    (product) =>
      sameSeason(product.yearLabel, yearLabel) &&
      productPhrase(product.product) === phrase &&
      (!sport || product.sport.trim().toLowerCase() === sport),
  );
  if (lists.length === 0) return null;
  const runs = new Set<number | null>();
  for (const product of lists) {
    const options = parallelsIn([product], product.sport, product.yearLabel, product.product, card.cardNumber);
    const key = parallelMatchKey(displayParallelName(parallel));
    const exact = options.filter((option) => parallelMatchKey(option.name) === key);
    const found = exact.length > 0 ? exact : options.filter((option) => sameParallelLoosely(option.name, parallel));
    if (found.length !== 1) return null;
    runs.add(found[0].runVaries ? null : found[0].serialRun);
  }
  const [run] = [...runs];
  return runs.size === 1 && typeof run === "number" && run > 0 ? run : null;
}

/**
 * Every row the card's lists carry under this parallel's name, in any subset or card range, has
 * this one run. False when the same name is printed to two runs or its run varies.
 */
function everyRowHasRun(products: readonly ProductRecord[] | null, card: RunCard, run: number): boolean {
  const rows = listsFor(products, card).flatMap((product) => product.parallels).filter((row) => rowIsParallel(row, card.parallel));
  return rows.length > 0 && rows.every((row) => !row.runVaries && row.serialRun === run);
}

/** The card's own product lists: its year, set and sport. */
function listsFor(products: readonly ProductRecord[] | null, card: RunCard): ProductRecord[] {
  if (!products?.length) return [];
  const yearLabel = (card.yearLabel ?? "").trim() || (card.year > 0 ? String(card.year) : "");
  const phrase = productPhrase(card.setBrand);
  const sport = (card.sport ?? "").trim().toLowerCase();
  return products.filter((product) => sameSeason(product.yearLabel, yearLabel) && productPhrase(product.product) === phrase && (!sport || product.sport.trim().toLowerCase() === sport));
}

function rowIsParallel(row: ProductParallelRow, parallel: string | undefined): boolean {
  const name = (parallel ?? "").trim();
  return parallelMatchKey(displayParallelName(row.name)) === parallelMatchKey(displayParallelName(name)) || sameParallelLoosely(row.name, name);
}

function colorWords(name: string): string[] {
  return name.toLowerCase().split(/[^a-z0-9]+/).filter((word) => SEARCH_COLOR_WORDS.has(word));
}

/**
 * Two things the checklist can say about a numbered parallel whose run is certain:
 *  - colorRunUnique: no other parallel of this card shares one of its color words and its run
 *    (only one Blue /500), so a title's color word plus that run names it;
 *  - numberOptional: the name is printed in this card's range only (Gold Sandglitter is a base
 *    parallel, never an insert's), so a title with no card number can still be this card.
 * Both false when the run is not certain or there is no list.
 */
function checklistFacts(products: readonly ProductRecord[] | null, card: RunCard & { serialRun?: number | null; runFromChecklist?: boolean }): { colorRunUnique: boolean; numberOptional: boolean } {
  const none = { colorRunUnique: false, numberOptional: false };
  const run = card.serialRun;
  if (!card.runFromChecklist || typeof run !== "number" || run <= 0) return none;
  const lists = listsFor(products, card);
  if (lists.length === 0) return none;
  const colors = colorWords(card.parallel ?? "");
  let colorRunUnique = colors.length > 0;
  let numberOptional = true;
  for (const product of lists) {
    const all = product.parallels.filter((row) => rowIsParallel(row, card.parallel));
    const mine = rowsForCard(product.parallels, card.cardNumber);
    const own = mine.filter((row) => rowIsParallel(row, card.parallel));
    // Rows with no card range are for every card: the name is not this range's alone.
    if (own.length === 0 || own.length !== all.length || all.some((row) => !row.cardPrefixes)) numberOptional = false;
    const rival = mine.some(
      (row) => !rowIsParallel(row, card.parallel) && (row.runVaries || row.serialRun === run) && colorWords(row.name).some((word) => colors.includes(word)),
    );
    if (rival) colorRunUnique = false;
  }
  return { colorRunUnique, numberOptional };
}

/** Words sellers leave off a longer checklist name: "Blue Foil" for "Blue Holo Foil". */
const FINISH_WORDS = new Set(["holo", "foil"]);

function nameWords(name: string): string[] {
  return name.toLowerCase().split(/[^a-z0-9]+/).filter((word) => word && word !== "and");
}

/**
 * The checklist parallel a shortened name is, when exactly one parallel at this run contains
 * every saved word and the words left out are only holo or foil. "Blue Foil" /150 is Blue Holo
 * Foil. "Blue" /150 is not: Blue Rainbow contains "blue" too. "Blue Foil" on 2026 Topps baseball
 * is not: Blue Rainbow Foil contains those words as well. Null when the lists disagree or the
 * card has no sport to pick one list.
 */
function finishAliasFor(
  products: readonly ProductRecord[] | null,
  card: RunCard & { serialRun?: number | null },
): { name: string; finish: string[]; rivals: string[][]; alwaysThisRun: boolean } | null {
  const run = card.serialRun;
  const parallel = (card.parallel ?? "").trim();
  if (!products?.length || typeof run !== "number" || run <= 0 || !parallel || parallelMatchKey(parallel) === "base") return null;
  if (!card.cardNumber?.trim()) return null;
  const saved = nameWords(displayParallelName(parallel));
  if (saved.length === 0) return null;
  const lists = listsFor(products, card);
  const mine = lists.flatMap((product) => rowsForCard(product.parallels, card.cardNumber));
  const atRun = mine.filter((row) => row.runVaries || row.serialRun === run);
  const contains = new Map<string, string>();
  for (const row of atRun) {
    const name = displayParallelName(row.name);
    const words = nameWords(name);
    if (!saved.every((word) => words.includes(word))) continue;
    const key = parallelMatchKey(name);
    if (key && !contains.has(key)) contains.set(key, name);
  }
  if (contains.size !== 1) return null;
  const [name] = [...contains.values()];
  const words = nameWords(name);
  const finish = words.filter((word) => FINISH_WORDS.has(word));
  const core = words.filter((word) => !FINISH_WORDS.has(word));
  const extra = words.filter((word) => !saved.includes(word));
  if (finish.length === 0 || core.length === 0 || extra.some((word) => !FINISH_WORDS.has(word))) return null;
  const ownKey = parallelMatchKey(name);
  const rivals = new Map<string, string[]>();
  for (const row of atRun) {
    const rival = displayParallelName(row.name);
    const key = parallelMatchKey(rival);
    if (!key || key === ownKey || rivals.has(key)) continue;
    rivals.set(key, nameWords(rival));
  }
  const named = lists.flatMap((product) => product.parallels).filter((row) => parallelMatchKey(displayParallelName(row.name)) === ownKey);
  const alwaysThisRun = named.length > 0 && named.every((row) => !row.runVaries && row.serialRun === run);
  return { name, finish, rivals: [...rivals.values()], alwaysThisRun };
}

/**
 * The card with its known print run, when the owner saved none, marked as from the checklist: its
 * sold filter also keeps titles that print no run (sellers often leave "/50" out). A saved run
 * always wins. It keeps the strict rule unless the checklist gives that parallel the same single
 * run: a name with more than one run, or no list, still needs the run in the title.
 */
export function withKnownRun<T extends RunCard & { serialRun?: number | null; runFromChecklist?: boolean }>(
  card: T,
  products: readonly ProductRecord[] | null,
): T {
  const run = knownPrintRun(products, card);
  if (typeof card.serialRun === "number" && card.serialRun > 0) {
    // The owner's run and the checklist's one run agree: the parallel is always numbered to it,
    // so a title that names the parallel and prints no run is still this card.
    return run === card.serialRun && everyRowHasRun(products, card, run) ? { ...card, runFromChecklist: true } : card;
  }
  return run ? { ...card, serialRun: run, runFromChecklist: true } : card;
}

/**
 * The card as its sold filter needs it: its known print run (withKnownRun), and the other parallels
 * on its own product list, so a sale that names one of them is never counted as this card's
 * (MatchCard.otherParallels). With no list for the card it is the card, unchanged.
 */
export function withProductList<
  T extends RunCard & {
    serialRun?: number | null;
    runFromChecklist?: boolean;
    otherParallels?: readonly string[];
    colorRunUnique?: boolean;
    numberOptional?: boolean;
    runUnique?: boolean;
    borderRivalRuns?: readonly (number | null)[];
    borderListChecked?: boolean;
    finishAlias?: MatchCard["finishAlias"];
  },
>(card: T, products: readonly ProductRecord[] | null): T {
  const known = withKnownRun(card, products);
  // A "Border" parallel's own list was found and read for rivals: only then may a title skip "Border" (fix 11).
  const borderChecked = /\bborder\b/i.test(card.parallel ?? "") && listsFor(products, card).length > 0 ? { borderListChecked: true } : {};
  const alias = finishAliasFor(products, known);
  const finish = alias
    ? {
        finishAlias: { name: alias.name, finish: alias.finish, rivals: alias.rivals },
        ...(alias.alwaysThisRun ? { runFromChecklist: true as const } : {}),
      }
    : {};
  const others = otherListedParallels(products, card);
  if (others.length === 0) return { ...known, ...borderChecked, ...finish };
  const facts = checklistFacts(products, known);
  const rivals = borderRivalRuns(products, known);
  return {
    ...known,
    ...borderChecked,
    ...finish,
    otherParallels: others,
    ...(facts.colorRunUnique ? { colorRunUnique: true } : {}),
    ...(facts.numberOptional ? { numberOptional: true } : {}),
    ...(runIsUnique(products, known) ? { runUnique: true } : {}),
    ...(rivals.length > 0 ? { borderRivalRuns: rivals } : {}),
  };
}

/**
 * The checklist prints no other parallel of this card at its print run (onlyParallelAtRun): a title
 * that prints that run is this parallel's sale whatever it calls the color (pricing fix 8). Never
 * for a /1: a 1/1 title that names another color is another card.
 */
function runIsUnique(products: readonly ProductRecord[] | null, card: RunCard & { serialRun?: number | null }): boolean {
  const run = card.serialRun;
  const parallel = (card.parallel ?? "").trim();
  if (!products?.length || typeof run !== "number" || run <= 0 || !parallel || parallelMatchKey(parallel) === "base") return false;
  // A 1/1 is never named by its run: every color has its own one (fix 11).
  if (run === 1) return false;
  const yearLabel = (card.yearLabel ?? "").trim() || (card.year > 0 ? String(card.year) : "");
  return onlyParallelAtRun(products, { yearLabel, setBrand: card.setBrand, cardNumber: card.cardNumber ?? "", parallel }, run);
}

/** A parallel name's words, without "Border". */
function wordsWithoutBorder(name: string): string[] {
  return name.toLowerCase().split(/[^a-z0-9]+/).filter((word) => word && word !== "border");
}

/**
 * The print runs of other parallels on the card's list that keep every word of its name but
 * "Border" (Blue Pattern /150 for Blue Border /150): a title that leaves "Border" out could be one
 * of them. Null for a run that varies or none. Empty when the name has no "Border" or no list.
 */
function borderRivalRuns(products: readonly ProductRecord[] | null, card: RunCard): (number | null)[] {
  const name = (card.parallel ?? "").trim();
  if (!/\bborder\b/i.test(name)) return [];
  const own = wordsWithoutBorder(name);
  if (own.length === 0) return [];
  const runs: (number | null)[] = [];
  for (const product of listsFor(products, card)) {
    for (const row of rowsForCard(product.parallels, card.cardNumber)) {
      if (rowIsParallel(row, card.parallel)) continue;
      const words = new Set(wordsWithoutBorder(row.name));
      if (!own.every((word) => words.has(word))) continue;
      runs.push(row.runVaries || !row.serialRun ? null : row.serialRun);
    }
  }
  return runs;
}

/** Base subsets and tiers a product list carries beside its parallels: never a parallel a title is rejected for. */
const BASE_LEVELS = new Set(["base", "rated rookie", "rated rookies", "concourse", "premier", "premier level", "club level", "field level", "suite level", "courtside"]);

/**
 * Every other parallel on the card's own product list (its year, set and sport, and its card #'s
 * prefix): the names a sold title must not carry to be this card's sale (MatchCard.otherParallels).
 * Left out: Base, the card's own parallel (give or take "Refractor" or "Border"), and a tier's own
 * name (Select's "Field Level"). Empty with no list for the card.
 */
export function otherListedParallels(products: readonly ProductRecord[] | null, card: RunCard): string[] {
  const own = displayParallelName((card.parallel ?? "").trim() || "Base");
  return listedParallelNames(products, card).filter((name) => parallelMatchKey(name) !== parallelMatchKey(own) && !sameParallelLoosely(name, own));
}

/**
 * Every parallel on the card's own product list (its year, set and sport, and its card #'s prefix),
 * by name: what a sold title can call a version of this card. Base and a tier's own name (Select's
 * "Field Level") are left out. Empty with no list for the card.
 */
export function listedParallelNames(products: readonly ProductRecord[] | null | undefined, card: Omit<RunCard, "parallel">): string[] {
  if (!products?.length) return [];
  const yearLabel = (card.yearLabel ?? "").trim() || (card.year > 0 ? String(card.year) : "");
  const phrase = productPhrase(card.setBrand);
  if (!yearLabel || !phrase) return [];
  const sport = (card.sport ?? "").trim().toLowerCase();
  const names = new Map<string, string>();
  for (const product of products) {
    if (!sameSeason(product.yearLabel, yearLabel) || productPhrase(product.product) !== phrase) continue;
    if (sport && product.sport.trim().toLowerCase() !== sport) continue;
    const options = parallelsIn([product], product.sport, product.yearLabel, product.product, card.cardNumber);
    const keys = options.map((option) => parallelMatchKey(option.name));
    options.forEach((option, index) => {
      const key = keys[index];
      if (!key || BASE_LEVELS.has(key)) return;
      // A tier (three or more names start with it) is where the card sits in the set, not a parallel.
      if (keys.filter((other) => other.startsWith(`${key} `)).length >= 3 && option.serialRun == null) return;
      if (!names.has(key)) names.set(key, option.name);
    });
  }
  return [...names.values()];
}
