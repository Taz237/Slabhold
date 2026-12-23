import index from "@/lib/cards/data/checklists/index.json";
import { checklistPhrase, sameChecklistProduct, toppsMade, type ChecklistIndexEntry, type ChecklistProduct } from "./checklists";
import { productPhrase, sameSeason } from "./product-data";

/**
 * Loads checklist files on demand, the way product-data.ts loads the parallel lists: a dynamic
 * import per product, so nothing here is in a page's first load and a scan only fetches the one
 * or two files for the year and set it read. Each file is kept after its first load.
 */

export const CHECKLIST_INDEX = index as readonly ChecklistIndexEntry[];

const loaded = new Map<string, Promise<ChecklistProduct | null>>();

function loadFile(file: string): Promise<ChecklistProduct | null> {
  let pending = loaded.get(file);
  if (!pending) {
    pending = import(`./data/checklists/${file}.json`)
      .then((mod) => ((mod as { default?: unknown }).default ?? mod) as ChecklistProduct)
      .catch(() => {
        // A file that failed to load is tried again next scan.
        loaded.delete(file);
        return null;
      });
    loaded.set(file, pending);
  }
  return pending;
}

/** These files, by name. One that fails to load is left out. */
export async function loadChecklistFiles(files: readonly string[]): Promise<ChecklistProduct[]> {
  return (await Promise.all(files.map(loadFile))).filter((product): product is ChecklistProduct => Boolean(product));
}

/** Most files one scan loads: a set name a few sports share in one year. */
const MAX_FILES = 6;
/** A plain Topps back names no product: every Topps product in the card's sport for two years. */
const MAX_FAMILY_FILES = 16;
/** No year read at all (a vintage card): every year of the set in its sport, up to this many. */
const MAX_ANY_YEAR_FILES = 80;
/**
 * Backs have printed a © year since about 1980 ("© 1981 TOPPS CHEWING GUM"), so a card with no year
 * anywhere is from before then. Later years are searched only for a letter-code card # (BP-27, US175),
 * a modern card whose © didn't read: smaller loads, and no modern tribute card (2026 Topps' Mantle #311)
 * competes with an original's plain number.
 */
const LAST_YEARLESS_YEAR = 1980;

/**
 * The files for a year (or years) and a set, from the index. No file is read here. No years: every
 * year of that set, but only in a known sport (Topps is a set in four of them).
 */
export function checklistFilesFor(
  card: { years: readonly string[]; setBrand: string; sport?: string; allYears?: boolean; family?: "topps" | "bowman" },
  entries: readonly ChecklistIndexEntry[] = CHECKLIST_INDEX,
): string[] {
  // A Bowman prospect code with no logo read: every Bowman product for these years, in the card's sport.
  // No year at all: every year, and every sport when the card didn't name one. The list is not cut
  // off. A missing year would hide a second one, and the scan would name a year it had not checked.
  if (card.family === "bowman" && card.allYears && card.years.length === 0) {
    return entries
      .filter((entry) => !card.sport || entry.sport.toLowerCase() === card.sport.toLowerCase())
      .filter((entry) => /^bowmans?\b/.test(productPhrase(entry.product)))
      .map((entry) => entry.file);
  }
  if (card.family === "bowman") {
    if (card.years.length === 0 || !card.sport) return [];
    return entries
      .filter((entry) => entry.sport.toLowerCase() === card.sport!.toLowerCase())
      .filter((entry) => /^bowmans?\b/.test(productPhrase(entry.product)))
      .filter((entry) => card.years.some((yearLabel) => sameSeason(entry.yearLabel, yearLabel)))
      .map((entry) => entry.file)
      .slice(0, MAX_FAMILY_FILES);
  }
  // A plain Topps back: every product Topps makes for these years, in the card's sport only.
  if (card.family === "topps") {
    if (card.years.length === 0) return [];
    // No sport read at all: the flagship Topps set of every sport for these years, to find the one
    // with the name the card printed at its card #. Flagship only, so the load stays small.
    if (!card.sport) {
      return entries
        .filter((entry) => checklistPhrase(entry.product) === checklistPhrase("Topps"))
        .filter((entry) => card.years.some((yearLabel) => sameSeason(entry.yearLabel, yearLabel)))
        .map((entry) => entry.file)
        .slice(0, MAX_FAMILY_FILES);
    }
    return entries
      .filter((entry) => entry.sport.toLowerCase() === card.sport!.toLowerCase())
      .filter((entry) => toppsMade(entry))
      .filter((entry) => card.years.some((yearLabel) => sameSeason(entry.yearLabel, yearLabel)))
      .map((entry) => entry.file)
      .slice(0, MAX_FAMILY_FILES);
  }
  if (card.years.length === 0) {
    // A letter code with the set read and the sport not: every sport's file for that set. More files
    // than the cap, and the list would be missing a year, so nothing is loaded and the year stays open.
    if (!card.sport && !card.allYears) return [];
    const phrase = checklistPhrase(card.setBrand);
    const files = entries
      .filter((entry) => Boolean(phrase) && checklistPhrase(entry.product) === phrase && (!card.sport || entry.sport.toLowerCase() === card.sport.toLowerCase()))
      .filter((entry) => card.allYears || Number(/^\d{4}/.exec(entry.yearLabel)?.[0] ?? Number.NaN) <= LAST_YEARLESS_YEAR)
      .map((entry) => entry.file);
    if (!card.sport && files.length > MAX_ANY_YEAR_FILES) return [];
    return files.slice(0, MAX_ANY_YEAR_FILES);
  }
  return entries
    .filter((entry) => card.years.some((yearLabel) => sameChecklistProduct(entry, { yearLabel, setBrand: card.setBrand })))
    .filter((entry) => !card.sport || entry.sport.toLowerCase() === card.sport.toLowerCase())
    .map((entry) => entry.file)
    .slice(0, MAX_FILES);
}

export type ChecklistLoadKey = { years: readonly string[]; setBrand: string; sport?: string; allYears?: boolean; family?: "topps" | "bowman" };

/** Reads the cache table for a year and set the store has no file for (GET /api/scan/checklists). */
export type ChecklistCacheReader = (card: { years: readonly string[]; setBrand: string; sport: string }) => Promise<readonly ChecklistProduct[]>;

/** The longest a scan waits on the cache. Past this the scan goes on with what the store has. */
export const CACHE_WAIT_MS = 1500;

const cached = new Map<string, Promise<ChecklistProduct[]>>();

/**
 * The cache's checklists for this year and set: only products that are this year and set, and
 * never past CACHE_WAIT_MS. A reader that fails, hangs or is missing its table is an empty list.
 * Each key is asked once per session.
 */
function loadCached(card: ChecklistLoadKey, reader: ChecklistCacheReader, waitMs: number): Promise<ChecklistProduct[]> {
  if (card.family || card.years.length === 0 || !card.setBrand.trim()) return Promise.resolve([]);
  const key = [card.years.join("/"), checklistPhrase(card.setBrand), (card.sport ?? "").toLowerCase()].join("|");
  let pending = cached.get(key);
  if (!pending) {
    const asked: Promise<ChecklistProduct[]> = Promise.resolve()
      .then(() => reader({ years: card.years, setBrand: card.setBrand, sport: card.sport ?? "" }))
      .then((products) =>
        products.filter(
          (product) =>
            card.years.some((yearLabel) => sameChecklistProduct(product, { yearLabel, setBrand: card.setBrand })) &&
            (!card.sport || product.sport.toLowerCase() === card.sport.toLowerCase()),
        ),
      )
      .catch(() => []);
    // Kept only once it answered with something: an empty or late answer is asked again next scan.
    void asked.then((products) => {
      if (products.length === 0) cached.delete(key);
    });
    pending = asked;
    cached.set(key, pending);
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const asked = pending;
  const late = new Promise<ChecklistProduct[]>((resolve) => {
    timer = setTimeout(() => {
      // A read that hangs is dropped, so the next scan asks again instead of waiting on it.
      if (cached.get(key) === asked) cached.delete(key);
      resolve([]);
    }, waitMs);
  });
  return Promise.race([pending, late]).finally(() => clearTimeout(timer));
}

/**
 * The checklists for the year and set a scan read: the store's own files, and, when the store has
 * none for them, the cache (public.checklist_cache, read through `options.cache`). Empty when
 * neither has one. The cache is never asked for a set the store already has.
 */
export async function loadChecklistsFor(card: ChecklistLoadKey, options: { cache?: ChecklistCacheReader; cacheWaitMs?: number } = {}): Promise<ChecklistProduct[]> {
  const files = checklistFilesFor(card);
  const products = (await Promise.all(files.map(loadFile))).filter((product): product is ChecklistProduct => Boolean(product));
  if (products.length > 0 || !options.cache) return products;
  return loadCached(card, options.cache, options.cacheWaitMs ?? CACHE_WAIT_MS);
}
