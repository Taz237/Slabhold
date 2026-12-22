import { SETS } from "@/lib/card-options";
import { checklistPhrase } from "@/lib/cards/checklist-phrase";
import { normInterest } from "@/lib/social/follow-rank";
import { mergedSetNames } from "./match";
import { boundedDistance, prizmDraftPicksLine, productLineOf, type RawCardRead } from "./raw-text";
import { sapphireOf } from "./sapphire";

/**
 * A short set name never hides the longer or different product the card itself names. Read across
 * both sides, in this order:
 *   1. the product line ("FROM 2026 TOPPS MOTIF BASKETBALL", "2025 PANINI - SELECT BASEBALL"),
 *      whole or wrapped onto the next lines;
 *   2. a longer product printed whole that our set list doesn't have ("DONRUSS ELITE");
 *   3. logo words on lines of their own (TOPPS and CHROME, PRIZM and SELECT).
 * What the text proves is named. What only rules the short name out leaves the set open.
 */

/** Products in the checklist store that aren't in SETS and whose name holds a set that is. A test keeps this in step with the store. */
export const LONGER_PRODUCTS = [
  "Clearly Donruss",
  "Donruss Elite",
  "Panini Contenders Optic",
  "Panini Prizm Black",
  "Panini Prizm Deca",
  "Panini National Treasures Collegiate",
  "Panini Totally Certified",
  "Score Halloween",
  "Fleer Ultra",
  "Skybox Metal Universe",
  "O-Pee-Chee Platinum",
  "Topps Allen & Ginter X",
  "Topps Archives",
  "Topps Big League",
  "Topps Chrome Black",
  "Topps Gypsy Queen",
  "Topps Museum Collection",
  "Topps Opening Day",
  "Topps Sterling",
  "Topps Tribute",
  "Upper Deck Allure",
  "Upper Deck Artifacts",
  "Upper Deck Black Diamond",
  "Upper Deck Clear Cut",
  "Upper Deck Credentials",
  "Upper Deck Flair",
  "Upper Deck Ice",
  "Upper Deck MVP",
  "Upper Deck Parkhurst",
  "Upper Deck Premier",
  "Upper Deck SP",
  "Upper Deck SP Game Used",
  "Upper Deck SPx",
  "Upper Deck Splendor",
  "Upper Deck Stature",
  "Upper Deck Synergy",
  "Upper Deck Tableau",
  "Upper Deck Trilogy",
  "Upper Deck Ultimate Collection",
] as const;

/** A name's words with the ones that say nothing about the product dropped. Bowman's is Bowman. */
function wordsOf(text: string): string[] {
  return normInterest(text.replace(/['’`]/g, ""))
    .split(" ")
    .filter((word) => word && word !== "panini" && word !== "the" && word !== "and")
    .map((word) => (word === "bowmans" ? "bowman" : word));
}

type Product = { name: string; words: string[]; listed: boolean };

/** Every product a short name can hide. A flagship's series, a Sapphire Edition and Topps Holiday have their own rules. */
const PRODUCTS: Product[] = [
  ...SETS.filter((name) => !/\bseries\b|\bsapphire\b|bob ross/i.test(name)).map((name) => ({ name: name as string, words: wordsOf(name), listed: true })),
  ...LONGER_PRODUCTS.map((name) => ({ name: name as string, words: wordsOf(name), listed: false })),
];

const has = (words: readonly string[], part: readonly string[]) => part.every((word) => words.includes(word));
const longerThan = (words: readonly string[], part: readonly string[]) => words.length > part.length && has(words, part);

/** Words that are also a color or a scrap: alone on a line they never point at a product. */
const NOT_A_LOGO = new Set(["black", "platinum", "x", "u"]);
/** Logo words that are also an insert or a line of the player's details: they rule the short name out and name nothing. */
const NAMED_ONLY_IN_FULL = new Set(["Bowman Draft", "Bowman Sterling", "Bowman's Best"]);
const SPORT_WORD = /^(?:football|basketball|baseball|hockey|soccer)$/;
/** The legal lines that list a maker's marks: "TOPPS, CHROME AND BOWMAN ARE REGISTERED TRADEMARKS". */
export const TRADEMARK_LINE = /\btrademarks?\b|\bregistered\b/i;
/** Products whose cards also print PRIZM, because Prizm is one of their parallels. */
const PRINTS_PRIZM_TOO = ["select", "mosaic", "optic"];
const PRIZM_SETS = new Set(["Panini Prizm", "Panini Prizm WNBA", "Prizm Draft Picks"]);
/** Bowman's own Chrome prospect codes: flagship Bowman prints them too, so CHROME beside one can't say which. */
const CHROME_PROSPECT_CODE = /^(?:BCP|BCPA|CPA)-/i;
/** An insert's code on a line of its own ("T90C-1", "91C2-5"). Flagship Topps has chrome inserts too, so CHROME beside one can't say which. */
const INSERT_CODE_LINE = /^(?=.*[A-Z])[A-Z0-9]{1,6}\s?-\s?[A-Z0-9]{1,4}$/;

type Verdict =
  | { kind: "set"; name: string; line: boolean }
  | { kind: "other"; name: string; year: string; sport: string }
  /** `keep`: the short name is still possible, so a checklist may name it. */
  | { kind: "open"; keep?: boolean }
  | null;

/** Every word of a product we know. */
const PRODUCT_WORDS = new Set(PRODUCTS.flatMap((item) => item.words));

/**
 * The end of a longer product word we know, its start not read: "ACULATE" or "ICULATE" is part of
 * IMMACULATE. One letter missing is a slip, not a cut (productNamed).
 */
function cutWord(word: string): boolean {
  if (word.length < 6 || PRODUCT_WORDS.has(word)) return false;
  return [...PRODUCT_WORDS].some((known) => known.length >= word.length + 2 && boundedDistance(word, known.slice(-word.length), 1) <= 1);
}

/**
 * The product a product line names, in our own spelling when we have it. One letter off a name we
 * know is that name. Null when a word of the name is cut off: that is no product at all.
 */
function productNamed(product: string): { name: string; listed: boolean } | null {
  const phrase = checklistPhrase(product.replace(/\bnil\b/gi, " "));
  const words = wordsOf(product);
  const same = SETS.filter((name) => checklistPhrase(name) === phrase);
  const exact = same.find((name) => wordsOf(name).join(" ") === words.join(" ")) ?? same[0];
  if (exact) return { name: exact, listed: true };
  const store = LONGER_PRODUCTS.find((name) => checklistPhrase(name) === phrase);
  if (store) return { name: store, listed: false };
  const slip = PRODUCTS.filter((item) => {
    const other = checklistPhrase(item.name);
    return Math.max(...item.words.map((word) => word.length)) >= 6 && phrase.length >= 9 && boundedDistance(phrase, other, 1) <= 1;
  });
  if (slip.length === 1) return { name: slip[0].name, listed: slip[0].listed };
  return words.some(cutWord) ? null : { name: product, listed: false };
}

/** A product our set list doesn't have, printed whole on a short line: "TOPPS TRIBUTE", "O-PEE-CHEE PLATINUM". */
function printedWhole(lines: readonly string[], top: string, topPrinted: boolean): Product | null {
  let found: Product | null = null;
  for (const line of lines) {
    const words = wordsOf(line);
    if (words.length > 5) continue;
    const at = (item: Product) => {
      for (let start = 0; start + item.words.length <= words.length; start += 1) {
        // "DONRUSS ELITE SERIES" is an insert in Donruss.
        if (item.words.every((word, i) => words[start + i] === word) && words[start + item.words.length] !== "series") return true;
      }
      return false;
    };
    const longest = PRODUCTS.filter(at).sort((a, b) => b.words.length - a.words.length || Number(a.listed) - Number(b.listed))[0];
    if (longest && !longest.listed && (!found || longest.words.length > found.words.length)) found = longest;
  }
  if (!found || (topPrinted && !longerThan(found.words, wordsOf(top)))) return null;
  return found;
}

/** The logo words printed on lines of their own, and whether the short name is in doubt from a word that nearly is one. */
function logoWords(sides: readonly RawCardRead[], vocabulary: ReadonlySet<string>, names: ReadonlySet<string>): { words: Set<string>; doubt: string[]; legal: Set<string> } {
  const words = new Set<string>();
  const legal = new Set<string>();
  const doubt: string[] = [];
  for (const { lines } of sides) {
    lines.forEach((line, index) => {
      // A logo is capitals, or a capital first: "select" is a word of a wrapped bio.
      if (/^[^A-Za-z]*[a-z]/.test(line)) return;
      let own = wordsOf(line);
      if (own.length > 1 && SPORT_WORD.test(own[own.length - 1])) own = own.slice(0, -1);
      if (own.includes("update")) own = own.filter((word) => word !== "series");
      if (own.length === 0 || own.length > 4 || own.every((word) => names.has(word))) return;
      const beside = [lines[index - 1] ?? "", lines[index + 1] ?? ""];
      // "OPTIC PREVIEW" is a parallel on a Donruss card.
      if (own.includes("optic") && /^\W*preview\b/i.test(beside[1])) return;
      if (own.every((word) => vocabulary.has(word))) {
        const into = beside.some((other) => TRADEMARK_LINE.test(other)) ? legal : words;
        own.forEach((word) => into.add(word));
      } else if (own.length === 1 && own[0].length >= 6) {
        doubt.push(own[0]);
      }
    });
  }
  return { words, doubt, legal };
}

function verdictFor(sides: readonly RawCardRead[], top: string, topPrinted: boolean, cardNumber: string): Verdict {
  const line = sides
    .map((side) => productLineOf(side.lines))
    .filter((read) => read !== null)
    .sort((a, b) => Number(Boolean(b.product)) - Number(Boolean(a.product)) || Number(a.cut ?? false) - Number(b.cut ?? false))[0];
  if (line?.product) {
    const named = productNamed(line.product);
    if (!named) return { kind: "open" };
    // Bowman U and a Sapphire Edition are read from more than this line (match.ts).
    if (/^bowman u\b/i.test(top) || (top && sapphireOf(named.name) === top)) return null;
    if (checklistPhrase(named.name) === checklistPhrase(top)) return null;
    return named.listed ? { kind: "set", name: named.name, line: true } : { kind: "other", name: named.name, year: line.year, sport: line.sport };
  }
  // "2024 TOPPS FOOTBALL": the line names the flagship, whatever word stands alone elsewhere.
  if (line && !line.cut) return null;

  const printed = sides.flatMap((side) => side.lines).filter((text) => !TRADEMARK_LINE.test(text));
  const whole = printedWhole(printed, top, topPrinted);
  // "PRIZM BLACK" on a line can be the parallel's name: the set is only in doubt.
  if (whole) return whole.name === "Panini Prizm Black" ? { kind: "open" } : { kind: "other", name: whole.name, year: "", sport: "" };
  if (!top) return line?.cut ? { kind: "open" } : null;

  // A front that prints the set with its year ("2024-25 TOPPS") has named it: a lone word is a finish.
  if (sides[0].lines.some((text) => /^\W*\d{4}(?:\s*-\s*\d{2,4})?\s/.test(text) && normInterest(text).replace(/^\d{4}(?: \d{2,4})? /, "") === normInterest(top))) return null;

  const names = new Set(sides.flatMap((side) => [side.printedName, ...side.players.map((hit) => hit.name)]).flatMap(wordsOf));
  const short = wordsOf(top);
  if (PRIZM_SETS.has(top) && prizmDraftPicksLine(printed) !== "named") {
    const logos = logoWords(sides, new Set([...PRINTS_PRIZM_TOO, "prizm", "donruss"]), names);
    const rivals = PRINTS_PRIZM_TOO.filter((word) => logos.words.has(word));
    if (rivals.length === 1) {
      const name = rivals[0] === "optic" ? (logos.words.has("donruss") ? "Donruss Optic" : "Panini Optic") : rivals[0] === "select" ? "Panini Select" : "Panini Mosaic";
      return { kind: "set", name, line: false };
    }
    if (rivals.length > 1 || logos.doubt.some((word) => boundedDistance(word, "select", 1) <= 1)) return { kind: "open" };
  }
  const extraOf = (item: Product) => item.words.filter((word) => !short.includes(word));
  const family = PRODUCTS.filter((item) => longerThan(item.words, short) && !extraOf(item).some((word) => NOT_A_LOGO.has(word)));
  if (family.length > 0) {
    const logos = logoWords(sides, new Set(family.flatMap((item) => item.words)), names);
    const fits = (words: ReadonlySet<string>) => {
      const all = family.filter((item) => extraOf(item).every((word) => words.has(word)));
      const most = Math.max(0, ...all.map((item) => item.words.length));
      return all.filter((item) => item.words.length === most);
    };
    const [pick, ...more] = fits(logos.words);
    if (pick) {
      if (pick.name === "Bowman Chrome" && CHROME_PROSPECT_CODE.test(cardNumber)) return { kind: "open", keep: true };
      if (pick.name === "Topps Chrome" && sides.some((side) => side.lines.some((text) => INSERT_CODE_LINE.test(text.trim())))) return { kind: "open", keep: true };
      return more.length === 0 && pick.listed && !NAMED_ONLY_IN_FULL.has(pick.name) ? { kind: "set", name: pick.name, line: false } : { kind: "open" };
    }
    const nearly = family.filter((item) => item.listed).flatMap(extraOf).filter((word) => word.length >= 6);
    if (fits(logos.legal).length > 0 || logos.doubt.some((word) => nearly.some((other) => boundedDistance(word, other, 1) <= 1))) return { kind: "open" };
  }
  // "FROM 2024 TOPPS" and the rest of the line unread: it may be any Topps product.
  return line?.cut && /^(?:topps|bowman)$/.test(short.join(" ")) ? { kind: "open" } : null;
}

/** Topps prints "2026" on a basketball product: without its checklist, which of the two seasons that is isn't known. */
const TWO_YEAR_SPORT = /^(?:basketball|hockey)$/i;

/** Both sides of a raw card with the set they name settled between them. Unchanged when nothing names a longer or different product. */
export function withPrintedProduct(front: RawCardRead, back: RawCardRead | null): { front: RawCardRead; back: RawCardRead | null } {
  const same = { front, back };
  const sides = [front, back].filter((side): side is RawCardRead => Boolean(side));
  const cardNumber = back?.cardNumber || front.cardNumber;
  const top = mergedSetNames(sides, cardNumber)[0] ?? "";
  if (/bob ross/i.test(top) || sides.some((side) => side.lines.some((line) => /\bholiday\b/i.test(line)))) return same;
  const topPrinted = sides.some((side) => side.printedSets.includes(top));
  const verdict = verdictFor(sides, top, topPrinted, cardNumber);
  if (!verdict) return same;

  const words = verdict.kind === "open" ? [] : wordsOf(verdict.name);
  const read = [...new Set([top, ...sides.flatMap((side) => side.setNames)])].filter(Boolean);
  const ruledOutSets =
    verdict.kind === "open" ? (verdict.keep || !top ? [] : [top]) : read.filter((name) => name !== verdict.name && (name === top || longerThan(words, wordsOf(name))));
  // A seller's or a catalog's bare "Topps" is the same short name.
  if (words[0] === "topps" && words.length > 1 && !ruledOutSets.includes("Topps")) ruledOutSets.push("Topps");
  const seasonOpen = verdict.kind === "other" && /^(?:topps|bowman)\b/i.test(verdict.name) && TWO_YEAR_SPORT.test(verdict.sport) && /^\d{4}$/.test(verdict.year);
  const settle = (side: RawCardRead, first: boolean): RawCardRead => ({
    ...side,
    setNames: first && verdict.kind === "set" ? [verdict.name] : [],
    printedSets: first && verdict.kind === "set" && (verdict.line || topPrinted) ? [verdict.name] : [],
    productText: first && verdict.kind === "other" ? verdict.name : "",
    ...(seasonOpen ? { yearLabel: "", seasonOpen: true as const } : {}),
    ruledOutSets,
  });
  return { front: settle(front, true), back: back ? settle(back, false) : null };
}
