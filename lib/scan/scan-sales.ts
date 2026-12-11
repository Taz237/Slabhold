import {
  gradesMatchCard,
  listingLooksProfessionallyGraded,
  resolveListingGrade,
  titleHasCardNumber,
  titleHasPlayer,
  titleLooksExcluded,
  titleSerialRuns,
} from "@/lib/comps/match";
import { parallelMatchKey, parallelsForSet, sameParallelLoosely } from "@/lib/cards/parallels";
import type { TrawlSoldResult } from "@/lib/comps/types";
import type { IndexedDirectoryPlayer } from "@/lib/players/types";
import { withoutSuffix } from "./player-lookup";
import { toMatchCard, type QuickCompIdentity } from "@/lib/quick-comp/identity";
import { parallelLabel, type ScanMatch } from "./match";
import { SAPPHIRE_WORD, inSapphireFamily, isSapphireSet, withoutSapphire } from "./sapphire";
import { COLOR_NAME_PHRASES, readRawCardText, withoutPlayerNameText } from "./raw-text";
import { setMakerOf, type CardMaker } from "./maker";
import { insertNameOf } from "@/lib/cards/insert-name";

/**
 * A scanned card's sold sales from eBay results, filtered the way eBay's own
 * picture search would: same player always, the same card # and print run when
 * we know them, the same raw or grade. Titles that skip the year or the set
 * still count (eBay titles often do); a title that names a different year
 * doesn't. Then the sales are grouped by the parallel the title names, so a
 * Pink/Red /299 never prices from Base sales.
 */

export type DropReason = "junk" | "player" | "number" | "run" | "year" | "grade" | "removed" | "set";

export type ScanSale = {
  itemId: string;
  title: string;
  price: number;
  soldAt: string | null;
  /** The parallel the title names ("Pink/Red", "Base"). */
  parallel: string;
};

export type ScanSalesResult = {
  kept: ScanSale[];
  dropped: Record<DropReason, number>;
};

/**
 * Listings that aren't one copy of this card, on top of the card-page junk list: a pick-your or
 * choose listing, a break or a random case hit, a digital card, "2x".
 */
const SCAN_JUNK =
  /\b(?:lots?|bundle|you\s+pick|pick\s+your|choose|complete\s+set|team\s+set|reprint|rp|custom|proxy|digital)\b|(?<!\bfast\s)\bbreak\b|\b(?:random|spot)\b.*\bcase\s+hit\b|\bcase\s+hit\b.*\b(?:random|spot)\b|\bx\s?[2-9]\b|\b[2-9]\s?x\b/i;

/** "X-Fractor", "X Fractor", "Xfractor": a parallel, never the "x" in "2x". */
const X_FRACTOR = /\bx[\s-]*fractor\b/gi;

/** The title with any X-Fractor written as one word, for the junk checks. */
function junkText(title: string): string {
  return title.replace(X_FRACTOR, "xfractor");
}

/** A raw card never prices from these: a grader's name, "graded", "gem mint". */
const SCAN_GRADED = /\b(?:psa|bgs|sgc|cgc|csg|hga|tag|beckett|graded|slab(?:bed)?)\b|\bgem\s*mi?nt\b/i;

/**
 * Finishes a title can name that the color reader may miss. Any of them keeps a sale out of Base:
 * "Silver", "Refractor", "Mojo", "Cracked Ice", and an old card's "Tiffany", "Glossy" or "Desert Shield".
 */
const FINISH_WORDS =
  /\b(silver|refractor|x[\s-]*fractor|holo|mojo|shimmer|wave|disco|hyper|pulsar|scope|velocity|sparkle|cracked\s+ice|blue\s+ice|ice|camo|tie[\s-]?dye|laser|lazer|neon|choice|zebra|tiger(?:\s+stripes?)?|snakeskin|nebula|no\s+huddle|kaboom|vinyl|fast\s+break|tiffany|glossy|desert\s+shield|prizm\s+(?:red|blue|green|gold|orange|purple|pink|black|white))\b/i;

/** A checklist parallel's name as a pattern: hyphens and spaces alike ("X-Fractor", "X Fractor", "Xfractor"). */
function namePattern(name: string): RegExp {
  const body = name
    .trim()
    .split(/[\s-]+/)
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("[\\s-]*");
  return new RegExp(`\\b${body}\\b`, "i");
}

/** The set's own parallels (Choice, Snakeskin, X-Fractor...), longest first, Base left out. */
function checklistNames(setBrand: string, checklist?: readonly string[]): string[] {
  return [...(checklist ?? parallelsForSet(setBrand))]
    .filter((name) => parallelMatchKey(name) !== "base" && !BASE_LEVELS.has(parallelMatchKey(name)))
    .sort((a, b) => b.length - a.length);
}

/**
 * Base subsets and levels, never parallels: Optic's Rated Rookie, Select's Concourse, Premier
 * (Level), Courtside and Field Level.
 */
const BASE_LEVELS = new Set(["rated rookie", "rated rookies", "concourse", "premier", "premier level", "courtside", "field level"]);

/** A color phrase inside a longer one is the same parallel: "Gold Vinyl" and "Gold" are Gold Vinyl. */
function withoutRepeats(phrases: readonly string[]): string[] {
  const words = (phrase: string) => phrase.toUpperCase().split(/[\s/-]+/).filter(Boolean);
  return phrases.filter(
    (phrase, index) =>
      !phrases.some((other, at) => at !== index && words(other).length > words(phrase).length && words(phrase).every((word) => words(other).includes(word))),
  );
}

/**
 * Words beside a color that make it another parallel: Green Rainbow, Green Rainbow Foil and Lime
 * Green are each their own card, never Green. Unlike "Border" or "Refractor", none is optional.
 */
const VERSION_WORDS = new Set(["rainbow", "foil", "foilboard", "lime"]);

/** The color with the version words the title writes right beside it: "Green" reads "Green Rainbow" off "Green Rainbow /99". */
function withVersionWords(title: string, label: string): string {
  const tokens = title.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const own = new Set(label.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean));
  const at = tokens.findIndex((token) => own.has(token));
  if (at < 0) return label;
  const named = (token: string | undefined) => Boolean(token) && !own.has(token!) && VERSION_WORDS.has(token!);
  const partOfName = (token: string | undefined) => Boolean(token) && (own.has(token!) || VERSION_WORDS.has(token!));
  let start = at;
  while (partOfName(tokens[start - 1])) start -= 1;
  let end = at;
  while (partOfName(tokens[end + 1])) end += 1;
  const upper = (word: string) => word.replace(/^\w/, (letter) => letter.toUpperCase());
  const before = tokens.slice(start, at).filter(named).map(upper);
  const after = tokens.slice(at + 1, end + 1).filter(named).map(upper);
  return [...before, label, ...after].join(" ");
}

const YEAR_IN_TITLE = /\b(19[5-9]\d|20[0-3]\d)(?:\s*[-/]\s*(\d{2}))?\b(?!\s*\/\s*\d)/g;

function titleYears(title: string): number[] {
  return [...title.matchAll(YEAR_IN_TITLE)].map((match) => Number(match[1]));
}

function startYear(label: string): number | null {
  const match = /^(\d{4})/.exec(label.trim());
  return match ? Number(match[1]) : null;
}

/**
 * A numbered card's sales whose titles name no color: never "Base" (a numbered card isn't), just
 * its run. The parallel stays open.
 */
export function unnamedRunLabel(run: number): string {
  return `/${run}, parallel not named`;
}

export function isUnnamedRunLabel(label: string | null | undefined): boolean {
  return Boolean(label && /^\/\d+, parallel not named$/.test(label));
}

/**
 * Sales of a card that is never a plain version (a patch card) whose titles name no parallel and
 * no print run: we can't tell which version sold, so they are never this card's price and never
 * "Base" or the insert's name.
 */
export const UNNAMED_VERSION_LABEL = "Version not named";

/** A group that names no parallel (only a run, or nothing): shown, never a version to pick or to price a card by. */
export function isUnnamedLabel(label: string | null | undefined): boolean {
  return label === UNNAMED_VERSION_LABEL || isUnnamedRunLabel(label);
}

/**
 * The parallel a sold title names, from its color and finish words and insert, then the set's own
 * checklist (Choice, Snakeskin, X-Fractor). "Base" only when the title names no parallel or finish.
 */
export function titleParallel(
  rawTitle: string,
  directory: readonly IndexedDirectoryPlayer[],
  setBrand = "",
  /** The set's checklist names, when known. Defaults to our own list for the set. */
  checklist?: readonly string[],
): string {
  const title = rawTitle.replace(COLOR_NAME_PHRASES, " ");
  const read = readRawCardText([title], directory);
  // The player's own name names no version: "Jalen Green" is not the list's Green.
  const unnamed = withoutPlayerNameText(title, [...read.players.map((hit) => hit.name), read.printedName].filter(Boolean));
  const colors = withoutRepeats([...read.parallelWords]).sort((a, b) => unnamed.toUpperCase().indexOf(a) - unnamed.toUpperCase().indexOf(b));
  const color = parallelLabel(colors);
  const label = color ? withVersionWords(unnamed, color) : color;
  if (read.insert) return label ? `${read.insert} ${label}` : read.insert;
  if (label) {
    // In the checklist's spelling when it lists it ("X Fractor" reads "X-Fractor").
    const same = checklistNames(setBrand, checklist).find((name) => parallelMatchKey(name) === parallelMatchKey(label));
    return same ?? (/^x[\s-]*fractor$/i.test(label) ? "X-Fractor" : label);
  }
  // A parallel on the set's checklist, in the checklist's spelling.
  const listed = checklistNames(setBrand, checklist).find((name) => namePattern(name).test(unnamed));
  if (listed) return listed;
  // A finish the color reader doesn't know still isn't Base.
  const finish = FINISH_WORDS.exec(unnamed)?.[1];
  if (!finish) return "Base";
  if (/^x[\s-]*fractor$/i.test(finish)) return "X-Fractor";
  return finish.toLowerCase().replace(/\s+/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

/** Sold listings from a cache (title, price, day) in the shape the scan's filter reads. */
export function asTrawlResults(items: readonly { title: string; price: number; soldAt?: string | null }[]): TrawlSoldResult[] {
  return items.map((item, index) => ({
    title: item.title,
    sale_price: item.price,
    shipping_price: null,
    currency: "USD",
    condition: "",
    condition_raw: null,
    date_sold: item.soldAt ?? "",
    buying_format: "",
    item_id: `cached-${index}-${item.title}`,
    item_link: "",
    image_url: null,
    details: null,
  }));
}

/** Outliers out of one parallel's sales. Unclean: just 2 sales, more than 10x apart. */
export function guardOutliers(sales: readonly ScanSale[]): { sales: ScanSale[]; unclean: boolean } {
  if (sales.length === 2) {
    const [low, high] = [...sales].map((sale) => sale.price).sort((a, b) => a - b);
    return { sales: [...sales], unclean: low > 0 && high / low > 10 };
  }
  if (sales.length < 3) return { sales: [...sales], unclean: false };
  const sorted = sales.map((sale) => sale.price).sort((a, b) => a - b);
  const middle = sorted.length % 2 ? sorted[(sorted.length - 1) / 2] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2;
  if (!(middle > 0)) return { sales: [...sales], unclean: false };
  return { sales: sales.filter((sale) => sale.price <= middle * 4 && sale.price >= middle / 4), unclean: false };
}

function salePrice(result: TrawlSoldResult): number {
  const details = result.details;
  if (details?.best_offer_accepted && typeof details.sale_price === "number") return details.sale_price;
  return result.sale_price;
}

const titleWords = (text: string) => ` ${text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `;

/**
 * A sale of a card in an insert (the 2026-27 Topps Rookie Code #RC-3) names the insert ("Rookie
 * Code"), or at least its set ("Topps") beside the code. Cheap cards of his from other products
 * print an RC-3 too, and name neither.
 */
function titleNamesInsert(title: string, insert: string, setBrand: string, cardNumber: string): boolean {
  const text = titleWords(title);
  if (text.includes(titleWords(insert))) return true;
  // The set alone only counts beside this card's own code.
  if (!cardNumber || !titleHasCardNumber(title, cardNumber)) return false;
  const set = titleWords(setBrand).trim();
  return Boolean(set) && text.includes(` ${set} `);
}

/** The title names a set, and that set's maker isn't the card's. A title naming no set says nothing. */
function otherMakerTitle(title: string, cardMaker: CardMaker, yearLabel: string, directory: readonly IndexedDirectoryPlayer[]): boolean {
  const named = readRawCardText([title], directory).setNames[0] ?? "";
  const maker = named ? setMakerOf(named, yearLabel) : null;
  return Boolean(maker) && maker !== cardMaker;
}

/** A sold title says the card is signed: auto, autograph, signed, a "Signatures" insert, RPA. */
const SIGNED_SALE = /\b(?:autos?|autograph(?:s|ed)?|signed|signatures?|rpa)\b/i;
/** "Facsimile auto", "facsimile signature": a signature printed on the card. Never a signed sale. */
const PRINTED_SIGNATURE_SALE = /\bfacsimile\s+(?:signatures?|autograph(?:s|ed)?|autos?)\b/gi;
/** A card # that is a code of its own (RA-JW, NAA-DP): no base card shares it. */
const OWN_CODE = /^(?=[a-z0-9]*[a-z])[a-z0-9]+-[a-z0-9]+$/i;

/** The title says the card was signed by hand. A printed (facsimile) signature doesn't count. */
export function titleSaysSigned(title: string): boolean {
  return SIGNED_SALE.test(title.replace(PRINTED_SIGNATURE_SALE, " "));
}

export function scanSalesFor(
  match: Pick<ScanMatch, "playerName" | "cardNumber" | "serialRun" | "yearLabel"> &
    Pick<Partial<ScanMatch>, "runUnsure"> & {
      /** The card is never a plain version (it holds a patch or a relic): a title naming no version isn't "Base". */
      neverPlain?: boolean;
    },
  identity: Pick<QuickCompIdentity, "grade"> &
    Partial<QuickCompIdentity> & {
      /**
       * The parallels on the card's own product list (lib/comps/known-run.ts listedParallelNames).
       * A title naming one is that parallel's sale, never Base: "Sandglitter" and "Rainbow Foilboard"
       * are 2026-27 Topps' own. Missing or empty: the set family's general list.
       */
      listedParallels?: readonly string[];
    },
  results: readonly TrawlSoldResult[],
  directory: readonly IndexedDirectoryPlayer[],
): ScanSalesResult {
  const dropped: Record<DropReason, number> = { junk: 0, player: 0, number: 0, run: 0, year: 0, grade: 0, removed: 0, set: 0 };
  // Sapphire Edition is its own product with the same card #s: its sales never price the regular
  // card, and the regular card's never price it.
  const setBrand = identity.setBrand ?? "";
  const sapphireFamily = inSapphireFamily(setBrand);
  const sapphireCard = isSapphireSet(setBrand);
  const card = toMatchCard({
    playerName: match.playerName,
    year: startYear(match.yearLabel) ?? 0,
    yearLabel: match.yearLabel,
    setBrand: identity.setBrand ?? "",
    cardNumber: match.cardNumber,
    parallel: identity.parallel ?? "Base",
    grade: identity.grade,
  });
  const cardMaker = setMakerOf(setBrand, match.yearLabel);
  const insert = insertNameOf(identity);
  // A title that names the card's insert, or a card # that is a code of its own (RA-JW, on no base
  // card), is already only this card's sale.
  const signedCard = identity.isAuto === true && !OWN_CODE.test(match.cardNumber.trim());
  const namesInsert = (title: string) => Boolean(insert) && titleWords(title).includes(titleWords(insert));
  const raw = card.conditionType === "raw";
  const year = startYear(match.yearLabel);
  const kept: ScanSale[] = [];
  const seen = new Set<string>();
  for (const result of results) {
    const title = typeof result?.title === "string" ? result.title : "";
    if (!title || result.details?.listing_state === "removed") {
      dropped.removed += 1;
      continue;
    }
    if (titleLooksExcluded(junkText(title)) || SCAN_JUNK.test(junkText(title))) {
      dropped.junk += 1;
      continue;
    }
    // Sellers often leave off Jr. or III: the title still names him.
    if (!titleHasPlayer(title, match.playerName) && !titleHasPlayer(title, withoutSuffix(match.playerName))) {
      dropped.player += 1;
      continue;
    }
    if (match.cardNumber && !titleHasCardNumber(title, match.cardNumber)) {
      dropped.number += 1;
      continue;
    }
    // An insert's sales name it (or its set and code): another product's RC-3 is another card.
    if (insert && !titleNamesInsert(title, insert, setBrand, match.cardNumber)) {
      dropped.set += 1;
      continue;
    }
    // A signed card that shares its # with the base card: only titles that say it is signed are
    // its sales. The base card's (and a printed signature's) are another card's price.
    if (signedCard && !namesInsert(title) && !titleSaysSigned(title)) {
      dropped.set += 1;
      continue;
    }
    // A numbered card keeps only titles naming its run (the corrected one, when OCR misread it).
    if (match.serialRun && !titleSerialRuns(title).includes(match.serialRun)) {
      dropped.run += 1;
      continue;
    }
    if (sapphireFamily && SAPPHIRE_WORD.test(title) !== sapphireCard) {
      dropped.set += 1;
      continue;
    }
    // A title for a set by another maker (a Leaf card for a Topps card) is another card, whatever its #.
    if (cardMaker && otherMakerTitle(title, cardMaker, match.yearLabel, directory)) {
      dropped.set += 1;
      continue;
    }
    const years = titleYears(title);
    if (year && years.length > 0 && !years.includes(year)) {
      dropped.year += 1;
      continue;
    }
    if (raw) {
      if (listingLooksProfessionallyGraded(result) || SCAN_GRADED.test(title)) {
        dropped.grade += 1;
        continue;
      }
    } else {
      const { grader, grade } = resolveListingGrade(result);
      if (!grader || !grade || !gradesMatchCard(card, grader, grade, title)) {
        dropped.grade += 1;
        continue;
      }
    }
    const key = `${result.item_id}|${result.date_sold}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const price = salePrice(result);
    if (!(price > 0)) {
      dropped.junk += 1;
      continue;
    }
    // "Sapphire" in the title is the product, not the parallel: "Sapphire Black /10" is Black.
    const named = titleParallel(sapphireCard ? withoutSapphire(title) : title, directory, setBrand, identity.listedParallels?.length ? identity.listedParallels : undefined);
    // A title that names no color is filed by the print run it names: the card's own when it was
    // read, else the title's (one run only). A "/10" sale is never mixed in with unnumbered ones.
    const runs = match.serialRun ? [] : [...new Set(titleSerialRuns(title))];
    const parallel =
      named !== "Base"
        ? named
        : match.serialRun
          ? unnamedRunLabel(match.serialRun)
          : runs.length === 1
            ? unnamedRunLabel(runs[0])
            : match.neverPlain
              ? UNNAMED_VERSION_LABEL
              : named;
    kept.push({ itemId: result.item_id, title, price, soldAt: result.date_sold ?? null, parallel });
  }
  return { kept, dropped };
}

export type ParallelGroup = { label: string; sales: ScanSale[] };

/** Sales by the parallel their titles name, biggest group first. */
export function groupByParallel(sales: readonly ScanSale[]): ParallelGroup[] {
  const groups = new Map<string, ParallelGroup>();
  for (const sale of sales) {
    const key = sale.parallel.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).sort().join(" ");
    const group = groups.get(key) ?? { label: sale.parallel, sales: [] };
    group.sales.push(sale);
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => b.sales.length - a.sales.length);
}

const groupKey = (value: string) => value.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).sort().join(" ");

/**
 * The group for a picked parallel, matched by its words in any order ("Pink/Red" is "Red Pink").
 * With no exact group, the one group that is the same name give or take "Border" or "Refractor".
 */
export function groupFor(groups: readonly ParallelGroup[], parallel: string): ParallelGroup | null {
  const exact = groups.find((group) => groupKey(group.label) === groupKey(parallel));
  if (exact) return exact;
  const loose = groups.filter((group) => sameParallelLoosely(group.label, parallel));
  return loose.length === 1 ? loose[0] : null;
}

/** Most of the sales (and at least 2) are in this group. */
export function isMajorityGroup(group: ParallelGroup | undefined, total: number): group is ParallelGroup {
  return Boolean(group) && group!.sales.length >= 2 && group!.sales.length * 2 > total;
}

const nameWords = (value: string) => value.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

/** The same name with words added: "Green Rainbow" for "Green", "Green Rainbow Foil" for "Green Rainbow". */
export function isFullerName(full: string, short: string): boolean {
  const [long, few] = [nameWords(full), nameWords(short)];
  return few.length > 0 && long.length > few.length && few.every((word) => long.includes(word));
}

/**
 * The group a card's price comes from. The picked parallel's own group first. When the card's
 * print run alone picked the parallel off the checklist (the only one at that run), every kept
 * sale already shares that run, so the clear majority is this card whatever its titles call it
 * ("Pink/Red" for Fuchsia Border /299). Never a majority that names a shorter or longer version
 * of the pick: "Green" sales are not the Green Rainbow.
 */
export function groupForPick(groups: readonly ParallelGroup[], parallel: string, runPicked: boolean): ParallelGroup | null {
  const own = groupFor(groups, parallel);
  if (own || !runPicked) return own;
  const total = groups.reduce((sum, group) => sum + group.sales.length, 0);
  if (!isMajorityGroup(groups[0], total)) return null;
  const label = groups[0].label;
  return isFullerName(label, parallel) || isFullerName(parallel, label) ? null : groups[0];
}
