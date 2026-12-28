import { SETS } from "@/lib/card-options";
import { parallelMatchKey, sameParallelLoosely } from "@/lib/cards/parallels";
import { setMatchPhrase } from "@/lib/comps/card-text";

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
  /**
   * First and last card number of each subset, when the subsets are different cards with the
   * versions listed again for each (Mosaic's NBA Debut is 251 to 270). See parallelsIn.
   */
  cardRanges?: Readonly<Record<string, readonly [number, number]>>;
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

/** Product names that differ from the Add card spelling of the same set. */
const PHRASE_ALIASES: Record<string, string> = {
  optic: "donruss optic",
  "nba hoops": "hoops",
};

export function productPhrase(name: string): string {
  const phrase = setMatchPhrase(name);
  return PHRASE_ALIASES[phrase] ?? phrase;
}

/** The SETS spelling when there is one ("Panini Hoops" saves as "Hoops"). */
export function storedSetName(product: string): string {
  const phrase = productPhrase(product);
  return SETS.find((name) => productPhrase(name) === phrase) ?? product;
}

/**
 * Checklist names read the way collectors say them. "Set - Concourse - Blue" is "Concourse Blue".
 * "Legends Prizms Gold" is Gold: Panini's 2024-25 basketball files said it twice, and a card saved
 * under that name is still the Gold.
 */
export function displayParallelName(name: string): string {
  return name
    .replace(/^\s*Legends\s+(?:Prizms?\s+)?(?=\S)/i, "")
    // Panini's own typo in its Mosaic files. A card may be saved with it.
    .replace(/\bMosiac\b/gi, "Mosaic")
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
export function rowsForCard(rows: readonly ProductParallelRow[], cardNumber: string | undefined): readonly ProductParallelRow[] {
  if (!cardNumber?.trim() || !rows.some((row) => row.cardPrefixes)) return rows;
  const prefix = cardPrefix(cardNumber);
  return rows.filter((row) => !row.cardPrefixes || row.cardPrefixes.some((item) => item.toUpperCase() === prefix));
}

/**
 * The rows of the subsets that hold this card number. A number in two (2023 Mosaic football numbers
 * NFL Debut 1 to 20 on its own) keeps both. No number, or one no subset holds: every row.
 * A subset's bare name ("NBA Debut") is its Base card, so it is left out: Base is always offered.
 * On a number two subsets share it stays, to tell them apart by what the card prints.
 */
function rowsInRange(product: ProductRecord, rows: readonly ProductParallelRow[], cardNumber: string | undefined): readonly ProductParallelRow[] {
  const ranges = product.cardRanges;
  const text = (cardNumber ?? "").trim().replace(/^#/, "");
  if (!ranges || !/^\d+$/.test(text)) return rows;
  const number = Number(text);
  const held = rows.filter((row) => {
    const range = ranges[row.subset];
    return range != null && number >= range[0] && number <= range[1];
  });
  if (held.length === 0) return rows;
  return new Set(held.map((row) => row.subset)).size > 1 ? held : held.filter((row) => row.name !== row.subset);
}

/**
 * Base first, then the checklist order. One row per name across subsets.
 * With a card number, only the rows for that number's prefix, and for the subset that holds it.
 * `everySubset` keeps the other subsets' rows too: what a sold title can say is any card of the
 * set, so "NBA Debut Mosaic Red" has to be known to be kept off a Rookies card's sales.
 */
export function parallelsIn(
  data: readonly ProductRecord[],
  sport: string,
  yearLabel: string,
  setBrand: string,
  cardNumber?: string,
  { everySubset = false }: { everySubset?: boolean } = {},
): ProductParallel[] {
  const product = productForSet(data, sport, yearLabel, setBrand);
  if (!product) return [];
  const rows = rowsForCard(product.parallels, cardNumber);
  const seen = new Set<string>();
  const list: ProductParallel[] = [];
  for (const row of everySubset ? rows : rowsInRange(product, rows, cardNumber)) {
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
 * No sport needed: every product with this year and set name must agree. Read against sold titles,
 * so every subset counts: "/299" alone never says which of Mosaic's Red Seismics was sold.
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
    const atRun = parallelsIn([product], product.sport, product.yearLabel, product.product, card.cardNumber, { everySubset: true }).filter((item) => item.serialRun === run);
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
