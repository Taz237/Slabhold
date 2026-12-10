/**
 * Sets from before 1993 that came in more than one version, so a raw card of theirs is never
 * settled as Base on its year alone (lib/scan/match.ts). Read from public hobby pages on 2026-12-10:
 *   - Topps Tiffany, 1984 to 1991, for Topps, Topps Traded and Bowman (baseballcardpedia.com/index.php/Tiffany);
 *   - 1991 Topps Desert Shield, and 1992 Topps Gold in baseball, football, basketball and hockey
 *     (baseballcardpedia.com/index.php/Parallel, sportscollectorsdaily.com/1992-topps-gold-set);
 *   - Fleer and Fleer Update Glossy tins, 1987 to 1989 (baseballcardpedia.com/index.php/Glossy_Set);
 *   - 1988 Score Glossy; 1992 Leaf Black Gold;
 *   - Wild Card's stripe cards, 1991 and 1992; Classic's Gold, 1992 (tcdb.com checklists).
 * Wider than the pages where they were unclear (Bowman to 1991, Classic from 1991): a set listed
 * here only costs a tap, a set missed could cost a wrong price.
 */
const EARLY_PARALLEL_SETS: readonly { set: string; from: number; to: number }[] = [
  { set: "topps", from: 1984, to: 1992 },
  { set: "bowman", from: 1989, to: 1991 },
  { set: "fleer", from: 1987, to: 1989 },
  { set: "score", from: 1988, to: 1988 },
  { set: "leaf", from: 1992, to: 1992 },
  { set: "wild card", from: 1991, to: 1992 },
  { set: "classic", from: 1991, to: 1992 },
];

/** The year parallels reached every brand: Finest's Refractor, and Gold cards across the makers. */
const PARALLELS_EVERYWHERE = 1993;

/**
 * This year's set had a second version before parallels were everywhere, or its season runs into
 * 1993 ("1992-93", any brand). True also for anything we can't read a year from: never a guess.
 */
export function hadEarlyParallel(yearLabel: string, setBrand: string): boolean {
  const label = yearLabel.trim();
  const year = Number(/^(\d{4})/.exec(label)?.[1] ?? Number.NaN);
  if (!Number.isInteger(year)) return true;
  if (year >= PARALLELS_EVERYWHERE) return true;
  // A season label is the year it starts and the year it ends: "1992-93" ends in 1993.
  const season = /^\d{4}-(\d{2})$/.exec(label);
  if (season && Number(season[1]) === PARALLELS_EVERYWHERE % 100) return true;
  const set = setBrand
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/^(?:panini|the)\s+/, "")
    .trim();
  if (!set) return true;
  return EARLY_PARALLEL_SETS.some((row) => year >= row.from && year <= row.to && (set === row.set || set.startsWith(`${row.set} `)));
}

/**
 * Words a sold title uses for those early versions, and for any second version of an old card.
 * One of them on any of a card's sold titles keeps its version open.
 */
export const EARLY_VERSION_WORDS =
  /\b(?:tiffany|glossy|desert\s+(?:shield|storm)|gold|foil|stripes?|mini|micro|parallel|variation|variant|proof|test|limited\s+edition|collector'?s?\s+edition)\b/i;
