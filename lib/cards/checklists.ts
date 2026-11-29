import { productPhrase, sameSeason } from "@/lib/cards/product-data";

/**
 * The checklist store: who is on each card number of a product. One JSON file per product and
 * year in lib/cards/data/checklists/, written by scripts/import-checklist.ts, and index.json,
 * the log of where each one came from. Pure helpers only: the files load in checklist-load.ts.
 *
 * The scanner uses it as a lookup, never a guess: once the year, set and card # are read off the
 * card, the player is whoever the checklist puts on that number (lib/scan/player-lookup.ts).
 */

/** One card: its number as printed ("103", "BCP-52"), the player, and the team's place in `teams`. */
export type ChecklistRow = readonly [number: string, player: string, team: number];

export type ChecklistSection = {
  /** "Base", "Rookie Autographs": the part of the product these numbers belong to. */
  name: string;
  cards: ChecklistRow[];
  /**
   * Every version of this section's cards, with its print run (null: unnumbered), as the source
   * lists them: ["Base", 399], ["Green", 10]. Only for "Which version?": it never names a parallel.
   */
  versions?: [name: string, serialRun: number | null][];
  /** The card #s the versions are for, when the section's print runs change card to card. None: every card. */
  versionCards?: string[];
};

export type ChecklistProduct = {
  sport: string;
  yearLabel: string;
  product: string;
  /** Where the checklist came from: a URL, or the maker's file name. */
  source: string;
  /** The day it was read, YYYY-MM-DD. */
  read: string;
  /** Team and school names, so each card stores a small number. -1 on a card: no team. */
  teams: string[];
  sections: ChecklistSection[];
};

/** A row of index.json: the log of every checklist in the store. */
export type ChecklistIndexEntry = {
  /** The file name without ".json". */
  file: string;
  sport: string;
  yearLabel: string;
  product: string;
  source: string;
  read: string;
  cards: number;
};

export type ChecklistHit = {
  player: string;
  team: string;
  section: string;
  sport: string;
  yearLabel: string;
  product: string;
};

/** "BCP-52", "bcp 52" and "#BCP52" are one number. */
export function checklistNumberKey(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** "2023-football-panini-prizm": the file a product and year are stored in. */
export function checklistFileName(product: { sport: string; yearLabel: string; product: string }): string {
  const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return [slug(product.yearLabel), slug(product.sport), slug(product.product)].join("-");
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

/** The same product: the same release year and the same set name ("Prizm" is "Panini Prizm"). */
export function sameChecklistProduct(
  entry: { yearLabel: string; product: string },
  card: { yearLabel: string; setBrand: string },
): boolean {
  const phrase = checklistPhrase(card.setBrand);
  return Boolean(phrase) && sameSeason(entry.yearLabel, card.yearLabel) && checklistPhrase(entry.product) === phrase;
}

/** First year of Hoops under Topps: from 2025-26 its backs sign "© THE TOPPS COMPANY" too. */
const TOPPS_HOOPS_FROM = 2025;

/**
 * A product Topps makes: Topps, Bowman, and Hoops from 2025-26. A plain Topps back could be any of
 * them, so all of them are checked; only a product named Topps is ever picked (lib/scan/match.ts).
 */
export function toppsMade(entry: { product: string; yearLabel: string }): boolean {
  const phrase = productPhrase(entry.product);
  if (/^(?:topps|bowmans?)\b/.test(phrase)) return true;
  return phrase === productPhrase("Hoops") && Number(/^\d{4}/.exec(entry.yearLabel)?.[0] ?? 0) >= TOPPS_HOOPS_FROM;
}

/** Words a base section's name can carry after "Base": the base set under its own name, never a variation or an autograph. */
const BASE_SECTION = /^base(?:\s+(?:set|rookies?|paper|chrome|sapphire|prospects|young|guns))*$/i;

/** "Base", "Base Rookies", "Base Paper", "Base Young Guns": the base set. "Base Image Variation" and "Fireworks" are not. */
export function isBaseSection(name: string): boolean {
  return BASE_SECTION.test(name.trim());
}

const plainKey = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Words on the end of a section's name that the card itself doesn't print: "Fireworks Autographs" prints FIREWORKS. */
const SECTION_TAIL = /\s+(?:autographs?|autos?|signatures?|prizms?|refractors?|variations?|inserts?)$/;

/**
 * The card's own text names this section: "FIREWORKS" on a card that could be the Fireworks
 * insert. The name without its last word counts too ("Fireworks Autographs"), unless what is left
 * is only words every card of the product prints (the set's own name, "Rookie", "Base").
 */
export function sectionNamedOnCard(section: string, product: string, cardText: string): boolean {
  const text = ` ${plainKey(cardText)} `;
  const full = plainKey(section);
  if (!full) return false;
  if (text.includes(` ${full} `)) return true;
  const short = full.replace(SECTION_TAIL, "");
  if (!short || short === full) return false;
  const common = new Set([...plainKey(product).split(" "), "base", "rookie", "rookies", "prospects", "chrome"]);
  if (short.split(" ").every((word) => common.has(word))) return false;
  return text.includes(` ${short} `);
}

/**
 * The base card at a number inserts and autographs share (Panini reuses plain numbers: 2025-26
 * Prizm #24 is thirteen cards). The hits in the base sections, when nothing the card printed
 * names one of the other sections. Empty: the card may be an insert, so it names nobody.
 */
export function baseSetHits(hits: readonly ChecklistHit[], cardText: string): ChecklistHit[] {
  const base = hits.filter((hit) => isBaseSection(hit.section));
  if (base.length === 0) return [];
  const others = hits.filter((hit) => !isBaseSection(hit.section));
  return others.some((hit) => sectionNamedOnCard(hit.section, hit.product, cardText)) ? [] : base;
}

/**
 * Everyone the loaded checklists put on this card number, for this year and set (any sport when
 * the scan has none). A card with two players on it is skipped: it names nobody on its own.
 */
export function playersAt(
  products: readonly ChecklistProduct[],
  card: { yearLabel: string; setBrand: string; cardNumber: string; sport?: string },
): ChecklistHit[] {
  const number = checklistNumberKey(card.cardNumber);
  if (!number) return [];
  const hits: ChecklistHit[] = [];
  for (const product of products) {
    if (!sameChecklistProduct(product, card)) continue;
    if (card.sport && product.sport.toLowerCase() !== card.sport.toLowerCase()) continue;
    for (const section of product.sections) {
      for (const [cardNumber, player, team] of section.cards) {
        if (checklistNumberKey(cardNumber) !== number || !player.trim()) continue;
        hits.push({
          player,
          team: product.teams[team] ?? "",
          section: section.name,
          sport: product.sport,
          yearLabel: product.yearLabel,
          product: product.product,
        });
      }
    }
  }
  return hits;
}

const CACHE_MAX_SECTIONS = 400;
const CACHE_MAX_CARDS = 12000;
const cacheText = (value: unknown, limit: number) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, limit) : "");

/**
 * A checklist from the cache table (public.checklist_cache), field by field: nothing is trusted as
 * it came. Text only: the set, year, sport, source, the day it was read and the card rows. Null
 * for anything that isn't a whole checklist.
 */
export function checklistProductFromCache(value: unknown): ChecklistProduct | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const sport = cacheText(raw.sport, 24);
  const yearLabel = cacheText(raw.yearLabel, 12);
  const product = cacheText(raw.product, 80);
  if (!sport || !product || !/^\d{4}(?:-\d{2})?$/.test(yearLabel)) return null;
  const teams = Array.isArray(raw.teams) ? raw.teams.slice(0, 2000).map((team) => cacheText(team, 80)) : [];
  if (!Array.isArray(raw.sections)) return null;
  const sections: ChecklistSection[] = [];
  let count = 0;
  for (const item of raw.sections.slice(0, CACHE_MAX_SECTIONS)) {
    if (!item || typeof item !== "object") continue;
    const section = item as Record<string, unknown>;
    const name = cacheText(section.name, 120);
    if (!name || !Array.isArray(section.cards)) continue;
    const cards: ChecklistRow[] = [];
    for (const row of section.cards) {
      if (count >= CACHE_MAX_CARDS) break;
      if (!Array.isArray(row)) continue;
      const number = cacheText(row[0], 20);
      const player = cacheText(row[1], 80);
      const team = typeof row[2] === "number" && Number.isInteger(row[2]) && row[2] >= 0 && row[2] < teams.length ? row[2] : -1;
      if (!checklistNumberKey(number) || !player) continue;
      cards.push([number, player, team]);
      count += 1;
    }
    if (cards.length > 0) sections.push({ name, cards });
  }
  if (sections.length === 0) return null;
  return { sport, yearLabel, product, source: cacheText(raw.source, 300), read: /^\d{4}-\d{2}-\d{2}$/.test(cacheText(raw.read, 10)) ? cacheText(raw.read, 10) : "", teams, sections };
}
