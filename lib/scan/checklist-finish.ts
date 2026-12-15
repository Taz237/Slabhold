import { checklistNumberKey, isBaseSection, sectionNamedOnCard, type ChecklistProduct, type ChecklistSection } from "@/lib/cards/checklists";
import { nameKey, namesAgree, namesNearlyAgree, teamsAgree } from "./player-lookup";

export { seasonStamp, statLineName } from "./read-guards";

/**
 * Fix 14: the checklist finishes a card the scan already half knows. Once the player is read
 * (or a shaky read is a close match for one player on the checklist), and the year and set are,
 * the player's own rows on that checklist are the cards it can be. The rows that fit everything
 * the card showed (its print run, its team, signed or not, an insert it names, a code it prints)
 * are kept: exactly one is the card, several are offered to pick from, none changes nothing.
 * Pure: match.ts decides what to do with the answer, and never picks between two.
 */

/** One of a player's cards on a loaded checklist. */
export type PlayerRow = {
  product: ChecklistProduct;
  section: ChecklistSection;
  number: string;
  player: string;
  team: string;
};

/** Signed or holding a piece of memorabilia: what a section's name says it is. */
const AUTO_SECTION = /\b(?:autograph(?:ed|s)?|autos?|signatures?|signed|ink)\b/i;
const RELIC_SECTION = /\b(?:relics?|remnants?|memorabilia|patch(?:es)?|swatch(?:es)?|materials?|jerseys?|sweaters?|fabrics?)\b/i;

export function isHitSection(name: string): boolean {
  return AUTO_SECTION.test(name) || RELIC_SECTION.test(name);
}

/** Every card the checklists list for this player (any spelling namesAgree allows). */
export function playerRows(products: readonly ChecklistProduct[], name: string): PlayerRow[] {
  if (!name.trim()) return [];
  const rows: PlayerRow[] = [];
  for (const product of products) {
    for (const section of product.sections) {
      for (const [number, player, team] of section.cards) {
        if (player.trim() && namesAgree(player, name)) rows.push({ product, section, number, player, team: product.teams[team] ?? "" });
      }
    }
  }
  return rows;
}

/** One card per product and number: a number two sections share ("Rookie Kings" and its parallel list) is one card. */
export function distinctCards(rows: readonly PlayerRow[]): PlayerRow[] {
  const seen = new Map<string, PlayerRow>();
  for (const row of rows) {
    const key = `${row.product.yearLabel}|${row.product.product}|${checklistNumberKey(row.number)}`;
    const had = seen.get(key);
    // The base section speaks for a number it shares with a parallel list or a variation.
    if (!had || (isBaseSection(row.section.name) && !isBaseSection(had.section.name))) seen.set(key, row);
  }
  return [...seen.values()];
}

/** What the card itself showed, for a row to agree with. */
export type ReadFacts = {
  /** The print run read off the card. */
  run: number | null;
  isAuto: boolean;
  isRelic: boolean;
  /** The back was scanned: a signed or relic card says so there, so a back that doesn't is neither. */
  backRead: boolean;
  /** The team line the card printed. */
  teamName?: string;
  /** Everything the card printed, both sides: an insert's name on it narrows the rows to that insert. */
  cardText: string;
};

/** A row the card could be: nothing the card showed says otherwise. */
export function rowFits(row: PlayerRow, facts: ReadFacts): boolean {
  if (facts.teamName && row.team && !teamsAgree(facts.teamName, row.team)) return false;
  const hit = isHitSection(row.section.name);
  if (facts.isAuto && !AUTO_SECTION.test(row.section.name)) return false;
  if (facts.isRelic && !facts.isAuto && !RELIC_SECTION.test(row.section.name)) return false;
  // A scanned back with no autograph notice and no memorabilia notice is neither.
  if (facts.backRead && !facts.isAuto && !facts.isRelic && hit) return false;
  if (facts.run != null) {
    const versions = row.section.versions ?? [];
    const coversCard = !row.section.versionCards?.length || row.section.versionCards.some((number) => checklistNumberKey(number) === checklistNumberKey(row.number));
    if (versions.length > 0 && coversCard && !versions.some(([, run]) => run === facts.run)) return false;
  }
  return true;
}

/**
 * The rows that fit the card. When the card prints the name of one or more of those rows'
 * inserts ("ROOKIE KINGS"), only those.
 */
export function fittingRows(rows: readonly PlayerRow[], facts: ReadFacts): PlayerRow[] {
  const fits = distinctCards(rows.filter((row) => rowFits(row, facts)));
  const named = fits.filter((row) => !isBaseSection(row.section.name) && sectionNamedOnCard(row.section.name, row.product.product, facts.cardText));
  return named.length > 0 ? named : fits;
}

const codeKey = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Words dropped off the end of a section's name for its code: "Rookie Gridiron Kings Autographs" prints RGK. */
const CODE_TAIL = /(?:\s+(?:autograph(?:ed|s)?|autos?|signatures?|signed|relics?|memorabilia|materials?|jerseys?|patch(?:es)?|swatch(?:es)?|prizms?))+$/i;

/** "Rookie Gridiron Kings Autographs" → "rgk". */
function sectionInitials(name: string): string {
  return name
    .replace(CODE_TAIL, "")
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((word) => word[0].toLowerCase())
    .join("");
}

/** "JUJ" for Justin Jefferson: starts with his first initial and carries his last name's. */
function initialsFit(letters: string, player: string): boolean {
  const words = player
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[.'’`]/g, "")
    .split(/[^a-z]+/)
    .filter((word) => word && !["jr", "sr", "ii", "iii", "iv"].includes(word));
  if (words.length < 2 || letters.length < 2 || letters.length > 4) return false;
  const first = words[0][0];
  const last = words[words.length - 1][0];
  return letters[0] === first && letters.slice(1).includes(last);
}

/**
 * The bits of the card's text a printed code can be: each line, each word, and each pair of
 * neighbouring words ("WR LP", "81BR - 19"), all with case, spaces and dashes taken out.
 */
function codePieces(lines: readonly string[]): { key: string; raw: string }[] {
  const pieces: { key: string; raw: string }[] = [];
  for (const line of lines) {
    const words = line.split(/\s+/).filter(Boolean);
    const add = (raw: string) => {
      const key = codeKey(raw);
      if (key.length >= 3 && key.length <= 12) pieces.push({ key, raw });
    };
    if (words.length <= 4) add(line);
    for (let index = 0; index < words.length; index += 1) {
      add(words[index]);
      if (index + 1 < words.length) add(`${words[index]} ${words[index + 1]}`);
      if (index + 2 < words.length && /^[-–—]$/.test(words[index + 1])) add(`${words[index]}${words[index + 2]}`);
    }
  }
  return pieces;
}

/**
 * The player's rows whose code the card printed: the row's own code ("81BR-19", "WR-LP"), case,
 * spaces and dashes aside, or the code a signed section prints that the checklist files under a
 * plain number: its initials and the player's ("RGK-JUJ" for Rookie Gridiron Kings Autographs #13).
 * Only codes with a letter in them: a bare number is a jersey or a stat as often as a card #.
 */
export function rowsByPrintedCode(lines: readonly string[], rows: readonly PlayerRow[]): { row: PlayerRow; exact: boolean }[] {
  const pieces = codePieces(lines);
  if (pieces.length === 0) return [];
  const found: { row: PlayerRow; exact: boolean }[] = [];
  for (const row of distinctCards(rows)) {
    const own = codeKey(row.number);
    if (/[a-z]/.test(own) && own.length >= 3 && pieces.some((piece) => piece.key === own)) found.push({ row, exact: true });
  }
  if (found.length > 0) return found;
  // Every section, not one per number: Panini files several inserts under the same plain #13.
  for (const row of rows) {
    const own = codeKey(row.number);
    // A plain number on the list, a letter code on the card: only a signed or relic section prints one.
    if (!/^\d+$/.test(own) || !isHitSection(row.section.name)) continue;
    const initials = sectionInitials(row.section.name);
    if (initials.length < 2) continue;
    const aliased = pieces.some((piece) => {
      const code = /^([A-Za-z]{2,5})\s*[-–—]\s*([A-Za-z]{2,4})$/.exec(piece.raw.trim());
      return Boolean(code) && code![1].toLowerCase() === initials && initialsFit(code![2].toLowerCase(), row.player);
    });
    if (aliased) found.push({ row, exact: false });
  }
  return found;
}

function editDistance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_unused, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i];
    for (let j = 1; j <= b.length; j += 1) row[j] = Math.min(previous[j] + 1, row[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    previous = row;
  }
  return previous[b.length];
}

/**
 * A misread name ("JUXON SMITH-NJIGHA") as the one player on these checklists it is a close read
 * of (Jaxon Smith-Njigba). Only a single clear winner: two players as close, or a second one
 * within a letter of the best, is nobody.
 */
export function nearChecklistPlayer(printed: string, products: readonly ChecklistProduct[]): string | null {
  const key = nameKey(printed);
  if (key.length < 6) return null;
  const names = new Map<string, string>();
  for (const product of products) {
    for (const section of product.sections) {
      for (const [, player] of section.cards) {
        if (player.trim() && !names.has(nameKey(player))) names.set(nameKey(player), player);
      }
    }
  }
  const near = [...names.entries()]
    .filter(([, player]) => namesNearlyAgree(printed, player))
    .map(([playerKey, player]) => ({ player, distance: editDistance(key, playerKey) }))
    .sort((a, b) => a.distance - b.distance);
  if (near.length === 0) return null;
  if (near.length > 1 && near[1].distance - near[0].distance < 2) return null;
  return near[0].player;
}
