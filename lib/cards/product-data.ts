import { SETS } from "@/lib/card-options";
import { parallelMatchKey, sameParallelLoosely } from "@/lib/cards/parallels";
import { setMatchPhrase } from "@/lib/comps/match";

/**
 * Checklist parallels by product, from the official CSVs.
 * The JSON loads with a dynamic import so it stays out of the main bundle.
 * Panini only for now. Topps lands in topps-parallels.json later.
 */
export type ProductParallelRow = {
  subset: string;
  name: string;
  serialRun: number | null;
  /** Numbered, but the run changes card to card. */
  runVaries?: boolean;
  /** Card-number prefixes this row belongs to ("BP" for BP-27, "" for a plain 27). None: every card. */
  cardPrefixes?: readonly string[];
};

export type ProductRecord = {
  sport: string;
  yearLabel: string;
  product: string;
  manufacturer: string;
  source?: string;
  official?: boolean;
  /** Where the print runs came from, when not from `source` (scripts/merge-print-runs.ts). */
  runsFrom?: string;
  parallels: ProductParallelRow[];
};

export type ProductParallel = {
  name: string;
  serialRun: number | null;
  runVaries?: true;
};

let loading: Promise<readonly ProductRecord[]> | null = null;
let loaded: readonly ProductRecord[] | null = null;

/** Both checklist files, loaded once. */
export function loadProductData(): Promise<readonly ProductRecord[]> {
  if (loaded) return Promise.resolve(loaded);
  if (!loading) {
    loading = Promise.all([
      import("@/lib/cards/data/panini-parallels.json"),
      import("@/lib/cards/data/topps-parallels.json"),
    ])
      .then(([panini, topps]) => {
        loaded = [
          ...(jsonRows(panini) as ProductRecord[]),
          ...(jsonRows(topps) as ProductRecord[]),
        ];
        return loaded;
      })
      .catch((error) => {
        loading = null;
        throw error;
      });
  }
  return loading;
}

/** Already loaded, or null. Lets a screen skip the loading state on a revisit. */
export function peekProductData(): readonly ProductRecord[] | null {
  return loaded;
}

function jsonRows(mod: unknown): unknown[] {
  const value = (mod as { default?: unknown }).default ?? mod;
  return Array.isArray(value) ? value : [];
}

function startYear(label: string): number | null {
  const match = label.trim().match(/^(\d{4})/);
  return match ? Number(match[1]) : null;
}

/** "2024" and "2024-25" are the same release year. "2023-24" is not. */
export function sameSeason(left: string, right: string): boolean {
  const a = startYear(left);
  const b = startYear(right);
  return a != null && a === b;
}

/** Product names that differ from the Add card spelling of the same set. Keys are tidied phrases. */
const PHRASE_ALIASES: Record<string, string> = {
  optic: "donruss optic",
  "nba hoops": "hoops",
  "topps nba hoops": "hoops",
  "topps hoops": "hoops",
  "bowman best": "bowmans best",
  "stadium club": "topps stadium club",
  "allen and ginter": "topps allen and ginter",
  "allen ginter": "topps allen and ginter",
  "topps allen ginter": "topps allen and ginter",
  "cosmic chrome": "topps cosmic chrome",
  "prizm draft picks collegiate": "prizm draft picks",
  opc: "o pee chee",
};

/** A year in front of a product's name ("2024 Panini Prizm", "2024-25 Hoops"): never part of the name. */
const LEADING_YEAR = /^(?:19|20)\d{2}(?: \d{2}(?:\d{2})?)? (?=[a-z])/;
/** The sport after a product's name ("Topps Chrome Football", "Prizm Basketball Cards"): never part of the name. */
const TRAILING_SPORT = /(?: (?:football|basketball|baseball|hockey))?(?: (?:trading )?cards?)?$/;

/**
 * One spelling for a product however it is written: case, accents, "&", apostrophes, hyphens, a
 * year in front and the sport behind all drop out, so "Bowman's Best", "BOWMANS BEST" and
 * "2024 Bowman's Best Baseball" are one product. A college Bowman reads the same with "University"
 * or "U", in either order. Names that are different products stay different (Donruss Elite is
 * never Donruss).
 */
function tidyPhrase(name: string): string {
  let phrase = setMatchPhrase(name)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/&/g, " and ")
    .replace(/['’`]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(LEADING_YEAR, "");
  const withoutSport = phrase.replace(TRAILING_SPORT, "").trim();
  // "Topps x Bob Ross: The Joy of Basketball" keeps its own words; a bare sport is not a name.
  if (withoutSport && !/\b(?:of|the)$/.test(withoutSport)) phrase = withoutSport;
  if (/^bowmans? /.test(phrase)) {
    phrase = phrase
      .replace(/\buniversity\b/g, "u")
      .replace(/^bowman chrome u\b/, "bowman u chrome")
      .replace(/^bowmans? best u\b/, "bowman u best");
  }
  return phrase.replace(/\bsapphire edition\b/g, "sapphire");
}

export function productPhrase(name: string): string {
  const phrase = tidyPhrase(name);
  return PHRASE_ALIASES[phrase] ?? phrase;
}

/**
 * "Topps Series 2", "Topps Series One", "Topps Flagship" and "Upper Deck Series 1" are one checklist
 * each in the store: "Topps", "Upper Deck". "Topps Update Series" is "Topps Update".
 */
const FLAGSHIP_SERIES = /^(topps|upper deck) (?:series (?:[12]|one|two)|flagship)$/;
const UPDATE_SERIES = /^(topps(?: chrome)? update) series$/;

/**
 * A product's name as the checklist store files it: productPhrase, with a flagship's series and an
 * Update's "Series" taken off. Two names with one phrase are one checklist.
 */
export function checklistPhrase(name: string): string {
  return productPhrase(name).replace(FLAGSHIP_SERIES, "$1").replace(UPDATE_SERIES, "$1");
}

/** The SETS spelling when there is one ("Panini Hoops" saves as "Hoops"). */
export function storedSetName(product: string): string {
  const phrase = productPhrase(product);
  return SETS.find((name) => productPhrase(name) === phrase) ?? product;
}

/** Checklist names read the way collectors say them. "Set - Concourse - Blue" is "Concourse Blue". */
export function displayParallelName(name: string): string {
  return name
    .replace(/^Set\s+-\s+/i, "")
    .replace(/\s+-\s+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function sameSport(left: string, right: string): boolean {
  return left.trim().toLowerCase() === right.trim().toLowerCase();
}

export function productsFor(
  data: readonly ProductRecord[],
  sport: string,
  yearLabel: string,
): ProductRecord[] {
  if (!startYear(yearLabel)) return [];
  return data.filter(
    (product) => sameSport(product.sport, sport) && sameSeason(product.yearLabel, yearLabel),
  );
}

export function productForSet(
  data: readonly ProductRecord[],
  sport: string,
  yearLabel: string,
  setBrand: string,
): ProductRecord | null {
  const phrase = productPhrase(setBrand);
  if (!phrase) return null;
  return (
    productsFor(data, sport, yearLabel).find(
      (product) => productPhrase(product.product) === phrase,
    ) ?? null
  );
}

/** Set names for this sport and year, in the Add card spelling. */
export function setNamesIn(
  data: readonly ProductRecord[],
  sport: string,
  yearLabel: string,
): string[] {
  const names: string[] = [];
  for (const product of productsFor(data, sport, yearLabel)) {
    const name = storedSetName(product.product);
    if (!names.includes(name)) names.push(name);
  }
  return names;
}

/** "BP-27" → "BP". "" when the number has no letters before a dash. */
function cardPrefix(cardNumber: string): string {
  return /^\s*([A-Za-z]+)-/.exec(cardNumber)?.[1].toUpperCase() ?? "";
}

/**
 * The rows that can be this card. A product with paper and chrome cards in one box keeps a list
 * per card-number prefix: BP-27 reads the BP rows, 27 reads the "" rows. A row that names no
 * prefix (Base) is for every card. A prefix no row names gets only those: open beats wrong.
 */
function rowsForCard(rows: readonly ProductParallelRow[], cardNumber: string | undefined): readonly ProductParallelRow[] {
  if (!cardNumber?.trim() || !rows.some((row) => row.cardPrefixes)) return rows;
  const prefix = cardPrefix(cardNumber);
  return rows.filter((row) => !row.cardPrefixes || row.cardPrefixes.some((item) => item.toUpperCase() === prefix));
}

/**
 * Base first, then the checklist order. One row per name across subsets.
 * With a card number, only the rows for that number's prefix.
 */
export function parallelsIn(
  data: readonly ProductRecord[],
  sport: string,
  yearLabel: string,
  setBrand: string,
  cardNumber?: string,
): ProductParallel[] {
  const product = productForSet(data, sport, yearLabel, setBrand);
  if (!product) return [];
  const seen = new Set<string>();
  const list: ProductParallel[] = [];
  for (const row of rowsForCard(product.parallels, cardNumber)) {
    const name = displayParallelName(row.name);
    const key = parallelMatchKey(name);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const item: ProductParallel = { name, serialRun: row.serialRun ?? null };
    if (row.runVaries) item.runVaries = true;
    list.push(item);
  }
  const baseIndex = list.findIndex((item) => parallelMatchKey(item.name) === "base");
  if (baseIndex > 0) list.unshift(...list.splice(baseIndex, 1));
  // Select has tiers and no plain Base row. Base still leads the list.
  if (baseIndex < 0) list.unshift({ name: "Base", serialRun: null });
  return list;
}

/** The checklist row for this parallel, or null when the checklist does not list it. */
export function parallelIn(
  data: readonly ProductRecord[],
  sport: string,
  yearLabel: string,
  setBrand: string,
  parallel: string,
): ProductParallel | null {
  const key = parallelMatchKey(displayParallelName(parallel));
  if (!key) return null;
  return (
    parallelsIn(data, sport, yearLabel, setBrand).find(
      (item) => parallelMatchKey(item.name) === key,
    ) ?? null
  );
}

/** The print run from the checklist. Null when unnumbered, unknown, or varies. */
export function serialRunIn(
  data: readonly ProductRecord[],
  sport: string,
  yearLabel: string,
  setBrand: string,
  parallel: string,
): number | null {
  const row = parallelIn(data, sport, yearLabel, setBrand, parallel);
  const run = row?.serialRun;
  return typeof run === "number" && Number.isFinite(run) && run >= 1 ? run : null;
}

/**
 * This parallel is the only one the checklist lists at this print run for this card, so the run
 * alone says which card a sale is. False when two share the run, or when no checklist covers it.
 * No sport needed: every product with this year and set name must agree.
 */
export function onlyParallelAtRun(
  data: readonly ProductRecord[],
  card: { yearLabel: string; setBrand: string; cardNumber: string; parallel: string },
  run: number | null | undefined,
): boolean {
  if (!run || !card.parallel.trim()) return false;
  const phrase = productPhrase(card.setBrand);
  const products = data.filter((product) => sameSeason(product.yearLabel, card.yearLabel) && productPhrase(product.product) === phrase);
  if (!phrase || products.length === 0) return false;
  return products.every((product) => {
    const atRun = parallelsIn([product], product.sport, product.yearLabel, product.product, card.cardNumber).filter((item) => item.serialRun === run);
    return atRun.length === 1 && sameParallelLoosely(atRun[0].name, card.parallel);
  });
}

export async function productSetNames(sport: string, yearLabel: string): Promise<string[]> {
  return setNamesIn(await loadProductData(), sport, yearLabel);
}

export async function productParallels(
  sport: string,
  yearLabel: string,
  setName: string,
): Promise<ProductParallel[]> {
  return parallelsIn(await loadProductData(), sport, yearLabel, setName);
}

export async function knownSerialRun(
  sport: string,
  yearLabel: string,
  setName: string,
  parallel: string,
): Promise<number | null> {
  return serialRunIn(await loadProductData(), sport, yearLabel, setName, parallel);
}
