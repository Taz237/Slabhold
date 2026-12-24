import { BACK_HEADING, CARD_PHRASES, FAVORITE_LABEL, CARD_PHRASE_WORDS, OTHER_TEAM_WORDS, OTHER_TEAMS, weightClassLine } from "./card-phrases";
import { SETS, parseYearLabel } from "@/lib/card-options";
import { checklistPhrase } from "@/lib/cards/checklist-phrase";
import { POPULAR_INSERTS, insertKey } from "@/lib/cards/data/popular-inserts";
import { CODED_TEAM_NAMES, isCodedTeamName, teamsForCode } from "./team-codes";
import type { IndexedDirectoryPlayer } from "@/lib/players/types";
import { compactNorm, normInterest } from "@/lib/social/follow-rank";
import { schoolOnLine } from "./schools";

/**
 * Reads OCR lines from the front or back of a raw card: the player (from the
 * bundled directory, forgiving OCR slips), year, card #, serial number,
 * rookie mark, set words, parallel words and popular inserts.
 * Pure: the caller passes the directory. The matcher checks all of it
 * against the catalog and checklists later, so this only reports what it saw.
 */

export type RawPlayerHit = {
  name: string;
  sport: string;
  team?: string;
  /** 1 for an exact name match, lower for a near match. */
  score: number;
  /** The OCR text the name was read from. */
  line: string;
  /** The line is the name and nothing else: the card's nameplate, not a word in the background or the bio. */
  nameplate?: boolean;
  /**
   * The name is from the wider list (retired, college, prospects). It is only ever an exact name on a
   * line of its own, and the matcher uses it only to confirm the name the card printed.
   */
  more?: true;
};

export type PrintedCode = { code: string; placed: boolean };

export type RawCardRead = {
  /** Up to 3, best first. Empty when no full name was read. */
  players: RawPlayerHit[];
  /**
   * A line that reads as a person's name on its own (a nameplate), title-cased,
   * even when the directory doesn't know the player yet (new prospects). "" when none.
   */
  printedName: string;
  /**
   * The printed name sits beside the card's position, team or school line: the header of a back or
   * the nameplate of a front. A name-like line with nothing beside it could be any two words.
   */
  printedNameAnchored: boolean;
  /** Lines shaped like a name, and none we can call the player: an insert's name, a weight class, or two that could each be him. The card shows with the player open. */
  nameUnclear?: true;
  /** With no name read: the insert's names the side printed ("NIGHT MOVES"). A card # only names a player who is in one of them. */
  phrases?: string[];
  /** The name starts with no first name we know ("XZAVIER HENDERSON"), or another line has as good a claim: likely at most, whatever else agrees. */
  printedNameWeak?: true;
  /** A team line on the card, from the directory's teams. Gives the sport when the player is new to us. */
  team: { name: string; sport: string } | null;
  /** A college the card prints as its team (UCLA, Alabama): a Bowman U or draft-picks card. "" when none. */
  school: string;
  /** The school line sits beside the name or the position line (the header), not in a stat table or a bio. */
  schoolInHeader: boolean;
  /**
   * Something on this side says Baseball: the product line, a team, a baseball position line
   * (OF, SS, PITCHER, INFIELD), or a line that is an MLB nickname ("RANGERS").
   */
  baseballSign: boolean;
  /** The sport a position line ("RUNNING BACK") or the product line ("... FOOTBALL") gives. "" when none. */
  sportHint: string;
  /** "2023-24" or "2017", only when printed next to a brand. */
  yearLabel: string;
  /** The © year on a back. Often the release year, not the card year. */
  copyrightYear: string;
  /** The newest season in the back's stat table ("2024 16 207 1009 ..."). "" when none. */
  statSeason?: string;
  /** Without the leading # or NO. Also a printed code such as BP-27 or INS-13. */
  cardNumber: string;
  /**
   * Letter codes the side prints on a short line (RAV-ML, CPA-AM). One is the card # only when
   * its last letters are the player's initials: the matcher checks, since the name may be on the other side.
   */
  letterCodes: string[];
  /**
   * Checklist codes read in a shape too loose to trust alone: "RC 3" or "RC3" (OCR lost the hyphen),
   * "RC" and "3" on lines of their own, or a code inside a bio or legal line. Each as "RC-3". Only a
   * checklist that has this player at the code makes one the card # (the matcher checks).
   */
  codeHints: string[];
  /**
   * Codes the back prints where a card # goes: after "No.", or alone on a line ("RRA-MNA", "No. SS-EW",
   * "81BK-F0"). As read, whatever the letters look like. A checklist that has this player at the code
   * makes it the card #. `placed`: after "No.", or at the very top or bottom of the back.
   */
  printedCodes?: PrintedCode[];
  /** The card says it is signed: "CERTIFIED AUTOGRAPH ISSUE", "AUTOGRAPH", or an autograph checklist code. */
  isAuto: boolean;
  /** The card says it holds a piece of memorabilia (a patch, a jersey swatch, a relic): the back's notice, or a relic line. */
  isRelic?: boolean;
  /**
   * The product the back's own product line names in full, when it isn't a set on our list:
   * "Panini Illusions" from "2023 PANINI - ILLUSIONS FOOTBALL". "" when the line names a listed set, or there is none.
   */
  productText?: string;
  /**
   * The sides named a longer or different product between them (lib/scan/printed-product.ts): the
   * short set names that ruled out. No catalog row or sold title brings one back. Missing when
   * the sets are as each side read them.
   */
  ruledOutSets?: string[];
  /** The product line's calendar year can't say which season of an unlisted basketball or hockey product this is. */
  seasonOpen?: true;
  /** The insert or variation the back names ("Rookie Autograph Variations"). "" when none. */
  subset: string;
  /** A stamped serial such as 12/99. */
  serial: { number: string; run: string } | null;
  isRookie: boolean;
  /** The "1ST BOWMAN" mark: "1ST BOWMAN" on a line, or a "1ST" line on a card that prints Bowman. */
  firstBowman: boolean;
  /** Up to 3 names from SETS, best first. */
  setNames: string[];
  /** The names in setNames the side printed in full ("TOPPS UPDATE"), not guessed from one logo word. */
  printedSets: string[];
  /** Color and finish words, such as REFRACTOR or CRACKED ICE. */
  parallelWords: string[];
  /** A popular insert named on the card, such as Kaboom. */
  insert: string;
  side: "front" | "back" | "unknown";
  /** The cleaned lines the read used. */
  lines: string[];
};

const MAX_LINES = 60;
const MAX_LINE_LENGTH = 200;
const MAX_PLAYERS = 3;
const MAX_SETS = 3;
const MAX_GRAM_WORDS = 4;
/** Shorter names need an exact match, because a near match is too often someone else. */
const FUZZY_MIN_LENGTH = 6;
/** Near matches are tried on 2 and 3 word runs. Longer runs only match exactly. */
const FUZZY_MAX_WORDS = 3;
const FUZZY_MAX_LENGTH = 28;

const PARALLEL_WORDS = [
  // A Donruss parallel family (Optic Preview Pink), not the Donruss Optic set.
  "OPTIC PREVIEW",
  // One parallel, not Red and Blue.
  "RED WHITE AND BLUE",
  "RED WHITE BLUE",
  "TIGER STRIPE",
  "CRACKED ICE",
  // Bowman's Sky Blue Border: its own parallel, not Blue.
  "SKY BLUE",
  "MAGENTA",
  "FUCHSIA",
  "AQUA",
  "YELLOW",
  "BRONZE",
  "GOLD VINYL",
  "SUPERFRACTOR",
  "X-FRACTOR",
  "XFRACTOR",
  "REFRACTOR",
  "SILVER",
  "GOLD",
  "RED",
  "BLUE",
  "GREEN",
  "ORANGE",
  "PURPLE",
  "PINK",
  "BLACK",
  "HOLO",
  "MOJO",
  "WAVE",
  "SHIMMER",
  "SCOPE",
  "HYPER",
  "LAZER",
  "LASER",
  "ATOMIC",
  "SAPPHIRE",
  "SPECKLE",
  "PATTERN",
  "DISCO",
  "TIGER",
  "SNAKESKIN",
  "CAMO",
  "VELOCITY",
  "PULSAR",
  "NEON",
] as const;

/** Set words too common to name a set on their own. */
const GENERIC_SET_WORDS = new Set(["panini", "topps", "bowman", "upper", "deck", "series", "1", "2", "draft", "picks", "s", "the"]);

/** Words a back prints and a front rarely does. */
const BACK_WORDS = new Set([
  "ht", "wt", "born", "bats", "throws", "gp", "pts", "reb", "ast", "avg", "hr", "rbi", "era", "yds", "td", "season", "career",
]);

const CARD_NUMBER = /(?:#|\bNO\.)\s*([A-Z0-9]+(?:-[A-Z0-9]+)*)/gi;
/**
 * A card # printed as a code with no # in front: BP-27 (Bowman prospects),
 * INS-13, BCP-50, TC-7. Letters, a hyphen, then digits. Heights (6-7) and
 * seasons (2024-25) have no letters in front, so they never match. OCR can glue the code to the
 * next word ("RC-3CAMERON"): the digits before a run of capitals are the code's.
 */
const CODE_NUMBER = /\b([A-Z]{1,5}\d?)\s?[-–—‐]\s?(\d{1,4}(?=[A-Z]{3,})|\d{1,4}[A-Z]?\b)/g;
/**
 * Letters that look like a code prefix but are words from a bio or a stat
 * line: "average for-4 power", "a .414", "born June-4", "round-1". Never a
 * card #. A lone A or I is an article or pronoun, not a set code.
 */
const NOT_CODE_PREFIX = new Set([
  "A", "I", "AN", "AS", "AT", "BE", "BY", "DO", "GO", "HE", "IF", "IN", "IS", "IT", "ME", "MY", "NO", "OF", "ON", "OR",
  "SO", "TO", "UP", "WE", "AGE", "ALL", "AND", "ANY", "ARE", "BUT", "CAN", "DAY", "DID", "FOR", "GOT", "HAD", "HAS",
  "HER", "HIM", "HIS", "HOW", "ITS", "LED", "MAY", "NEW", "NOT", "NOW", "OFF", "OLD", "ONE", "OUR", "OUT", "OWN",
  "PER", "PUT", "RAN", "RUN", "SAW", "SET", "SHE", "THE", "TOO", "TOP", "TRY", "TWO", "USE", "VIA", "WAS", "WAY",
  "WHO", "WHY", "WIN", "WON", "YET", "YOU", "ALSO", "BEEN", "BORN", "BOTH", "EACH", "EVEN", "FROM", "GAME", "HAVE",
  "HITS", "INTO", "JUST", "LAST", "LIKE", "MADE", "MORE", "MOST", "MUCH", "ONLY", "OVER", "SAID", "SOME", "SUCH",
  "THAN", "THAT", "THEM", "THEN", "THEY", "THIS", "TIME", "VERY", "WENT", "WERE", "WHAT", "WHEN", "WILL", "WITH",
  "YEAR", "AFTER", "AGAIN", "COULD", "EVERY", "FIRST", "GAMES", "OTHER", "ROUND", "SINCE", "THEIR", "THERE",
  "THESE", "THREE", "WHERE", "WHICH", "WHILE", "WOULD", "YEARS", "JAN", "FEB", "MAR", "APR", "JUN", "JUL", "AUG",
  "SEP", "SEPT", "OCT", "NOV", "DEC", "JUNE", "JULY", "MARCH", "APRIL", "DEBUT",
]);
/** Checklist code prefixes we know (Bowman prospects, inserts, update). Preferred over any other code. */
const KNOWN_CODE_PREFIX = new Set([
  "BP", "BCP", "BDC", "BDP", "BPA", "CPA", "BCPA", "INS", "US", "USC", "TC", "SP", "RPA", "RA", "FS", "NBA", "TN",
  "CA", "BS", "TP", "PD",
]);
/** A sentence (five words or more) on a scanned card: a bio or a stat note, never where the card # sits. */
function proseLine(line: string): boolean {
  return line.split(/\s+/).filter((word) => /[a-z]/i.test(word)).length >= 5;
}
/** A legal line that lists a maker's marks ("TOPPS, CHROME AND BOWMAN ARE REGISTERED TRADEMARKS"): not the set. */
const TRADEMARK_LIST = /\btrademarks?\b|\bare\s+registered\b/i;
/** Copyright and maker lines name the company, not the set. */
const MAKER_LINE = /©|\(c\)|copyright|topps company|panini america|upper deck company/i;
/**
 * A back line that only names the maker, with or without a year or ©:
 * "2024 TOPPS", "TOPPS", "THE TOPPS COMPANY", "PANINI AMERICA, INC.". It says
 * who printed the card, not the set: a Bowman back says Topps. Fronts are
 * read as printed, so a Topps front still reads Topps.
 */
const MAKER_ONLY_LINE =
  /^(?:©|\(c\))?\s*(?:\d{4}\s*)?(?:the\s+)?(?:topps|panini|upper\s+deck|leaf)(?:\s+(?:company|co\.?|america|inc\.?|llc|international))*[\s.,]*(?:inc\.?)?\s*$/i;
/**
 * Insert marks the scanner reads, on top of the Add card popular inserts.
 * Scanner-only, so Add card's insert chips don't change.
 */
const SCAN_INSERTS = ["Instinct"] as const;
/** Words that rule a line out as a person's name. */
const NOT_NAME_WORDS = new Set([
  "rookie", "rc", "rated", "card", "cards", "1st", "first", "prospect", "prospects", "draft", "edition", "briefing",
  "company", "inc", "america", "league", "team", "all", "star", "stars", "world", "series", "finals", "mvp", "debut",
  "auto", "autograph", "autographs", "signed", "game", "used", "patch", "relic", "the", "of", "and", "now", "chrome",
  "refractor", "prizm", "mosaic", "optic", "select", "base", "insert", "parallel", "numbered", "limited", "baseball",
  "basketball", "football", "hockey", "soccer", "college", "university", "state", "pick", "picks", "round",
]);
const SERIAL = /(?<![\d/])(\d{1,4})\s*\/\s*(\d{1,4})(?![\d/])/;
const COPYRIGHT = /(?:©|\(c\)|copyright)\s*(\d{4})/i;
const MAKER_YEAR = /\b(\d{4})\b/;
/** A © line whose year comes after the maker: "© O-PEE-CHEE CO. LTD. 1979". */
const COPYRIGHT_LATE = /(?:©|\(c\)|copyright)\D*?\b(19[0-9]{2}|20[0-3][0-9])\b/i;
/** Topps Chewing Gum, the way 1950s and 1960s Topps backs sign: "T.C.G. PRINTED IN U.S.A." */
const TOPPS_CHEWING_GUM = /(?:^|[^a-z])t\.\s?c\.\s?g\.(?:$|[^a-z])/i;

/**
 * A catalog code that can't be a printed card #: a long run of digits or a
 * long code with no hyphen (CMPO73107). Card numbers look like 280, US50,
 * BP-27, INS-13 or CPA-AM. Never shown as a card #, from any source.
 */
export function looksLikeCatalogSku(value: string): boolean {
  const text = value.trim().replace(/^#/, "");
  if (!text || /[-–—]/.test(text)) return false;
  return /\d{5,}/.test(text) || (text.length >= 8 && /[a-z]/i.test(text) && /\d/.test(text));
}
const YEAR_TOKEN = /\b(\d{4}(?:\s*-\s*\d{2})?)\s+(\S+)/g;

/** The memorabilia notice a relic card's back carries, or the words for a worn or used piece. Legal text, so it counts inside a sentence. */
const RELIC_NOTICE = /\bmemorabilia\b|\b(?:game|player|event|photo\s*shoot)[-\s]?(?:worn|used)\b/i;
/** A relic's own title line: "ROOKIE PATCH AUTOGRAPH", "JUMBO SWATCHES", "DUAL RELICS". Short lines only. */
const RELIC_TITLE = /\b(?:relics?|patch(?:es)?|swatch(?:es)?|materials?|jerseys?|memorabilia)\b/i;

function saysRelic(line: string): boolean {
  return RELIC_NOTICE.test(line) || (RELIC_TITLE.test(line) && !proseLine(line));
}

/** The back's product line: the year, the maker, the product and the sport, in that order. An insert's back puts "FROM" first. */
const PRODUCT_LINE =
  /^\W*(?:from\s+)?(\d{4}(?:\s*-\s*\d{2,4})?)\s+(panini|topps|upper\s+deck|leaf|donruss|bowman(?:'?s)?|fleer|skybox|score|sage)\b\s*[-–—~:]*\s*(.*?)\s*\b(football|basketball|baseball|hockey|soccer)\b[\s.,®™*]*$/i;
/** The start of a product line that wraps: "from 2024 Topps", "2024 PANINI - DONRUSS". */
const PRODUCT_LINE_START = /^\W*(from\s+)?\d{4}(?:\s*-\s*\d{2,4})?\s+(?:panini|topps|upper\s+deck|leaf|donruss|bowman(?:'?s)?|fleer|skybox|score|sage)\b(.*)$/i;
/** "FROM 2024 TOPPS" and nothing after it. */
const CUT_PRODUCT_LINE = /^\W*from\s+\d{4}(?:\s*-\s*\d{2,4})?\s+(?:topps|bowman)\W*$/i;
const SPORT_AT_END = /\b(?:football|basketball|baseball|hockey|soccer)\b[\s.,®™*]*$/i;

/**
 * The product line with the lines it wraps onto joined back up. Only one that ends in the sport
 * counts. After "from", or a line that stops partway through the product, the rest may be any
 * words. After a bare "2024 TOPPS" it must be words of a set we know, so a bio's "college
 * football" never joins it.
 */
function wrappedProductLine(lines: readonly string[], index: number): string {
  const start = PRODUCT_LINE_START.exec(lines[index]);
  if (!start || /\b(?:football|basketball|baseball|hockey|soccer)\b/i.test(start[2])) return "";
  const anyWords = Boolean(start[1]) || Boolean(start[2].trim());
  const known = (line: string) => normInterest(line.replace(SPORT_AT_END, "")).split(" ").filter(Boolean).every((word) => SET_WORDS.has(word));
  const next = lines[index + 1] ?? "";
  if (SPORT_AT_END.test(next) && (anyWords || known(next))) return `${lines[index]} ${next}`;
  const after = lines[index + 2] ?? "";
  return next && SPORT_AT_END.test(after) && known(next) && known(after) ? `${lines[index]} ${next} ${after}` : "";
}

export type ProductLine = {
  /** "Topps Motif". "" when the line names only the maker ("2024 TOPPS FOOTBALL"). */
  product: string;
  year: string;
  sport: string;
  /** "FROM 2024 TOPPS" with the rest of the line not read: which Topps product is unknown. */
  cut?: true;
};

/**
 * The product line this side prints, whole or wrapped. "FROM 2025 TOPPS SERIES 1 BASEBALL" beats any
 * other: an insert can also print the old design it copies ("1990 TOPPS CHROME BASEBALL"). Null when there is none.
 */
export function productLineOf(lines: readonly string[]): ProductLine | null {
  const clean = lines.map((line) => line.replace(/\s+/g, " ").trim());
  const read = clean.flatMap((line, index): (ProductLine & { from: boolean })[] => {
    const from = /^\W*from\b/i.test(line);
    const found = PRODUCT_LINE.exec(line) ?? PRODUCT_LINE.exec(wrappedProductLine(clean, index));
    if (!found) return CUT_PRODUCT_LINE.test(line) ? [{ product: "", year: "", sport: "", cut: true, from }] : [];
    const maker = found[2].replace(/\s+/g, " ");
    const name = found[3].replace(/[^A-Za-z0-9'& ]+/g, " ").replace(/\s+/g, " ").trim();
    const count = name ? name.split(" ").length : 0;
    if (count > 4 || (count > 0 && !/[a-z]/i.test(name))) return [];
    const product = count === 0 ? "" : `${maker} ${name}`.toLowerCase().replace(/(?<!')\b[a-z]/g, (letter) => letter.toUpperCase());
    return [{ product, year: found[1].replace(/\s+/g, ""), sport: found[4], from }];
  });
  const best = read.sort((a, b) => Number(b.from) - Number(a.from) || Number(Boolean(b.product)) - Number(Boolean(a.product)) || Number(a.cut ?? false) - Number(b.cut ?? false))[0];
  return best ? { product: best.product, year: best.year, sport: best.sport, ...(best.cut ? { cut: true as const } : {}) } : null;
}

/**
 * The product a back's product line names in full ("2023 PANINI - ILLUSIONS FOOTBALL" is Panini
 * Illusions). The card printed it, so it is the set even when our list has never heard of it.
 * "" when there is no such line, or the name is bare (just the maker) or reads like a sentence.
 */
export function printedProduct(lines: readonly string[]): string {
  return productLineOf(lines)?.product ?? "";
}

/** Makers whose backs print the product line as a rule ("2024 PANINI - DONRUSS ELITE FOOTBALL"). */
const PANINI_LINE_MAKER = /^(?:panini|donruss|score)\b/i;
/** Words a Panini product line adds that are still the same product: Prizm NIL is filed as Prizm. */
const SAME_PRODUCT_WORDS = new Set(["nil"]);

/**
 * The back's product line names a product our set list only has part of: "DONRUSS ELITE" is not
 * Donruss, "CONTENDERS OPTIC" is not Contenders, "PRIZM MONOPOLY" is not Prizm. True when `name`
 * (a set from our list) is only some of the words the product line printed. The line is the card
 * naming itself, so the shorter set is never used for it: its checklist is another product's.
 */
export function namesAnotherProduct(product: string, name: string): boolean {
  if (!product || !name || !PANINI_LINE_MAKER.test(product)) return false;
  const full = checklistPhrase(product).split(" ").filter(Boolean);
  const part = checklistPhrase(name).split(" ").filter(Boolean);
  if (part.length === 0 || part.length >= full.length || !part.every((word) => full.includes(word))) return false;
  return full.some((word) => !part.includes(word) && !SAME_PRODUCT_WORDS.has(word));
}

function emptyRead(): RawCardRead {
  return {
    players: [],
    printedName: "",
    printedNameAnchored: false,
    team: null,
    school: "",
    schoolInHeader: false,
    baseballSign: false,
    sportHint: "",
    letterCodes: [],
    codeHints: [],
    isAuto: false,
    subset: "",
    firstBowman: false,
    yearLabel: "",
    copyrightYear: "",
    cardNumber: "",
    serial: null,
    isRookie: false,
    setNames: [],
    printedSets: [],
    parallelWords: [],
    insert: "",
    side: "unknown",
    lines: [],
  };
}

/** How many raw lines are looked at before the noise is sorted out. */
const MAX_RAW_LINES = 240;
/** A scrap with no word in it ("0 1", "04", "1,3", "\\"): a pattern in the art, like falling binary digits. */
const NOISE_LINE = /^[^A-Za-z]{0,6}$|^(?:[^A-Za-z]*[A-Za-z](?![A-Za-z]))+[^A-Za-z]*$/;

/**
 * At most MAX_LINES lines. A busy design (falling binary digits behind a Rookie Code card) can read as
 * dozens of scraps; then the scraps go first, and the legal line at the bottom ("© 2026 THE TOPPS
 * COMPANY") is always kept, since it carries the year and the maker.
 */
function cleanLines(lines: readonly string[]): string[] {
  const out: string[] = [];
  for (const raw of lines) {
    if (typeof raw !== "string") continue;
    const line = raw.slice(0, MAX_LINE_LENGTH).replace(/\s+/g, " ").trim();
    if (!line) continue;
    out.push(line);
    if (out.length >= MAX_RAW_LINES) break;
  }
  if (out.length <= MAX_LINES) return out;
  const kept = out.filter((line) => !NOISE_LINE.test(line) || LONE_NUMBER_LINE.test(line) && Number(line) > 1);
  if (kept.length <= MAX_LINES) return kept;
  const legal = kept.filter((line) => MAKER_LINE.test(line));
  const room = Math.max(0, MAX_LINES - legal.length);
  const head = new Set(kept.filter((line) => !MAKER_LINE.test(line)).slice(0, room));
  return kept.filter((line) => head.has(line) || MAKER_LINE.test(line)).slice(0, MAX_LINES);
}

/** In a word that mixes letters and digits, 0, 1 and 5 are usually O, L and S. */
function fixOcrLetters(line: string): string {
  return line
    .split(" ")
    .map((word) =>
      /[a-z]/i.test(word) && /\d/.test(word)
        ? word.replace(/0/g, "o").replace(/1/g, "l").replace(/5/g, "s")
        : word,
    )
    .join(" ");
}

/** Edit distance, or max + 1 once it is clearly over max. */
export function boundedDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const value = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost);
      current.push(value);
      if (value < rowMin) rowMin = value;
    }
    if (rowMin > max) return max + 1;
    previous = current;
  }
  return previous[b.length];
}

type DirectoryIndex = {
  byCompact: Map<string, IndexedDirectoryPlayer[]>;
  /** Near-match candidates by the first 2 and the last 3 letters, so one slip anywhere still finds them. */
  byHead: Map<string, IndexedDirectoryPlayer[]>;
  byTail: Map<string, IndexedDirectoryPlayer[]>;
  /** The wider list, exact names only. Never in byHead or byTail: a wider-list name is never a near match. */
  moreByCompact: Map<string, IndexedDirectoryPlayer[]>;
  /** The first word of every listed name. */
  firstNames: Set<string>;
  /** Every word of every listed name. */
  nameWords: Set<string>;
};

function push<K, V>(map: Map<K, V[]>, key: K, value: V) {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

const indexCache = new WeakMap<readonly IndexedDirectoryPlayer[], DirectoryIndex>();

function directoryIndex(directory: readonly IndexedDirectoryPlayer[]): DirectoryIndex {
  const cached = indexCache.get(directory);
  if (cached) return cached;
  const byCompact = new Map<string, IndexedDirectoryPlayer[]>();
  const byHead = new Map<string, IndexedDirectoryPlayer[]>();
  const byTail = new Map<string, IndexedDirectoryPlayer[]>();
  const moreByCompact = new Map<string, IndexedDirectoryPlayer[]>();
  for (const player of directory) {
    if (!player.compact) continue;
    if (player.more) {
      push(moreByCompact, player.compact, player);
      continue;
    }
    push(byCompact, player.compact, player);
    push(byHead, player.compact.slice(0, 2), player);
    push(byTail, player.compact.slice(-3), player);
  }
  const firstNames = new Set<string>();
  const nameWords = new Set<string>();
  for (const player of directory) {
    // Most names are plain letters: the slower cleanup is only for accents, dots and hyphens.
    const own = (/^[A-Za-z ]+$/.test(player.name) ? player.name.toLowerCase() : normInterest(player.name)).split(" ").filter(Boolean);
    if (own.length > 1) firstNames.add(own[0]);
    own.forEach((word) => nameWords.add(word));
  }
  const index = { byCompact, byHead, byTail, moreByCompact, firstNames, nameWords };
  indexCache.set(directory, index);
  return index;
}

type Gram = { words: string[]; line: string; /** Two single-word lines that together are the nameplate. */ plate?: boolean; /** Reversed last-then-first: an exact roster name only, never a near one. */ exactOnly?: boolean };

/** A word that can be half of a nameplate. Not a position, a set word, or a one- and two-letter scrap. */
function nameToken(word: string): boolean {
  return word.length >= 3 && /^[a-z]+$/.test(word) && !cardWord(word) && !POSITION_WORDS.has(word.toUpperCase());
}

/** "EMBIID, JOEL": the last name, a comma and the first name, alone on the line. */
const LAST_COMMA_FIRST = /^\s*[a-z'’.-]+\s*,\s*[a-z'’.-]+\s*$/i;

/** 2 to 4 word runs from each line, and runs that cross into the next line. */
function nameGrams(lines: string[]): Gram[] {
  const tokens = lines.map((line) => normInterest(fixOcrLetters(line)).split(" ").filter(Boolean));
  const grams: Gram[] = [];
  const add = (words: string[], line: string, flags: Pick<Gram, "plate" | "exactOnly"> = {}) => {
    if (words.length >= 2 && words.length <= MAX_GRAM_WORDS) grams.push({ words, line, ...flags });
  };
  tokens.forEach((words, i) => {
    for (let start = 0; start < words.length; start += 1) {
      for (let size = 2; size <= MAX_GRAM_WORDS && start + size <= words.length; size += 1) {
        add(words.slice(start, start + size), lines[i]);
      }
    }
    if (words.length === 2 && LAST_COMMA_FIRST.test(lines[i]) && words.every(nameToken)) add([words[1], words[0]], lines[i], { plate: true, exactOnly: true });
    const next = tokens[i + 1];
    if (!next || next.length === 0) return;
    const line = `${lines[i]} ${lines[i + 1]}`;
    const single = words.length === 1 && next.length === 1;
    for (let tail = 1; tail <= Math.min(2, words.length); tail += 1) {
      for (let head = 1; head <= Math.min(2, next.length); head += 1) {
        add([...words.slice(words.length - tail), ...next.slice(0, head)], line, { plate: single && tail === 1 && head === 1 });
      }
    }
    // Backs print the last name, then the first, each on its own line: ANTHONY / ROMAN.
    if (single && nameToken(words[0]) && nameToken(next[0])) add([next[0], words[0]], `${lines[i + 1]} ${lines[i]}`, { plate: true, exactOnly: true });
  });
  return grams;
}

/** Directory players named in these lines, best first. Also used for a slab label's player line. */
/** The most letters OCR gets wrong in one word: one in a short word (five letters or fewer), two in a longer one. */
const slipLimit = (word: string) => (word.length <= 5 ? 1 : 2);

/**
 * A near name is a slip of the printed one, word for word: RONDON for Rodon, BROWM for Brown.
 * Half of a short word changed is another word: COOK is not Wood, however alike the first names.
 * When the words don't line up (a lost space), the whole-name distance already decided.
 */
function slipOf(printed: readonly string[], name: string): boolean {
  const listed = normInterest(name).split(" ").filter(Boolean);
  if (listed.length !== printed.length) return true;
  return printed.every((word, index) => {
    const limit = slipLimit(word.length <= listed[index].length ? word : listed[index]);
    return boundedDistance(word, listed[index], limit) <= limit;
  });
}

export function findPlayers(lines: string[], directory: readonly IndexedDirectoryPlayer[]): RawPlayerHit[] {
  const index = directoryIndex(directory);
  const best = new Map<string, RawPlayerHit & { order: number }>();
  const lineCompacts = new Set(lines.map((line) => compactNorm(normInterest(fixOcrLetters(line)))));
  const offer = (player: IndexedDirectoryPlayer, score: number, line: string, order: number, compact: string, plate?: boolean) => {
    const key = `${player.name}|${player.sport}`;
    const nameplate = plate ?? lineCompacts.has(compact);
    const seen = best.get(key);
    if (seen && (seen.score > score || (seen.score === score && (seen.nameplate || !nameplate)))) return;
    const hit: RawPlayerHit & { order: number } = { name: player.name, sport: player.sport, score, line, order };
    if (player.team) hit.team = player.team;
    if (nameplate) hit.nameplate = true;
    if (player.more) hit.more = true;
    best.set(key, hit);
  };
  /**
   * The wider list (retired, college, prospects) is asked last and counts for less: only an exact name,
   * only on a line that is that name and nothing else, only a line that reads as a name (no set, color,
   * team or rookie word), and only when the roster file has nobody for those words, exact or near.
   */
  const offerMore = (gram: Gram, order: number, compact: string) => {
    if (!lineCompacts.has(compact)) return;
    const more = index.moreByCompact.get(compact);
    if (!more || !readsAsNameLine(gram.line, directory)) return;
    for (const player of more) offer(player, 1, gram.line, order, compact);
  };

  nameGrams(lines).forEach((gram, order) => {
    const compact = compactNorm(gram.words.join(" "));
    const plate = (score: number) => lineCompacts.has(compact) || (Boolean(gram.plate) && score === 1);
    const exact = index.byCompact.get(compact);
    if (exact) {
      for (const player of exact) offer(player, 1, gram.line, order, compact, plate(1));
      return;
    }
    if (gram.exactOnly) return;
    let near = false;
    if (gram.words.length <= FUZZY_MAX_WORDS && compact.length >= FUZZY_MIN_LENGTH && compact.length <= FUZZY_MAX_LENGTH) {
      const max = compact.length <= 8 ? 1 : 2;
      const candidates = new Set([
        ...(index.byHead.get(compact.slice(0, 2)) ?? []),
        ...(index.byTail.get(compact.slice(-3)) ?? []),
      ]);
      for (const player of candidates) {
        if (Math.abs(player.compact.length - compact.length) > max) continue;
        const distance = boundedDistance(compact, player.compact, max);
        if (distance > max || !slipOf(gram.words, player.name)) continue;
        near = true;
        offer(player, 1 - distance / Math.max(compact.length, player.compact.length), gram.line, order, compact);
      }
    }
    if (!near) offerMore(gram, order, compact);
  });

  const plain = (hit: RawPlayerHit & { order: number }): RawPlayerHit => {
    const out: RawPlayerHit = { name: hit.name, sport: hit.sport, score: hit.score, line: hit.line };
    if (hit.team) out.team = hit.team;
    if (hit.nameplate) out.nameplate = true;
    if (hit.more) out.more = true;
    return out;
  };
  const found = [...best.values()];
  return [
    ...found
      .filter((hit) => !hit.more)
      // An exact nameplate beats a name found inside other text (a bio, the background).
      .sort((a, b) => b.score - a.score || Number(Boolean(b.nameplate)) - Number(Boolean(a.nameplate)) || a.order - b.order)
      .slice(0, MAX_PLAYERS),
    // Wider-list names ride after the roster-file ones, which are picked exactly as before.
    ...found.filter((hit) => hit.more).sort((a, b) => a.order - b.order).slice(0, MAX_PLAYERS),
  ].map(plain);
}

/** First word of every SETS name, so "2017 TOPPS" is a card year and "2019 NYY" is not. */
const BRAND_WORDS = new Set(SETS.map((name) => normInterest(name).split(" ")[0]));

/** Words a product line prints between the year and the brand: "2024-25 NBA HOOPS". */
const BEFORE_BRAND = new Set(["nba"]);

function readYear(lines: string[]): string {
  for (const line of lines) {
    for (const match of line.matchAll(YEAR_TOKEN)) {
      const after = normInterest(line.slice((match.index ?? 0) + match[1].length)).split(" ").filter(Boolean);
      const next = (BEFORE_BRAND.has(after[0] ?? "") ? after[1] : after[0]) ?? "";
      if (!BRAND_WORDS.has(next)) continue;
      const parsed = parseYearLabel(match[1].replace(/\s+/g, ""));
      if (parsed) return parsed.yearLabel;
    }
  }
  return "";
}

function readSerial(lines: string[], scanned = false): RawCardRead["serial"] {
  for (const line of lines) {
    // On a scanned card, a ratio in a bio sentence ("hit safely in 21/25 games") or in a stat row
    // ("17 460/652 4918 43") is not a stamped serial.
    if (scanned && (proseLine(line) || statRow(line))) continue;
    const match = SERIAL.exec(line);
    if (!match) continue;
    const number = Number(match[1]);
    const run = Number(match[2]);
    if (number >= 1 && run >= 1 && number <= run) return { number: String(number), run: String(run) };
  }
  // Foil and glare often drop the stamped number and leave the run: a line that is only "/175"
  // is the card's print run. Nothing else on a card is a slash and a number alone on a line.
  for (const line of lines) {
    const bare = BARE_RUN.exec(line);
    if (bare && Number(bare[1]) >= 1) return { number: "", run: String(Number(bare[1])) };
  }
  return null;
}

/** "/175", "/ 25": a print run alone on its line, its stamped number unread. */
const BARE_RUN = /^\s*\/\s*(\d{1,4})\s*$/;

/** A line with three or more numbers besides the ratio: a row of a stat table. */
function statRow(line: string): boolean {
  const rest = line.replace(SERIAL, " ");
  return (rest.match(/(?<![\w.])\d[\d,.]*(?![\w])/g) ?? []).length >= 3;
}

/** The newest season a stat table's rows start with: "2024 16 207 1009 16 4.9 32". "" when none. */
function readStatSeason(lines: string[]): string {
  const seasons = lines
    .filter((line) => !MAKER_LINE.test(line) && statRow(line))
    .map((line) => /^\s*((?:19|20)\d{2})(?:\s*-\s*\d{2})?\s/.exec(line)?.[1] ?? "")
    .filter(Boolean)
    .map(Number);
  return seasons.length > 0 ? String(Math.max(...seasons)) : "";
}

function hasPhrase(lineWords: string[][], phrase: string[]): boolean {
  return lineWords.some((words) => {
    for (let start = 0; start + phrase.length <= words.length; start += 1) {
      if (phrase.every((word, i) => words[start + i] === word)) return true;
    }
    return false;
  });
}

/** Sets a single word never guesses. */
const RULE_ONLY_SETS = new Set(["Bowman U Chrome", "Bowman U Chrome Sapphire", "Bowman Draft Sapphire", "Topps x Bob Ross"]);

/** Sets that are only a maker's name. On a back they're legal text; anywhere, a product name beats them. */
const BARE_MAKER_SETS = new Set(["Topps", "Upper Deck", "Leaf"]);

/** Who makes a set, from its first word. Bowman is a Topps product; Donruss, Hoops and Score are Panini. */
function makerOf(name: string): string {
  const first = normInterest(name).split(" ")[0] ?? "";
  if (first === "topps" || first === "bowman" || first === "bowman's" || first === "bowmans") return "topps";
  if (["panini", "donruss", "prizm", "hoops", "court", "score"].includes(first)) return "panini";
  if (["upper", "o", "fleer", "skybox"].includes(first)) return "upper deck";
  return first;
}

/** Maker words printed on this side: TOPPS.COM, PANINI AMERICA, UPPER DECK... */
function printedMakers(lineWords: string[][]): Set<string> {
  const makers = new Set<string>();
  for (const words of lineWords) {
    if (words.includes("topps")) makers.add("topps");
    if (words.includes("panini")) makers.add("panini");
    if (hasPhrase([words], ["upper", "deck"])) makers.add("upper deck");
  }
  return makers;
}

/** Bowman U's other products, printed in full: never Bowman's Best, Bowman or Bowman Chrome. */
const BOWMAN_U_OTHER = /\bbowman\s+u(?:niversity)?\s+(?:best|now)\b|\bbowman(?:'?s)?\s+(?:best|now)\s+u(?:niversity)?\b/i;
/** Bowman U Best printed in full: "BOWMAN UNIVERSITY BEST", "BOWMAN U BEST", "BOWMAN'S BEST UNIVERSITY". */
export const BOWMAN_U_BEST = /\bbowman\s+u(?:niversity)?\s+best\b|\bbowman(?:'?s)?\s+best\s+u(?:niversity)?\b/i;

/**
 * Products our set list doesn't have, named in full on a card or in a sold title. The set stays
 * open instead of reading as the nearest set we do have:
 *   - "BOWMAN U NOW" is not Bowman (Bowman U Best, printed in full, is its own set);
 *   - "TOPPS CHROME UPDATE SAPPHIRE" is not Topps Chrome Update: Sapphire right after a Topps or
 *     Bowman set whose Sapphire Edition isn't on the list is that edition, another product.
 */
function withoutUnlistedProducts(names: string[], lines: readonly string[]): string[] {
  const text = lines.join(" \n ");
  // Bowman U Best has its own checklist: printed in full, it is that set. Bowman U Now stays open.
  if (BOWMAN_U_BEST.test(text)) return ["Bowman U Best", ...names.filter((name) => !/^bowman/i.test(name))];
  if (BOWMAN_U_OTHER.test(text)) return names.filter((name) => !/^bowman/i.test(name));
  const top = names[0];
  if (!top || !/^(?:topps|bowman)\b/i.test(top) || /sapphire/i.test(top)) return names;
  if ((SETS as readonly string[]).includes(`${top} Sapphire`)) return names;
  const phrase = top.split(/\s+/).map((word) => word.replace(/[^a-z0-9]/gi, "")).join("[^a-z0-9\\n]+");
  return new RegExp(`\\b${phrase}[^a-z0-9\\n]+(?:series[^a-z0-9\\n]+)?sapphire\\b`, "i").test(text) ? [] : names;
}

/**
 * What a card's product line says about Prizm Draft Picks. "PANINI - PRIZM DRAFT PICKS" also reads as
 * "PANINI - PRIZM", so the words after PRIZM decide: "named" when DRAFT PICKS follows, on the line or
 * wrapped onto the next, each word at most one letter off (ORAFT); "cut" when a PANINI line stops
 * partway through it, which proves neither set. Null when the card says nothing about it.
 */
export function prizmDraftPicksLine(lines: readonly string[]): "named" | "cut" | null {
  const near = (word: string | undefined, want: string) => Boolean(word) && boundedDistance(word!, want, 1) <= 1;
  const tokens = lines.map((line) => normInterest(line).split(" ").filter(Boolean));
  let cut = false;
  for (const [index, line] of tokens.entries()) {
    const at = line.indexOf("prizm");
    if (at < 0) continue;
    const after = line.slice(at + 1);
    const [first, second] = after.length < 2 ? [...after, ...(tokens[index + 1] ?? [])] : after;
    if (near(first, "draft") && near(second, "picks")) return "named";
    if (line.includes("panini") && (near(after[0], "draft") || after.slice(0, 2).some((word) => near(word, "picks")))) cut = true;
  }
  return cut ? "cut" : null;
}

/** Topps x Bob Ross: The Joy of Basketball, as Add card stores it. */
const BOB_ROSS_SET = "Topps x Bob Ross";

/**
 * A Topps x Bob Ross card prints its product two ways: the title THE JOY OF BASKETBALL (front and
 * back) and the Bob Ross logo (front). Each counts only as a line of its own, letters only, so a
 * glued or split read still counts ("THEJOY OF" / "BASKETBALL", "THEJ OY OF", "BobRost:") and a
 * sentence never does: the legal lines' "Bob Ross name and images" is not the product, and neither
 * is a bio that says "the joy of basketball". BASKETBALL may sit one line further down, since a
 * bio line can read in between. A logo read one letter off is not the logo when it is a name the
 * card printed (`names`).
 */
function printsBobRoss(lines: readonly string[], names: ReadonlySet<string>): boolean {
  const letters = lines.map((line) => line.toLowerCase().replace(/[^a-z]/g, ""));
  return letters.some((text, index) => {
    if (text === "thejoyofbasketball") return true;
    if (text === "thejoyof") return letters.slice(index + 1, index + 3).includes("basketball");
    if (text === "bobross") return true;
    return text.length === 7 && !names.has(text) && boundedDistance(text, "bobross", 1) <= 1;
  });
}

function readSets(lineWords: string[][], options: { back?: boolean } = {}): { names: string[]; printed: string[] } {
  // A back's bio is sentences: "the best back in football", "quarterback Josh Allen says". One word
  // of a set's name inside a sentence is not the set. A set printed in full still counts anywhere.
  const sentence = (words: string[]) => words.filter((word) => /[a-z]/.test(word)).length >= 5;
  const present = new Set((options.back ? lineWords.filter((words) => !sentence(words)) : lineWords).flat());
  const makers = printedMakers(lineWords);
  const scored: { name: string; score: number; order: number; phrase: boolean }[] = [];
  const printed: string[][] = [];
  SETS.forEach((name) => {
    const words = normInterest(name).split(" ");
    if (hasPhrase(lineWords, words)) printed.push(words);
  });
  // "TOPPS NOW" is Topps Now, not also plain Topps: a set inside a longer printed set doesn't count on its own.
  const inLonger = (words: string[]) =>
    printed.some((other) => other.length > words.length && hasPhrase([other], words));
  SETS.forEach((name, order) => {
    const words = normInterest(name).split(" ");
    if (hasPhrase(lineWords, words)) {
      if (!inLonger(words)) scored.push({ name, score: words.length + 1, order, phrase: true });
      return;
    }
    // Named only in full or by the college rule (lib/scan/match.ts): "CHROME" alone never guesses it.
    if (RULE_ONLY_SETS.has(name)) return;
    // A one-letter word ("O" of O-Pee-Chee) is never a guess on its own: "o 0" is a scrap of the art.
    const distinct = words.filter((word) => !GENERIC_SET_WORDS.has(word) && word.length > 1);
    const matched = distinct.filter((word) => present.has(word)).length;
    if (matched === 0) return;
    // "TOPPS CERTIFIED" is legal text, not Panini Certified: a one-word guess at another maker's set doesn't count.
    if (makers.size > 0 && !makers.has(makerOf(name))) return;
    // A set missing one of its own words is a weaker guess than one missing only a maker word:
    // "DONRUSS" is Panini Donruss, not Donruss Optic; "PRIZM" with "DRAFT PICKS" is Prizm Draft Picks.
    const missingOwn = distinct.length - matched;
    const missingCommon = words.filter((word) => GENERIC_SET_WORDS.has(word) && !present.has(word)).length;
    scored.push({ name, score: matched - 0.5 * missingOwn - 0.1 * missingCommon, order, phrase: false });
  });
  let ranked = scored.sort((a, b) => b.score - a.score || a.order - b.order);
  // On a back, a bare maker name is legal text (TOPPS.COM, MLB TOPPS, PRINTED IN USA TOPPS), never the set.
  if (options.back) ranked = ranked.filter((item) => !BARE_MAKER_SETS.has(item.name));
  // Anywhere, a product name beats its bare maker: BOWMAN TOPPS is Bowman.
  if (ranked.some((item) => !BARE_MAKER_SETS.has(item.name) && item.phrase)) {
    ranked = ranked.filter((item) => !BARE_MAKER_SETS.has(item.name));
  }
  const names = ranked.map((item) => item.name);
  const printedNames = ranked.filter((item) => item.phrase).map((item) => item.name);
  // "Optic Preview" is a parallel on a Donruss card, the same rule card-page comps use.
  if (hasPhrase(lineWords, ["optic", "preview"])) {
    const kept = names.filter((name) => !/optic/i.test(name) && name !== "Panini Donruss");
    const top = ["Panini Donruss", ...kept].slice(0, MAX_SETS);
    return { names: top, printed: printedNames.filter((name) => top.includes(name)) };
  }
  const top = names.slice(0, MAX_SETS);
  return { names: top, printed: printedNames.filter((name) => top.includes(name)) };
}

/**
 * Team names and awards with a color or finish word in them. Taken out before the parallel is
 * read, so "RED SOX", "Tulane Green Wave" and "GOLD GLOVE" are never a parallel.
 */
export const COLOR_NAME_PHRASES =
  /\b(?:(?:tulane\s+)?green\s+wave|(?:dallas|(?:minnesota\s+)?north)\s+stars|red\s+sox|white\s+sox|blue\s+jays|red\s+wings|blue\s+jackets|golden\s+(?:knights|state|bears|gophers|eagles|hurricane)|green\s+bay|crimson\s+tide|blue\s+devils|red\s+raiders|red\s+storm|scarlet\s+knights|black\s+knights|orange\s+crush|gold(?:en)?\s+gloves?|silver\s+slugger|gold\s+medal(?:ist)?|silver\s+medal(?:ist)?|bronze\s+medal(?:ist)?|red\s+zone|blue[\s-]chip|green\s+monster)\b/gi;

/** Color and finish words in the order the card (or title) prints them: "Pink/Red" stays Pink, Red. */
function readParallelWords(lineWords: string[][]): string[] {
  const flat = lineWords.flat();
  const found: string[] = [];
  for (const label of PARALLEL_WORDS) {
    if (hasPhrase(lineWords, normInterest(label).split(" "))) found.push(label);
  }
  // A phrase inside a longer one found is the same parallel: Tiger in Tiger Stripe, Red in Red White Blue.
  const wordsOf = (label: string) => normInterest(label).split(" ");
  const kept = found.filter(
    (label) => !found.some((other) => other !== label && wordsOf(other).length > wordsOf(label).length && hasPhrase([wordsOf(other)], wordsOf(label))),
  );
  const at = (label: string) => flat.indexOf(wordsOf(label)[0] ?? "");
  return kept.sort((a, b) => at(a) - at(b));
}

const NAME_SUFFIXES = new Set(["jr", "sr", "ii", "iii", "iv", "v"]);

/**
 * The ways a card or a sold title prints a player's name, as words: "jalen green", "green jalen"
 * ("GREEN, JALEN"), "j green", each with and without a Jr. or III.
 */
function nameForms(name: string): string[][] {
  const full = normInterest(name).split(" ").filter(Boolean);
  const bare = full.filter((word, index) => index === 0 || !NAME_SUFFIXES.has(word));
  if (bare.length < 2) return [];
  const forms = [full, bare, [...bare.slice(1), bare[0]], [bare[0][0], ...bare.slice(1)]];
  return forms.filter((form, index) => forms.findIndex((other) => other.join(" ") === form.join(" ")) === index).sort((a, b) => b.length - a.length);
}

/**
 * The lines with the player's own name taken out, so the Green in JALEN GREEN is never read as
 * the Green parallel. Only the name as a name goes: its words in a row on one line, or a nameplate
 * split over lines that hold nothing else (JALEN, then GREEN). A color printed apart from the name
 * stays: on a line of its own, again after the name, or with its finish (GREEN PRIZM).
 */
function withoutPlayerNames(lineWords: string[][], names: readonly string[]): string[][] {
  const forms = names.flatMap(nameForms);
  if (forms.length === 0) return lineWords;
  const out = lineWords.map((words) => [...words]);
  for (const form of forms) {
    for (const words of out) {
      for (let start = 0; start + form.length <= words.length; start += 1) {
        if (form.every((word, offset) => words[start + offset] === word)) {
          words.splice(start, form.length);
          start -= 1;
        }
      }
    }
    // The nameplate over two or three lines, each line only a part of the name.
    for (let first = 0; first < out.length; first += 1) {
      for (let span = 2; span <= Math.min(3, form.length) && first + span <= out.length; span += 1) {
        const rows = out.slice(first, first + span);
        if (rows.some((words) => words.length === 0) || rows.flat().join(" ") !== form.join(" ")) continue;
        for (const words of rows) words.length = 0;
      }
    }
  }
  return out;
}

/** One line of text (a sold title) with the player's own name blanked, for a check on what else it names. */
export function withoutPlayerNameText(text: string, names: readonly string[]): string {
  let out = text;
  for (const form of names.flatMap(nameForms)) {
    if (form[0].length < 2) continue;
    const escaped = form.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    out = out.replace(new RegExp(`(?<![a-z0-9])${escaped.join("[\\s,.'’-]+")}(?![a-z0-9])`, "gi"), " ");
  }
  return out;
}

/** The words to read colors from: no team names, no awards, and on a scanned card no bio sentences. */
function colorLineWords(lines: string[], directory: readonly IndexedDirectoryPlayer[], scanned: boolean): string[][] {
  const { teams } = teamIndex(directory);
  return lines
    .filter((line) => !(scanned && proseLine(line)))
    .map((line) => {
      const words = normInterest(fixOcrLetters(line).replace(COLOR_NAME_PHRASES, " ")).split(" ").filter(Boolean);
      // A team the directory knows ("BOSTON RED SOX", "TORONTO BLUE JAYS") is not a color either.
      for (let size = Math.min(words.length, 4); size >= 2; size -= 1) {
        for (let start = 0; start + size <= words.length; start += 1) {
          if (teams.has(words.slice(start, start + size).join(" "))) words.splice(start, size);
        }
      }
      return words;
    });
}

function readInsert(lines: string[], scanned: boolean): string {
  // On a scanned card an insert's name is a title, never a word in the bio ("a natural instinct"
  // is not Instinct). A sold title is one long line, and is read whole.
  const text = ` ${insertKey((scanned ? lines.filter((line) => !proseLine(line)) : lines).join(" "))} `;
  for (const item of POPULAR_INSERTS) {
    for (const name of [item.name, ...item.aliases]) {
      if (text.includes(` ${insertKey(name)} `)) return item.name;
    }
  }
  for (const name of SCAN_INSERTS) {
    if (text.includes(` ${insertKey(name)} `)) return name;
  }
  return "";
}

type TeamIndex = Map<string, { name: string; sport: string }>;
const teamCache = new WeakMap<readonly IndexedDirectoryPlayer[], { teams: TeamIndex; nicknames: Set<string> }>();

/** Every team in the directory, by its words, and each team's last word (Phillies, Giants, 76ers). */
function teamIndex(directory: readonly IndexedDirectoryPlayer[]) {
  const cached = teamCache.get(directory);
  if (cached) return cached;
  const teams: TeamIndex = new Map();
  const nicknames = new Set<string>();
  for (const player of directory) {
    if (!player.team) continue;
    const key = normInterest(player.team);
    if (!key) continue;
    if (!teams.has(key)) teams.set(key, { name: player.team, sport: player.sport });
    const last = key.split(" ").pop();
    if (last) nicknames.add(last);
  }
  const index = { teams, nicknames };
  teamCache.set(directory, index);
  return index;
}

function readTeam(lineWords: string[][], directory: readonly IndexedDirectoryPlayer[]): RawCardRead["team"] {
  const { teams } = teamIndex(directory);
  for (const words of lineWords) {
    // "PHILADELPHIA PHILLIES - 3B": the team can share a line with a position.
    for (let size = Math.min(words.length, 4); size >= 2; size -= 1) {
      for (let start = 0; start + size <= words.length; start += 1) {
        const team = teams.get(words.slice(start, start + size).join(" "));
        if (team) return team;
      }
    }
  }
  return null;
}

// Topps x Bob Ross is named by its own rule (printsBobRoss): "Bob" and "Ross" stay words a name can have.
const SET_WORDS = new Set(SETS.filter((name) => name !== BOB_ROSS_SET).flatMap((name) => normInterest(name).split(" ")));
const PARALLEL_WORD_SET = new Set(PARALLEL_WORDS.flatMap((label) => normInterest(label).split(" ")));

/** A word a card or a sold title prints that is never part of a person's name: set, color, rookie and maker words. */
export function cardWord(word: string): boolean {
  const key = word.toLowerCase();
  return NOT_NAME_WORDS.has(key) || SET_WORDS.has(key) || PARALLEL_WORD_SET.has(key) || BACK_WORDS.has(key);
}

/**
 * A stat table's header, never a person and never a set: "MAJ. LEA. TOTALS", "YR CLUB",
 * "YR CLUB G AB R", "YEAR School", "MAJOR LEAGUE BATTING RECORD".
 */
function statHeader(line: string): boolean {
  const key = normInterest(line);
  if (key === "maj lea totals" || key === "major league totals" || key === "year school") return true;
  return /^(?:yr|year) club\b/.test(key) || key.startsWith("major league ");
}

/** A big-league stat table's own words are on this side: only baseball prints them. */
export function printsStatHeader(lines: readonly string[]): boolean {
  return lines.some((line) => /^(?:maj lea|major league)\b/.test(normInterest(line)) && statHeader(line));
}

/** "CLUB" on a line of its own beside "YR": the same header read cell by cell, never Stadium Club. */
function clubColumn(lines: readonly string[], index: number): boolean {
  const key = (at: number) => normInterest(lines[at] ?? "").trim();
  return key(index) === "club" && [key(index - 1), key(index + 1)].some((beside) => /^(?:yr|year)$/.test(beside));
}

/** "CLEVELAND INDIANS", "MONTREAL EXPOS": a team, though nobody listed plays for it today. */
function otherTeam(words: readonly string[], nameWords: ReadonlySet<string>): boolean {
  const last = words[words.length - 1] ?? "";
  return OTHER_TEAMS.has(words.join(" ")) || (words.length >= 2 && OTHER_TEAM_WORDS.has(last) && !nameWords.has(last));
}

/** The name of someone on our list, wider list included, and nothing else. */
export function listedName(text: string, directory: readonly IndexedDirectoryPlayer[]): boolean {
  const { byCompact, moreByCompact } = directoryIndex(directory);
  const compact = compactNorm(normInterest(text));
  return byCompact.has(compact) || moreByCompact.has(compact);
}

/** Somebody on our list has this word in his name. */
export function nameWord(word: string, directory: readonly IndexedDirectoryPlayer[]): boolean {
  return normInterest(word).split(" ").every((part) => directoryIndex(directory).nameWords.has(part));
}

/** The whole line is an insert's name we know. */
export function exactPhrase(line: string): boolean {
  return CARD_PHRASES.has(normInterest(line).split(" ").filter(Boolean).join(" "));
}

/** An insert's name: a short line of words cards print and people don't have. */
export function phraseLine(line: string, directory: readonly IndexedDirectoryPlayer[]): boolean {
  const words = normInterest(line).split(" ").filter(Boolean);
  if (words.length < 2 || words.length > 3 || /\d/.test(line) || BACK_HEADING.test(line)) return false;
  const { nameWords } = directoryIndex(directory);
  // "KANSAS CITY CHIEFS", "OKLAHOMA CITY THUNDER": a team, whatever its words.
  const { teams, nicknames } = teamIndex(directory);
  if (teams.has(words.join(" ")) || nicknames.has(words[words.length - 1]) || otherTeam(words, nameWords) || schoolOnLine(line) || positionLine(line)) return false;
  return CARD_PHRASES.has(words.join(" ")) || words.some((word) => CARD_PHRASE_WORDS.has(word) && !nameWords.has(word));
}

/**
 * A line that can be a person's name: two or three words of letters, no digits, and nothing a card
 * prints that isn't a name (a position, a school, a team, or a set, color, rookie, maker or back word).
 */

export function readsAsNameLine(line: string, directory: readonly IndexedDirectoryPlayer[]): boolean {
  if (/\d/.test(line) || line.length > 32) return false;
  // "RUNNING BACK", "WIDE RECEIVER", "SS / 3B": where he plays, never who he is. Nor is a school.
  // "MAJ. LEA. TOTALS" is a stat line.
  if (positionLine(line) || schoolOnLine(line) || statHeader(line)) return false;
  // "LIGHT HEAVYWEIGHT" is a fighter's division. "No. GJ-CW" is a card #.
  // "SMA-PG" is one too: a whole name has a space in it.
  if (weightClassLine(line) || /^\W*no\s?\./i.test(line) || !/\S\s+\S/.test(line)) return false;
  const words = normInterest(line).split(" ").filter(Boolean);
  if (words.length < 2 || words.length > 3) return false;
  // "CUT SIGNATURES", "NIGHT MOVES": an insert's name. A word a listed player has is never held against a name.
  const { nameWords } = directoryIndex(directory);
  if (CARD_PHRASES.has(words.join(" ")) || words.some((word) => CARD_PHRASE_WORDS.has(word) && !nameWords.has(word))) return false;
  if (otherTeam(words, nameWords)) return false;
  if (!words.every((word) => /^[a-z]+$/.test(word) && word.length >= 2)) return false;
  const { teams, nicknames } = teamIndex(directory);
  if (teams.has(words.join(" ")) || nicknames.has(words[words.length - 1])) return false;
  // "DETROIT TIGERS AS", "CLEVELAND INDIANS DP": a team with a scrap after it.
  if (words.length === 3 && words[2].length <= 3 && !NAME_SUFFIXES.has(words[2]) && (nicknames.has(words[1]) || otherTeam(words.slice(0, 2), directoryIndex(directory).nameWords))) return false;
  return !words.some((word) => NOT_NAME_WORDS.has(word) || SET_WORDS.has(word) || PARALLEL_WORD_SET.has(word) || BACK_WORDS.has(word));
}

const sameTeam = (a: string, b: string) => normInterest(a) === normInterest(b);

const cityCache = new WeakMap<readonly IndexedDirectoryPlayer[], Set<string>>();

/** Every team's name without its last word or two: "los angeles", "new york", "san antonio", "golden state", "portland". */
function teamCities(directory: readonly IndexedDirectoryPlayer[]): Set<string> {
  let cities = cityCache.get(directory);
  if (!cities) {
    cities = new Set<string>();
    for (const name of [...teamIndex(directory).teams.keys(), ...CODED_TEAM_NAMES.map((team) => normInterest(team))]) {
      const words = name.split(" ").filter(Boolean);
      for (let size = 1; size < words.length; size += 1) cities.add(words.slice(0, size).join(" "));
    }
    cityCache.set(directory, cities);
  }
  return cities;
}

/**
 * A nameplate with its team glued on: "DARRYN PETERSON UTA", "UTA DARRYN PETERSON", "CAMERON
 * BOOZER GRIZZLIES". A team code, a nickname or a team's full name is never part of a person's name,
 * so it comes off the front or the end, and says which team (and sport) the card is. Only when:
 *   - what is left still reads as a name of two or three words;
 *   - the whole line is not itself a player we list (a real name that ends in a code-looking word stays whole);
 *   - and something backs the team: the card prints that team elsewhere (`hintTeams`), or what is
 *     left is exactly a player on our roster, in a sport that code or team belongs to. His own team
 *     first; a traded player's old team on our list still counts, the code being one of his sport's.
 * Null for any other line: nothing is taken off a name on a hunch.
 */
export function nameBesideTeam(
  line: string,
  directory: readonly IndexedDirectoryPlayer[],
  hintTeams: readonly string[] = [],
): { name: string; team: { name: string; sport: string } } | null {
  const tokens = line.trim().split(/\s+/).filter(Boolean);
  if (tokens.length < 3 || tokens.length > 6 || /\d/.test(line)) return null;
  // The whole line is someone we list: it is their name, whatever its last word looks like.
  if (findPlayers([line], directory).some((hit) => hit.score === 1 && hit.nameplate)) return null;
  const { teams, nicknames } = teamIndex(directory);
  // The line is a team and nothing else ("LOS ANGELES DODGERS"): there is no name on it.
  if (teams.has(normInterest(line)) || isCodedTeamName(line)) return null;
  const teamsNamed = (words: readonly string[]): { name: string; sport: string }[] => {
    if (words.length === 1) {
      const coded = teamsForCode(words[0]);
      if (coded.length > 0) return [...coded];
      const nickname = normInterest(words[0]);
      return nicknames.has(nickname) ? [...teams.entries()].filter(([key]) => key.split(" ").pop() === nickname).map(([, team]) => team) : [];
    }
    const team = teams.get(normInterest(words.join(" ")));
    return team ? [team] : [];
  };
  for (const size of [1, 2, 3]) {
    for (const lead of [false, true]) {
      const teamWords = lead ? tokens.slice(0, size) : tokens.slice(tokens.length - size);
      const rest = lead ? tokens.slice(size) : tokens.slice(0, tokens.length - size);
      if (rest.length < 2 || rest.length > 3) continue;
      const named = teamsNamed(teamWords);
      const name = rest.join(" ");
      if (named.length === 0 || !readsAsNameLine(name, directory)) continue;
      // What is left is never a team's city: "LOS ANGELES" off "LOS ANGELES DODGERS", "NEW YORK" off
      // "NEW YORK YANKEES" and "SAN ANTONIO" off "SAN ANTONIO SPURS" are where a team plays, not a person.
      if (teamCities(directory).has(normInterest(name))) continue;
      const hinted = named.find((team) => hintTeams.some((hint) => sameTeam(hint, team.name)));
      if (hinted) return { name, team: hinted };
      const listed = findPlayers([name], directory).find((hit) => hit.score === 1 && hit.nameplate && !hit.more);
      if (!listed) continue;
      const own = named.find((team) => listed.team && sameTeam(listed.team, team.name)) ?? named.find((team) => team.sport === listed.sport);
      if (own) return { name, team: own };
    }
  }
  return null;
}

/**
 * A nameplate: a short line that is only a person's name. Two or three words
 * of letters, no digits, and nothing a card prints that isn't a name (team,
 * set, color, rookie and maker words). Kept even when the directory doesn't
 * know the player, so a new prospect still reads as themselves.
 */
function readPrintedName(lines: string[], directory: readonly IndexedDirectoryPlayer[]): { name: string; anchored: boolean; weak: boolean } {
  const isTeam = (line: string) => Boolean(readTeam([normInterest(line).split(" ").filter(Boolean)], directory)) || Boolean(schoolOnLine(line));
  const { firstNames, nameWords } = directoryIndex(directory);
  const all: { line: string; index: number; person: boolean }[] = [];
  lines.forEach((line, index) => {
    if (readsAsNameLine(line, directory)) all.push({ line, index, person: firstNames.has(normInterest(line).split(" ").filter(Boolean)[0]) });
  });
  // A line that starts with a first name someone on our list has ("COLE TESTERWICK") is a person before
  // one that doesn't ("VELVET QUAZAR").
  const people = all.filter(({ person }) => person);
  const names = people.length > 0 ? people : all;
  // The header prints the name beside the position or the team: that line wins over any other.
  const backs = (line: string | undefined) =>
    Boolean(line) && (positionLine(line!) || weightClassLine(line!) || isTeam(line!) || otherTeam(normInterest(line!).split(" ").filter(Boolean), nameWords));
  // An insert's name can sit between the two: SEATTLE SEAHAWKS / COLOR BLAST / RUSSELL WILSON.
  const near = (index: number, step: 1 | -1) => (phraseLine(lines[index + step] ?? "", directory) && !backs(lines[index + step]) ? lines[index + step * 2] : lines[index + step]);
  const backed = ({ index }: { index: number }) => backs(near(index, -1)) || backs(near(index, 1));
  const beside = names.find(backed);
  const picked = beside ?? names[0];
  if (!picked) return { name: "", anchored: false, weak: false };
  // An insert's name can start like a person's ("ROCK OUT"). When the team backs another line and not
  // this one, which is the player isn't known, unless this one is somebody on our list.
  const others = people.length > 0 ? all.filter(({ person }) => !person) : [];
  const listed = listedName(picked.line, directory);
  if (!beside && !listed && others.some(backed)) return { name: "", anchored: false, weak: false };
  // No first name we know, and more than one line it could be: which is the player isn't known.
  if (people.length === 0 && new Set(all.map(({ line }) => normInterest(line))).size > 1) return { name: "", anchored: false, weak: false };
  const name = picked.line
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()
    .replace(/(^|[\s-])([a-z])/g, (_match, lead: string, letter: string) => `${lead}${letter.toUpperCase()}`);
  // Beside the team, an insert's name looks just like a name. Only a first name we know settles it there.
  return { name, anchored: Boolean(beside) && picked.person, weak: !picked.person || (!beside && !listed && others.length > 0) };
}

function readSide(lines: string[], lineWords: string[][], copyrightYear: string): RawCardRead["side"] {
  if (lines.length === 0) return "unknown";
  if (copyrightYear || lines.some((line) => /©|copyright|panini america|topps company/i.test(line))) {
    return "back";
  }
  const backWords = lineWords.flat().filter((word) => BACK_WORDS.has(word)).length;
  if (backWords >= 2 || lines.length > 12) return "back";
  return "front";
}

const POSITIONS = new Set(["SS", "C", "P", "LF", "CF", "RF", "DH", "OF", "IF", "1B", "2B", "3B", "RHP", "LHP", "SP", "RP"]);
/** Position words that are never a checklist prefix: "SS-38" is OCR's SS-3B, "INF-3B" a position line. */
const POSITION_ONLY = new Set(["SS", "C", "P", "LF", "CF", "RF", "DH", "OF", "IF", "INF", "UT", "UTL", "UTIL", "RHP", "LHP", "RP"]);
/** Every position a card prints beside a jersey number: "#17 | QB", "G-F #23". */
const JERSEY_POSITIONS = new Set([
  ...POSITIONS, "INF", "UT", "QB", "RB", "FB", "HB", "WR", "TE", "K", "LB", "ILB", "OLB", "MLB", "CB", "DB", "S", "FS", "DE", "DT",
  "DL", "OL", "OT", "OG", "EDGE", "PG", "SG", "SF", "PF", "G", "F", "LW", "RW", "D",
]);

/**
 * A code whose letters are a word from a bio or a stat line ("FOR-4",
 * "A-414", "JUNE-4"), or a position line ("SS-3B", "INF-3B", OCR's "SS-38").
 */
function wordCode(number: string): boolean {
  const prefix = /^([A-Z]+)\d?-/.exec(number)?.[1];
  if (prefix && NOT_CODE_PREFIX.has(prefix)) return true;
  const [left, right] = number.split("-");
  if (POSITIONS.has(left ?? "") && POSITIONS.has(right ?? "")) return true;
  // A base (1B, 2B, 3B) after the hyphen, or a position word in front, is where he plays.
  return /^[1-3]B$/.test(right ?? "") || POSITION_ONLY.has(left ?? "");
}

/** "#1 OVERALL PICK", "NO. 1 PROSPECT", "#3 SEED": a rank, never the card #. */
const RANK_AFTER =
  /^\s*(?:overall|pick|draft|prospect|seed|ranked|rank|recruit|player|scorer|choice|selection|seller|team|in\b|on\b|among|all[\s-]time)/i;
/**
 * "the No. 1 recruit", "wore #12 at Duke", "his No. 3 jersey": a # inside a bio sentence. On a scanned
 * card, a word like these just before it, or a lowercase word right after it, makes it bio text.
 */
const SENTENCE_BEFORE = /\b(?:the|a|an|his|her|their|its|was|is|as|at|of|and|wore|wears|wearing|became|named|ranked|finished|no)\s*$/i;
const SENTENCE_AFTER = /^\s+[a-z]{2,}/;

/**
 * A draft line on a scanned card: "DRAFTED: JAZZ #1, 2026", "ROUND 1, PICK #4", "#1 OVERALL",
 * "DRAFTED: BUFFALO (2) 2022". Its # is where he was picked, on either side of the word, never the
 * card #. "DRAFT PICKS" is a set's name, not a draft line.
 */
const DRAFT_PICKS_SET = /\bdraft\s+picks\b/i;
/** A draft word before the #, with no other # in between: "DRAFTED: JAZZ #1", "ROUND 1, PICK #4", "1ST ROUND (#1)". */
const DRAFT_WORD_BEFORE = /\b(?:drafted|draft\s*:|draft|pick|round|overall)\b[^#]*$/i;
/** A draft word right after the #: "#32 OVERALL", "#4 PICK". */
const DRAFT_WORD_AFTER = /^\s*[,)]?\s*(?:overall|pick|round|in\s+the\s+draft)\b/i;

/**
 * The pick and its draft year, then nothing, or the next vitals label: "#1, 2026", "#1-2026",
 * "#1, 2026 ACQUIRED: VIA DRAFT" (the line as 2026-27 Topps prints it). A card # is never followed
 * by a year alone; a year and a product ("#12 2024 PANINI - PRIZM") is not this.
 */
const DRAFT_YEAR_AFTER = /^\s*[,\-–—]?\s*(?:19|20)\d{2}\s*(?:[.)]?\s*$|\s+(?:acq\w*\b|[a-z]{3,}\s*:))/i;
/**
 * A draft label that stops before its pick and year ("DRAFTED:", "DRAFT: 76ERS"): they wrapped to
 * the next line. Only the label ("DRAFTED", or "DRAFT:"): "2023 BOWMAN DRAFT" is a set's name.
 */
const DRAFT_LINE_OPEN = /(?:\bdrafted\b|\bdraft\s*:)(?![^#]*\b(?:19|20)\d{2}\b)[^#]*$/i;
/** A pick is printed "#1", never "No. 1", and is a plain number. */
const PICK_SHAPE = /^#\s*\d{1,3}$/;

/**
 * This # is where he was picked: the # beside a draft word, on either side of it. Only that #:
 * "NO. 27 AARON JUDGE #32 OVERALL" still reads card # 27.
 *
 * Vision can split the draft line, or misread its first word: "DRAFTED:" on one line and
 * "76ERS #1, 2026" on the next, or "ORAFTED: 76ERS #1, 2026". So a "#1" with only a year after it,
 * or one on the line right under a draft line that stopped short, is the pick too.
 */
function draftNumber(line: string, before: string, after: string, matched = "", previous = ""): boolean {
  if (DRAFT_PICKS_SET.test(line)) return false;
  if (DRAFT_WORD_BEFORE.test(before) || DRAFT_WORD_AFTER.test(after)) return true;
  // "#1-2026" reads as one token: the pick, a hyphen and the year.
  const hyphenYear = /^#\s*\d{1,3}-(?:19|20)\d{2}$/.test(matched.trim()) && /^\s*[.)]?\s*$/.test(after);
  if (hyphenYear) return true;
  if (!PICK_SHAPE.test(matched.trim())) return false;
  return DRAFT_YEAR_AFTER.test(after) || (DRAFT_LINE_OPEN.test(previous) && !DRAFT_PICKS_SET.test(previous));
}

/** "#T-90": a draft pick shared by two players. A real T- code (Triumvirates T-4) prints no #. */
const TIED_PICK = /#\s*T\s?[-–—‐]\s?\d{1,3}\b/gi;
/** "RED SOX T-90": the same pick with its # unread, right after the team that made it. */
const TIED_PICK_AFTER_TEAM = /^(.*\S)\s+T\s?[-–—‐]\s?\d{1,3}\b/i;

/** A scanned side's lines with the tied picks taken out: where he was drafted is never the card #. */
function withoutTiedPicks(lines: string[], directory: readonly IndexedDirectoryPlayer[]): string[] {
  const { nicknames } = teamIndex(directory);
  return lines.map((line) => {
    const text = line.replace(TIED_PICK, " ");
    const before = TIED_PICK_AFTER_TEAM.exec(text)?.[1];
    return before && nicknames.has(normInterest(before).split(" ").pop() ?? "") ? text.replace(TIED_PICK_AFTER_TEAM, "$1") : text;
  });
}

/** "#17 | QB", "QB #17", "#23 G-F": a jersey number beside a position, never the card #. */
function jerseyLine(line: string, matched: string): boolean {
  const rest = line.replace(matched, " ").split(/[\s|/,·•-]+/).filter(Boolean);
  return rest.length > 0 && rest.length <= 3 && rest.every((word) => JERSEY_POSITIONS.has(word.toUpperCase()));
}

/** Auto and relic checklists number with letters: CPA-KG, BCPA-MC, RA-JW. */
const LETTER_CODE = /\b(CPA|BCPA|BPA|CDA|BDA|CRA|RPA|RA|FSA)\s?[-–—‐]\s?([A-Z]{2,4})\b/;
/** A known checklist code printed with no hyphen, alone on its line: US1, USC150. H48 and HC48 are Holiday only, decided later. */
const BARE_CODE_LINE = /^(US|USC|BCP|BP|BDC|BD|HMT|T)(\d{1,4})$/;
/** Digits and letters, a hyphen, letters, alone on its line: 81CRA-LP. */
const MIXED_CODE_LINE = /^(\d{2}[A-Z]{2,6})-([A-Z]{2,4})$/;
/** A card # printed alone on a line with no # in front, the way Topps backs print it. */
const LONE_NUMBER_LINE = /^\d{1,4}$/;
/**
 * Falling binary digits behind a card's art (2026-27 Topps Rookie Code) read as "0110", "010": only
 * 0s and 1s with a leading 0. A printed card # never starts with 0, so these are never one.
 */
const BINARY_ART = /^0[01]{2,}$/;

/**
 * The printed card #: "#280" or "NO. 280" first, then a code like BP-27. A
 * SKU (CMPO73107) and a word code from the bio (FOR-4, A-414, JUNE-4) are
 * skipped and the search goes on. Of the codes left, a known checklist prefix
 * (BP, INS, BCP, US, TC, SP) wins. On a scanned card, a sentence-length line
 * is a bio and never holds the card #. Nothing left: the number stays open.
 */
function readCardNumber(
  lines: string[],
  scanned: boolean,
  side?: "front" | "back",
  /** True for a line that names a team. A lone number beside one is a jersey or an age. */
  teamLine: (line: string) => boolean = () => false,
): string {
  const usable = (line: string) => !(scanned && proseLine(line));
  for (const [index, line] of lines.entries()) {
    if (!usable(line)) continue;
    for (const match of line.matchAll(CARD_NUMBER)) {
      // Where he was drafted ("DRAFTED: JAZZ #1, 2026") is never the card #.
      if (scanned && draftNumber(line, line.slice(0, match.index ?? 0), line.slice((match.index ?? 0) + match[0].length), match[0], lines[index - 1] ?? "")) continue;
      const number = match[1].toUpperCase();
      if (looksLikeCatalogSku(number) || wordCode(number)) continue;
      // A rank ("#1 OVERALL PICK") is not the card #, on a card or in a sold title.
      const after = line.slice((match.index ?? 0) + match[0].length);
      if (RANK_AFTER.test(after)) continue;
      // On a scanned card, a # inside a sentence is the bio's ("the No. 1 recruit"), never the card #.
      if (scanned && (SENTENCE_BEFORE.test(line.slice(0, match.index ?? 0)) || SENTENCE_AFTER.test(after))) continue;
      // On a scanned card, neither is a jersey number beside a position ("#17 | QB").
      if (scanned && jerseyLine(line, match[0])) continue;
      return number;
    }
  }
  const codes: string[] = [];
  for (const line of lines) {
    if (MAKER_LINE.test(line) || !usable(line)) continue;
    // OCR often reads the hyphen as an en or em dash, or puts a space beside it: BP–27, BP - 27.
    for (const match of line.toUpperCase().matchAll(CODE_NUMBER)) {
      const number = `${match[1]}-${match[2]}`;
      if (!looksLikeCatalogSku(number) && !wordCode(number)) codes.push(number);
    }
  }
  // OCR can run the code into the bio's first line or the legal line: "RC-3 Cameron Boozer came…",
  // "RC-3 © 2026 THE TOPPS COMPANY". Only at the edge of such a line, and printed in capitals.
  if (codes.length === 0 && scanned) {
    for (const line of lines) {
      if (!MAKER_LINE.test(line) && usable(line)) continue;
      const edge = EDGE_CODE_START.exec(line.trim()) ?? (MAKER_LINE.test(line) ? EDGE_CODE_END.exec(line.trim()) : null);
      if (!edge) continue;
      const number = `${edge[1]}-${edge[2]}`;
      if (!looksLikeCatalogSku(number) && !wordCode(number)) codes.push(number);
    }
  }
  // 81CRA-LP: digits, letters, a hyphen, the player's initials. The whole line, the way that back prints it.
  for (const line of lines) {
    if (MAKER_LINE.test(line) || !usable(line)) continue;
    const mixed = MIXED_CODE_LINE.exec(line.trim().toUpperCase());
    if (mixed) codes.unshift(`${mixed[1]}-${mixed[2]}`);
  }
  const code = codes.find((number) => KNOWN_CODE_PREFIX.has(/^([A-Z]+)/.exec(number)?.[1] ?? "")) ?? codes[0] ?? "";
  if (code || side !== "back") return code;
  // The back of a scanned card, with no "#" and no hyphen code. Three more shapes a back prints:
  for (const line of lines) {
    if (MAKER_LINE.test(line) || !usable(line)) continue;
    const letters = LETTER_CODE.exec(line.toUpperCase());
    if (letters) return `${letters[1]}-${letters[2]}`;
  }
  for (const line of lines) {
    const bare = BARE_CODE_LINE.exec(line.toUpperCase().trim());
    if (bare) return `${bare[1]}${bare[2]}`;
  }
  // A number alone on a line at the top or the bottom of the back (the bottom when the card was
  // upside down), and the only lone number on the whole back. A stat table read cell by cell has many.
  // Only a Topps-made back prints its card # this way (Topps, Bowman): Panini prints "No.", so a lone
  // number there is a jersey. And never beside a position or team line, where it is a jersey or an age.
  const toppsMade = lines.some((item) => TOPPS_MADE.test(item)) && !lines.some((item) => OTHER_MAKER.test(item));
  if (!toppsMade) return "";
  const lone = lines
    .map((line, index) => ({ line: line.trim(), index }))
    .filter((item) => LONE_NUMBER_LINE.test(item.line) && !BINARY_ART.test(item.line));
  if (lone.length !== 1) return "";
  const { line, index } = lone[0];
  const edge = index <= 1 || index >= lines.length - 2;
  const year = /^(?:19|20)\d{2}$/.test(line);
  const beside = [lines[index - 1], lines[index + 1]].filter((item): item is string => Boolean(item));
  if (beside.some((item) => positionLine(item) || teamLine(item))) return "";
  return edge && !year && Number(line) > 0 ? String(Number(line)) : "";
}

/** A capitals code at the start of a line ("RC-3 Cameron…"), or at its end ("… TOPPS COMPANY RC-3"). */
const EDGE_CODE_START = /^([A-Z]{1,5}\d?)\s?[-–—‐]\s?(\d{1,4})(?![\dA-Za-z])/;
const EDGE_CODE_END = /(?<![A-Za-z])([A-Z]{1,5}\d?)\s?[-–—‐]\s?(\d{1,4})\s*$/;

/** "RC 3", "RC3", "HS 22": letters and a number, the hyphen lost. The whole line, printed in capitals. */
const LOOSE_CODE_LINE = /^([A-Z]{2,4})\s?(\d{1,3})$/;
const LETTERS_LINE = /^[A-Z]{2,4}$/;

/**
 * Codes too loosely read to be the card # on their own (see RawCardRead.codeHints): the hyphen lost,
 * the letters and the number on lines of their own, or any hyphen code anywhere on the side.
 * Never a word, a position or a league mark.
 */
function readCodeHints(lines: readonly string[]): string[] {
  const hints: string[] = [];
  const add = (letters: string, digits: string) => {
    const code = `${letters}-${Number(digits)}`;
    if (NOT_CODE_PREFIX.has(letters) || JERSEY_POSITIONS.has(letters) || /^(?:NBA|NFL|MLB|NHL|USA|INC|LLC|LTD)$/.test(letters)) return;
    if (looksLikeCatalogSku(code) || wordCode(code) || Number(digits) === 0) return;
    if (!hints.includes(code)) hints.push(code);
  };
  const trimmed = lines.map((line) => line.trim());
  for (const line of trimmed) {
    const holiday = /^(HC|H)(\d{1,4})$/i.exec(line);
    if (!holiday) continue;
    const code = `${holiday[1].toUpperCase()}${holiday[2]}`;
    if (!hints.includes(code)) hints.push(code);
  }
  trimmed.forEach((line, index) => {
    const loose = LOOSE_CODE_LINE.exec(line);
    if (loose) add(loose[1], loose[2]);
    if (LETTERS_LINE.test(line)) {
      for (const beside of [trimmed[index + 1], trimmed[index - 1]]) {
        if (beside && /^\d{1,3}$/.test(beside)) add(line, beside);
      }
    }
    for (const match of line.matchAll(CODE_NUMBER)) {
      if (match[1] === match[1].toUpperCase()) add(match[1], /^\d+/.exec(match[2])?.[0] ?? "");
    }
  });
  return hints;
}

/** A code alone on its line, in capitals: letters or digits, a hyphen, letters or digits. */
const CODE_LINE = /^([A-Z0-9]{1,6})\s?[-–—‐]\s?([A-Z0-9]{1,5})$/;
/** The same after "No." or "#", with nothing else on the line. */
const NUMBERED_CODE_LINE = /^(?:NO\.?|No\.?|#)\s*([A-Z0-9]{1,6})\s?[-–—‐]\s?([A-Z0-9]{1,5})$/;

/** The codes a back prints where its card # goes. Never trusted here: the matcher checks each one. */
function readPrintedCodes(lines: readonly string[]): PrintedCode[] {
  const out: PrintedCode[] = [];
  lines.forEach((line, index) => {
    const text = line.trim();
    const numbered = NUMBERED_CODE_LINE.exec(text);
    const match = numbered ?? CODE_LINE.exec(text);
    if (!match || !/[A-Z]/.test(match[1])) return;
    const code = `${match[1]}-${match[2]}`;
    const placed = Boolean(numbered) || index <= 1 || index >= lines.length - 2;
    const seen = out.find((item) => item.code === code);
    if (seen) seen.placed ||= placed;
    else out.push({ code, placed });
  });
  return out;
}

/** Two halves of an everyday word, not a code: "DIE-CUT", "TIP-OFF", "ALL-PRO". */
const HYPHEN_WORD_HALF = new Set([
  "DIE", "CUT", "TIP", "PLAY", "PRE", "MID", "NON", "SEMI", "PRO", "HALL", "HIGH", "LOW", "BIG", "HOME", "HAND", "RED", "HOT", "RE", "CO",
  "MAN", "MVP", "ACC", "SEC", "NBA", "NFL", "MLB", "NHL", "USA", "STAR", "TEAM", "GAME", "TIME", "YARD", "FOOT", "INCH", "POINT", "BALL",
  "PAC", "TEN", "NCAA", "WNBA", "FIBA", "UEFA", "FIFA", "NIL", "NIT",
]);

/** The code reads like a word with a hyphen or a position line, not like a card #. */
export function readsAsWord(code: string): boolean {
  return wordCode(code) || code.split("-").some((half) => HYPHEN_WORD_HALF.has(half) || NOT_CODE_PREFIX.has(half));
}

const TOPPS_MADE = /\b(?:topps|bowman)\b/i;
const OTHER_MAKER = /\bpanini\b|\bupper\s+deck\b|\bleaf\b|\bdonruss\b/i;
/** Words a position line is made of: "QUARTERBACK", "SECOND BASE", "RHP", "SS / 3B". */
const POSITION_WORDS = new Set([
  "QUARTERBACK", "RUNNING", "BACK", "WIDE", "RECEIVER", "TIGHT", "END", "KICKER", "PUNTER", "LINEBACKER", "CORNERBACK",
  "SAFETY", "DEFENSIVE", "OFFENSIVE", "TACKLE", "LINEMAN", "PITCHER", "CATCHER", "SHORTSTOP", "OUTFIELD", "OUTFIELDER",
  "INFIELD", "INFIELDER", "FIRST", "SECOND", "THIRD", "BASE", "BASEMAN", "DESIGNATED", "HITTER", "STARTING", "RELIEF",
  "GUARD", "FORWARD", "CENTER", "POINT", "SHOOTING", "SMALL", "POWER", "WING", "LEFT", "RIGHT", "DEFENSEMAN", "DEFENSE",
  "GOALIE", "GOALTENDER", "UTILITY",
]);

function positionLine(line: string): boolean {
  const words = line.toUpperCase().split(/[\s|/,·•-]+/).filter(Boolean);
  return words.length > 0 && words.length <= 4 && words.every((word) => POSITION_WORDS.has(word) || JERSEY_POSITIONS.has(word));
}

/** "BILLS - RB", "COWBOYS | QB": a team's nickname, then where he plays. Returns the position part, or "". */
function nicknamePosition(line: string, directory: readonly IndexedDirectoryPlayer[]): string {
  const words = line.toUpperCase().split(/[\s|/,·•-]+/).filter(Boolean);
  if (words.length < 2 || words.length > 4) return "";
  const { nicknames } = teamIndex(directory);
  if (!nicknames.has(words[0].toLowerCase())) return "";
  const rest = words.slice(1).join(" ");
  return positionLine(rest) ? rest : "";
}

/** League and players' union marks, read off the logos: the sport, whatever else is on the card. */
const LEAGUE_SPORT: [RegExp, string][] = [
  [/\b(?:NFL|NFLPA)\b/, "Football"],
  [/\b(?:MLB|MLBPA)\b/, "Baseball"],
  [/\b(?:NBA|NBPA|WNBA|WNBPA)\b/, "Basketball"],
  [/\b(?:NHL|NHLPA)\b/, "Hockey"],
];

/** The sport a position names. Only positions one sport uses: "CENTER" and "GUARD" say nothing. */
const POSITION_SPORT: [RegExp, string][] = [
  [/\b(?:QUARTERBACK|RUNNING\s+BACK|WIDE\s+RECEIVER|TIGHT\s+END|LINEBACKER|CORNERBACK|DEFENSIVE\s+(?:END|BACK|TACKLE|LINEMAN)|OFFENSIVE\s+(?:TACKLE|LINEMAN)|QB|RB|WR|TE|LB|CB|EDGE)\b/i, "Football"],
  [/\b(?:PITCHER|CATCHER|SHORTSTOP|OUTFIELD(?:ER)?|INFIELD(?:ER)?|(?:FIRST|SECOND|THIRD)\s+BASE(?:MAN)?|DESIGNATED\s+HITTER|RHP|LHP|SS|1B|2B|3B|OF|INF)\b/i, "Baseball"],
  [/\b(?:POINT\s+GUARD|SHOOTING\s+GUARD|SMALL\s+FORWARD|POWER\s+FORWARD|PG|SG|SF|PF)\b/i, "Basketball"],
  [/\b(?:DEFENSEMAN|GOALIE|GOALTENDER|LEFT\s+WING|RIGHT\s+WING|LW|RW)\b/i, "Hockey"],
];
const SPORT_WORD = /\b(FOOTBALL|BASEBALL|BASKETBALL|HOCKEY)\b/i;

/** The sport a position line gives, else the sport the product line names ("... INCEPTION FOOTBALL"). */
function readSportHint(lines: string[], directory: readonly IndexedDirectoryPlayer[], scanned: boolean): string {
  for (const line of lines) {
    const position = positionLine(line) ? line : nicknamePosition(line, directory);
    if (!position) continue;
    for (const [pattern, sport] of POSITION_SPORT) if (pattern.test(position)) return sport;
  }
  // A league mark: on a card, a short line of its own (the logo), never a word in the bio.
  const marks = new Set<string>();
  for (const line of lines) {
    if (scanned && proseLine(line)) continue;
    for (const [pattern, sport] of LEAGUE_SPORT) if (pattern.test(line.toUpperCase())) marks.add(sport);
  }
  if (marks.size === 1) return [...marks][0];
  for (const line of lines) {
    // A product line, not a bio ("played football and baseball in high school").
    if (!/\b(?:topps|panini|bowman|upper\s+deck|leaf)\b/i.test(line)) continue;
    const word = SPORT_WORD.exec(line)?.[1];
    if (word) return word[0].toUpperCase() + word.slice(1).toLowerCase();
  }
  return "";
}

/**
 * A school line, but never a pro team's city ("HOUSTON TEXANS"). `inHeader`: it sits beside the
 * name or the position line, where a card prints its team. A school alone in a stat table
 * ("GEORGIA" as a college season's row) is not the card's team.
 */
function readSchool(lines: string[], directory: readonly IndexedDirectoryPlayer[], nameLines: ReadonlySet<string>): { school: string; inHeader: boolean } {
  let found = "";
  for (const [index, line] of lines.entries()) {
    const school = schoolOnLine(line);
    if (!school) continue;
    if (readTeam([normInterest(line).split(" ").filter(Boolean)], directory)) continue;
    found ||= school;
    const beside = [lines[index - 1], lines[index + 1]].filter((item): item is string => Boolean(item));
    if (beside.some((item) => positionLine(item) || nameLines.has(item.trim().toLowerCase()))) return { school, inHeader: true };
  }
  return { school: found, inHeader: false };
}

/** Positions only baseball prints. */
const BASEBALL_POSITION =
  /\b(?:PITCHER|CATCHER|SHORTSTOP|OUTFIELD(?:ER)?|INFIELD(?:ER)?|(?:FIRST|SECOND|THIRD)\s+BASE(?:MAN)?|DESIGNATED\s+HITTER|RHP|LHP|SS|1B|2B|3B|OF|INF|LF|CF|RF|DH|UTIL)\b/i;

const baseballNicknameCache = new WeakMap<readonly IndexedDirectoryPlayer[], Set<string>>();
/** MLB nicknames from the directory's baseball teams: rangers, phillies, red sox (as "sox"). */
function baseballNicknames(directory: readonly IndexedDirectoryPlayer[]): Set<string> {
  const cached = baseballNicknameCache.get(directory);
  if (cached) return cached;
  const names = new Set<string>();
  for (const player of directory) {
    if (player.sport !== "Baseball" || !player.team) continue;
    const last = normInterest(player.team).split(" ").pop();
    if (last) names.add(last);
  }
  baseballNicknameCache.set(directory, names);
  return names;
}

/** Any sign on this side that the card is a baseball card. */
function readBaseballSign(lines: string[], read: RawCardRead, directory: readonly IndexedDirectoryPlayer[]): boolean {
  if (read.sportHint === "Baseball" || read.team?.sport === "Baseball") return true;
  const nicknames = baseballNicknames(directory);
  return lines.some((line) => {
    if (positionLine(line) && BASEBALL_POSITION.test(line)) return true;
    // A line that is only a team's nickname, or a city and its nickname: "RANGERS", "TEXAS RANGERS".
    const words = normInterest(line).split(" ").filter(Boolean);
    return words.length >= 1 && words.length <= 3 && !/\d/.test(line) && nicknames.has(words[words.length - 1]);
  });
}

/** Letters, a hyphen, letters, on a short line: an autograph or relic checklist code (RAV-ML). */
const ANY_LETTER_CODE = /\b([A-Z]{2,5})\s?[-–—‐]\s?([A-Z]{2,4})\b/g;

function readLetterCodes(lines: string[], scanned: boolean, directory: readonly IndexedDirectoryPlayer[]): string[] {
  const codes: string[] = [];
  for (const line of lines) {
    if (MAKER_LINE.test(line) || (scanned && proseLine(line)) || line.split(/\s+/).length > 3 || positionLine(line)) continue;
    // "BILLS - RB" is the team and the position, never a checklist code.
    if (nicknamePosition(line, directory)) continue;
    for (const match of line.toUpperCase().matchAll(ANY_LETTER_CODE)) {
      if (NOT_CODE_PREFIX.has(match[1]) || NOT_CODE_PREFIX.has(match[2])) continue;
      const code = `${match[1]}-${match[2]}`;
      if (!wordCode(code) && !codes.includes(code)) codes.push(code);
    }
  }
  return codes;
}

/** Checklist prefixes that are autographs: CPA-AM, BCPA-MC, RA-JW, RAV-ML. */
export const AUTO_CODE_PREFIX = /^(?:CPA|BCPA|BPA|CDA|BDA|CRA|RPA|RA|RAV|FSA|BSA|RDA|IA|IAV)$/;
/** The card says it is signed, in full: AUTOGRAPH, AUTOGRAPHS, AUTOGRAPHED, CERTIFIED AUTOGRAPH. */
const AUTOGRAPH_WORDS = /\bAUTOGRAPH(?:S|ED)?\b/i;
/** "AUTO" as its own word, never part of a hyphenated one ("auto-pilot"). */
const AUTO_WORD = /(?<![\w-])AUTO(?![\w-])/i;

/** The signed-card notices: legal text, never the set. */
const AUTOGRAPH_NOTICE = /\bcertified\s+autograph\s+issue\b|\bguarantees?\s+the\s+authenticity\b/i;
/** "TOPPS CERTIFIED AUTOGRAPH ISSUE" glued or cut off ("AUTOGRAPHISSUE", "AUTO"), as it reads up a card's edge. */
const CUT_AUTOGRAPH_NOTICE = /^\W*topps\s+certified(?:\s+aut\S*(?:\s+\S{1,6})?)?\W*$/i;
/** The Bowman logo alone on its line, whole or with its first or last letter unread. */
const BOWMAN_LOGO_LINE = /^\W*(?:bowman|bowma|owman)\W*$/i;

/** The signed-card notice on a card that prints the Bowman logo: it names Topps, and the card is not a Topps card. */
export function bowmanNotice(lines: readonly string[]): (line: string) => boolean {
  const bowman = lines.some((line) => BOWMAN_LOGO_LINE.test(line));
  return (line) => bowman && (AUTOGRAPH_NOTICE.test(line) || CUT_AUTOGRAPH_NOTICE.test(line));
}

/** "FACSIMILE AUTOGRAPH", "FACSIMILE AUTO", "FACSIMILE SIGNATURE": a signature printed on the card, not signed by hand. */
const PRINTED_SIGNATURE = /\bFACSIMILE\s+(?:SIGNATURES?|AUTOGRAPH(?:S|ED)?|AUTOS?)\b/gi;
/** The signature word of a printed signature whose FACSIMILE ended the line before. */
const WRAPPED_PRINTED_SIGNATURE = /^\W*(?:SIGNATURES?|AUTOGRAPH(?:S|ED)?|AUTOS?)\b/i;

/**
 * AUTOGRAPH in any form, or "AUTO" alone on a short line that isn't a bio sentence. Never the
 * word right after FACSIMILE (on the same line, or wrapped from the line before): that signature
 * is printed on. A signed card says AUTOGRAPH somewhere else too, and that still counts.
 */
function saysAuto(line: string, before = ""): boolean {
  let text = line.replace(PRINTED_SIGNATURE, " ");
  if (/\bFACSIMILE\W*$/i.test(before)) text = text.replace(WRAPPED_PRINTED_SIGNATURE, " ");
  if (AUTOGRAPH_WORDS.test(text)) return true;
  return AUTO_WORD.test(text) && !proseLine(line);
}

/** Letters only, four words at most: a title or label line, never a sentence, a stat row or legal text. */
const TITLE_LINE = /^[A-Z'&-]+(?:\s+[A-Z'&-]+){0,3}$/i;
/** "PRIZM SIGNATURES", "LEGACY SIGNATURES": a signed insert's own name. */
const SIGNATURES_WORD = /\bSIGNATURES\b/i;
/** "SIGNED" alone, or a title that ends in SIGNATURE ("ROOKIE SIGNATURE"), with or without CARD. */
const SIGNED_TITLE = /^(?:SIGNED|(?:[A-Z'&-]+\s+){0,2}SIGNATURE)(?:\s+CARDS?)?$/i;
const FACSIMILE = /\bFACSIMILE\b/i;

/**
 * The card prints SIGNATURES, SIGNATURE or SIGNED as its own title line: a signed card, the same as
 * AUTOGRAPHS. Whole words on a short line of letters only, so never a bio or legal sentence.
 * "SIGNATURE SERIES" and the like, where the word is not the title's last, stay as they were, and
 * so does a lone SIGNED or SIGNATURE under a sentence (the end of a wrapped bio). A facsimile
 * signature is printed on the card, not signed: never counted here.
 */
export function saysSignedTitle(line: string, before = ""): boolean {
  const text = line.trim();
  if (!TITLE_LINE.test(text) || FACSIMILE.test(text) || /\bFACSIMILE\W*$/i.test(before)) return false;
  if (SIGNATURES_WORD.test(text)) return true;
  return SIGNED_TITLE.test(text) && !proseLine(before);
}

/** Legal and maker text around an autograph, never the subset's name. */
const NOT_SUBSET = /certified|issue|topps|panini|bowman|upper\s+deck|leaf|congratulations|guarantee|witness|authentic|©|\d/i;
const SUBSET_LINE = /^((?:[A-Z']+\s+){0,3}(?:AUTOGRAPHS?|SIGNATURES?|RELICS?|VARIATIONS?)(?:\s+(?:VARIATIONS?|RELICS?|PATCH(?:ES)?|BOOK))*)(?:\s+CARDS?)?$/i;

/** "ROOKIE AUTOGRAPH VARIATIONS CARD" names the subset: Rookie Autograph Variations. Two words or more. */
function readSubset(lines: string[]): string {
  for (const line of lines) {
    if (NOT_SUBSET.test(line)) continue;
    const name = SUBSET_LINE.exec(line.trim())?.[1];
    if (!name || name.trim().split(/\s+/).length < 2) continue;
    return name
      .toLowerCase()
      .replace(/\s+/g, " ")
      .trim()
      .replace(/(^|\s)([a-z])/g, (_match, lead: string, letter: string) => `${lead}${letter.toUpperCase()}`);
  }
  return "";
}

export function readRawCardText(
  lines: readonly string[],
  directory: readonly IndexedDirectoryPlayer[],
  options: { side?: "front" | "back" } = {},
): RawCardRead {
  const read = emptyRead();
  const clean = cleanLines(lines);
  read.lines = clean;
  if (clean.length === 0) return read;

  // The Bowman logo with its first or last letter unread, alone on its line, is still that logo.
  const lineWords = clean.map((line) => normInterest(line).split(" ").filter(Boolean)).map((line) => (line.length === 1 && /^(?:bowma|owman)$/.test(line[0]) ? ["bowman"] : line));
  // The back's maker lines name the company, not the set, and their year is the © year.
  // "TOPPS CERTIFIED AUTOGRAPH ISSUE" and "Topps guarantees the authenticity of the autograph(s)" say
  // the card is signed and who vouches for it: every signed Topps or Bowman card prints them.
  const onBowman = bowmanNotice(clean);
  const maker = (line: string) => MAKER_LINE.test(line) || AUTOGRAPH_NOTICE.test(line) || onBowman(line) || (options.side === "back" && MAKER_ONLY_LINE.test(line));
  const printed = clean.filter((line) => !maker(line));

  // A scanned nameplate with its team glued on ("DARRYN PETERSON UTA") is read as the name alone.
  const sideTeam = readTeam(lineWords, directory);
  const glued = options.side ? clean.map((line) => nameBesideTeam(line, directory, sideTeam ? [sideTeam.name] : [])) : [];
  // "FAVORITE PLAYER:" and the name under it: neither is the player on the card. Nor is the one in
  // an insert's own name ("JACKIE ROBINSON DAY").
  const nameLinesRead = clean.map((line, index) => ((options.side === "back" && (FAVORITE_LABEL.test(line) || FAVORITE_LABEL.test(clean[index - 1] ?? ""))) || exactPhrase(line) ? "" : (glued[index]?.name ?? line)));
  read.players = findPlayers(nameLinesRead, directory);
  const printedName = readPrintedName(nameLinesRead, directory);
  read.printedName = printedName.name;
  read.printedNameAnchored = printedName.anchored;
  if (printedName.weak) read.printedNameWeak = true;
  if (!read.printedName) {
    const phrases = clean.filter((line) => phraseLine(line, directory));
    if (phrases.length > 0) read.phrases = phrases;
    // "THOMPSON-ROBINSON" alone on its line is half a name.
    if (phrases.length > 0 || nameLinesRead.some((line) => weightClassLine(line) || readsAsNameLine(line.replace(/-/g, " "), directory))) read.nameUnclear = true;
  }
  // A wider-list name only confirms the name this side printed: the same line the card would have
  // been read by without it. Any other line that happens to be a listed name is not the player.
  const printedKey = compactNorm(normInterest(read.printedName));
  read.players = read.players.filter((hit) => !hit.more || (Boolean(printedKey) && compactNorm(normInterest(hit.name)) === printedKey));
  // The team line the side prints, else the team taken off the nameplate: either gives the sport.
  read.team = sideTeam ?? glued.find(Boolean)?.team ?? null;
  read.yearLabel = readYear(printed);
  read.copyrightYear =
    clean.map((line) => COPYRIGHT.exec(line)?.[1] ?? "").find(Boolean) ??
    "";
  if (!read.copyrightYear && options.side === "back") {
    read.copyrightYear = clean.filter((line) => MAKER_ONLY_LINE.test(line)).map((line) => MAKER_YEAR.exec(line)?.[1] ?? "").find(Boolean) ?? "";
  }
  if (!read.copyrightYear) read.copyrightYear = clean.map((line) => COPYRIGHT_LATE.exec(line)?.[1] ?? "").find(Boolean) ?? "";
  const teamLine = (line: string) => Boolean(readTeam([normInterest(line).split(" ").filter(Boolean)], directory));
  const codeLines = options.side ? withoutTiedPicks(clean, directory) : clean;
  read.cardNumber = readCardNumber(codeLines, Boolean(options.side), options.side, teamLine);
  const nameLines = new Set<string>([read.printedName.toLowerCase(), ...read.players.filter((hit) => hit.nameplate).map((hit) => hit.line.trim().toLowerCase())].filter(Boolean));
  const school = readSchool(clean, directory, nameLines);
  read.school = school.school;
  read.schoolInHeader = school.inHeader;
  read.sportHint = readSportHint(clean, directory, Boolean(options.side));
  read.baseballSign = readBaseballSign(clean, read, directory);
  read.letterCodes = readLetterCodes(clean, Boolean(options.side), directory);
  read.codeHints = options.side ? readCodeHints(codeLines).filter((code) => code !== read.cardNumber) : [];
  if (options.side === "back") {
    const printedCodes = readPrintedCodes(codeLines);
    if (printedCodes.length > 0) read.printedCodes = printedCodes;
  }
  read.isAuto =
    clean.some((line, index) => saysAuto(line, clean[index - 1] ?? "")) ||
    clean.some((line, index) => saysSignedTitle(line, clean[index - 1] ?? "")) ||
    [read.cardNumber, ...read.letterCodes].some((code) => AUTO_CODE_PREFIX.test(/^([A-Z]+)-/.exec(code)?.[1] ?? ""));
  if (options.side && clean.some(saysRelic)) read.isRelic = true;
  read.statSeason = options.side === "back" ? readStatSeason(clean) : "";
  read.subset = readSubset(clean);
  read.serial = readSerial(clean, Boolean(options.side));
  read.isRookie = clean.some((line) => /\b(RC|ROOKIE)\b/i.test(line));
  read.firstBowman =
    clean.some((line) => /\b1ST\s+BOWMAN\b/i.test(line)) ||
    (clean.some((line) => /^1ST$/i.test(line.trim())) && clean.some((line) => /\bbowman\b/i.test(line)));
  const sets = readSets(
    lineWords.filter((_words, i) => !maker(clean[i]) && !TRADEMARK_LIST.test(clean[i]) && !statHeader(clean[i]) && !clubColumn(clean, i)),
    { back: options.side === "back" },
  );
  let kept = withoutUnlistedProducts(sets.names, clean);
  // Nothing else names the set, and the back signs T.C.G.: a vintage Topps card.
  if (kept.length === 0 && options.side === "back" && clean.some((line) => TOPPS_CHEWING_GUM.test(line))) kept = ["Topps"];
  // The card prints THE JOY OF BASKETBALL or the Bob Ross logo: that product, not a guess from a maker word.
  const printedNames = new Set([read.printedName, ...read.players.map((hit) => hit.line)].map((name) => name.toLowerCase().replace(/[^a-z]/g, "")));
  const bobRoss = printsBobRoss(clean, printedNames);
  if (bobRoss) kept = [BOB_ROSS_SET, ...kept.filter((name) => name !== BOB_ROSS_SET && !BARE_MAKER_SETS.has(name))].slice(0, MAX_SETS);
  // The product line names a product we only list part of (Donruss Elite): never the shorter set.
  const product = printedProduct(clean);
  const otherProduct =
    Boolean(product) &&
    !bobRoss &&
    !kept.some((name) => checklistPhrase(name) === checklistPhrase(product)) &&
    kept.some((name) => namesAnotherProduct(product, name));
  if (otherProduct) kept = [];
  read.setNames = kept;
  // No set on our list was named: the back's own product line still names the product.
  if (kept.length === 0 && product && (options.side === "back" || otherProduct)) read.productText = product;
  read.printedSets = [...(bobRoss ? [BOB_ROSS_SET] : []), ...sets.printed.filter((name) => name !== BOB_ROSS_SET && kept.includes(name))];
  // The player's own name is never a color: Jalen Green is not the Green parallel.
  const playerNames = [...read.players.map((hit) => hit.name), read.printedName].filter(Boolean);
  read.parallelWords = readParallelWords(withoutPlayerNames(colorLineWords(clean, directory, Boolean(options.side)), playerNames));
  read.insert = readInsert(clean, Boolean(options.side));
  read.side = readSide(clean, lineWords, read.copyrightYear);
  return read;
}
