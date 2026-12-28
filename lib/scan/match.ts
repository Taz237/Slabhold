import { withoutSetWord } from "./set-word";
import { parallelSwatch } from "@/lib/cards/parallel-swatch";
import { readSaysReprint } from "./reprint";
import type { CatalogCard } from "@/lib/card-catalog";
import { parallelMatchKey, parallelSetFamily, parallelsForSet, sameParallelLoosely } from "@/lib/cards/parallels";
import { baseSetHits, checklistNumberKey, checklistPhrase, isBaseSection, playersAt, sameChecklistProduct, toppsMade, type ChecklistHit, type ChecklistProduct } from "@/lib/cards/checklists";
import { displayParallelName, parallelsIn, productForSet, productPhrase, sameSeason, type ProductParallel, type ProductRecord } from "@/lib/cards/product-data";
import { setMatchPhrase } from "@/lib/comps/match";
import type { IndexedDirectoryPlayer } from "@/lib/players/types";
import { compactNorm, normInterest } from "@/lib/social/follow-rank";
import { decideHolidayNumber, holidayProductName } from "./holiday-number";
import { BIO_LINE, CARD_PHRASE_WORDS, otherSportLine } from "./card-phrases";
import { AUTO_CODE_PREFIX, BOWMAN_U_BEST, bowmanNotice, cardWord, findPlayers, looksLikeCatalogSku, nameBesideTeam, namesAnotherProduct, exactPhrase, prizmDraftPicksLine, printsStatHeader, productLineOf, readRawCardText, readsAsWord, type PrintedCode, type RawCardRead, type RawPlayerHit } from "./raw-text";

export { looksLikeCatalogSku };
import type { SlabLabelRead } from "./slab-label";
import { MARKET_ALONE_MIN_VOTES, marketPlayer, nameKey, namesAgree, namesNearlyAgree, surnameAgrees, teamsAgree, withoutSuffix, type LookupCard } from "./player-lookup";
import { EARLY_VERSION_WORDS, hadEarlyParallel } from "./early-parallels";
import { TITLE_LOT, titleRuns } from "./title-facts";
import { rankVersionsByLook, type PhotoLook } from "./photo-look";
import { backMakerOf, setMakerOf, type CardMaker } from "./maker";
import { SAPPHIRE_WORD, inSapphireFamily, isSapphireSet, sapphireOf, sapphireOptionFor, sapphireSearchSet } from "./sapphire";

/**
 * Checks a scan's read (slab label, or raw card front and back) against our
 * catalog, our cached eBay sold listings and the parallel checklists, and
 * ranks up to 3 cards.
 *
 * What the card prints comes first. When the player's name is read on the
 * card (its nameplate, front or back), every row is that player: a catalog
 * row or a sold listing for someone else never shows. Cached sold titles can
 * identify a card our catalog doesn't have (a Mosaic, an insert, a new
 * prospect), and they can name the set when only a logo was printed.
 *
 * One row per card, never one per parallel. The parallel is decided
 * separately: from the label, a serial run the checklist pins, or a color
 * word, and left open ("") when we can't tell. A field is only "sure" when
 * the card itself says so. Nothing here guesses a card #, year or parallel
 * the card didn't show.
 *
 * rankScanMatches is pure. matchScan adds at most 2 catalog searches.
 */

/** A slab whose grading label didn't say which card it is: the card inside, read as the card it is. */
export type CasedCard = {
  /** What was read or picked of the grade. Open parts are asked ("Which grader?"): it is never a raw card. */
  grade: ScanGrade;
  /** The version the collector picked on the sheet. */
  version?: string;
};

export type ScanRead =
  | {
      kind: "slab";
      label: SlabLabelRead;
      /** The slab's back (the card's back through the case), when the scanner asked for it. Only its card # is used. */
      back?: RawCardRead | null;
    }
  | {
      kind: "raw";
      front: RawCardRead;
      back?: RawCardRead | null;
      /** The border's color name from the photo (pink, red, purple...), read on the phone. Only breaks ties. */
      border?: string | null;
      /** The photo's look (border color, rainbow sheen). Only orders "Which version?": it never names a parallel. */
      look?: PhotoLook | null;
      /** The card is in a grading case whose label didn't read. */
      cased?: CasedCard;
    };

export type FieldSureness = "sure" | "likely" | "unsure";

export type ScanGrade = {
  company: string;
  number: string;
  qualifier: string;
  /** Private. Never put it in a URL. */
  certNumber: string;
  authentic: boolean;
  autoGrade: string;
  /** The number wasn't read and the label's grade words fit more than one grade: the grades "Which grade?" offers. */
  choices?: string[];
};

export type ScanMatch = {
  /** A slab whose label didn't read, with no version picked: it waits for "Which version?", numbered or not. Sales never name it. */
  versionAsked?: true;
  /** The catalog row this card came from, or null when built from the card alone. */
  catalogId: string | null;
  playerName: string;
  sport: string;
  yearLabel: string;
  setBrand: string;
  cardNumber: string;
  /** "" when we can't tell. The confirm sheet asks. */
  parallel: string;
  serialRun: number | null;
  serialNo: string;
  isRookie: boolean;
  isAuto: boolean;
  /** The card says it holds a patch, a swatch or a relic (the back's memorabilia notice, or the label). */
  isRelic?: boolean;
  /** Slabs only. */
  grade: ScanGrade | null;
  score: number;
  sureness: Record<"player" | "year" | "set" | "number" | "parallel", FieldSureness>;
  /** Likely parallels for the picker, best first. One row when the parallel is sure. */
  parallelOptions: ProductParallel[];
  /**
   * Every version on our checklist for this card and set, with its print run. Only the picker reads
   * it ("Pick your version", lib/scan/version-list.ts): it never names the parallel.
   */
  versions?: ProductParallel[];
  /** The insert or variation the back names ("Rookie Autograph Variations"). Never the parallel. */
  subset?: string;
  /**
   * The checklist insert this card # belongs to ("Rookie Code" for RC-3), from the insert name the
   * front prints or the card # itself. Shown with the set and searched with the sales. Never the
   * parallel: a plain Rookie Code is still "which version?" (plain, Rainbow Foilboard, numbered).
   */
  insertName?: string;
  /** A photo of this exact card from a sold listing the scan's search returned. Never stored. */
  listing?: { imageUrl: string; soldAt: string | null };
  /** The set was named by most of this card's sold titles ("Sapphire"), not by the card's print. */
  setSource?: "sales";
  /** The Sapphire Edition of this set, offered as a quick pick while nothing confirms it. */
  sapphireOption?: string;
  /** The card carries the 1ST BOWMAN mark. */
  firstBowman?: boolean;
  /** The player's name was read off the card and isn't in our player list yet. */
  playerNew?: boolean;
  /**
   * The player was looked up, not read on its own: the checklist puts them on this year, set and
   * card #, or most of this card's sold titles name them. Never set for a name the card and our
   * player list already agree on.
   */
  playerSource?: "checklist" | "sales";
  /**
   * Where a likely parallel came from: the card's print, sold titles that agree, the print run
   * alone (the only parallel on the checklist at that run, with no title naming it yet), or the
   * card's era (Base, on a raw card of a set from before parallels existed).
   */
  parallelSource?: "card" | "sales" | "run" | "era";
  /** The print run read off the card matched no sold title, and 2+ titles agree on a run within 2 of it: theirs is used. */
  runUnsure?: boolean;  /**
   * The print run exactly as the card (or the slab's label) showed it. Not set when no serial was
   * read, or when the read was replaced by the run sold titles agree on. Never from a checklist or
   * a sold title: `serialRun` can be either, this can't. Only the hit reveal reads it (lib/scan/hit.ts).
   */
  runRead?: number;
  /**
   * The card showed a color and a print run, and more than one checklist parallel at that run
   * carries the color. Sold titles must not name one of them: the collector taps.
   */
  colorRunOpen?: boolean;
  /**
   * The card # is open and the checklist for this year and set lists this player at more than one:
   * his cards there, to pick from. Never an answer, and never priced until one is picked.
   */
  cardChoices?: { cardNumber: string; insertName: string }[];
  /**
   * The set is open on a plain Topps back and two or more Topps-made sets list this player for the
   * year read: one row per set, to pick from. The sets with him at the card # read come first.
   * Never an answer: the set stays open until one is picked.
   */
  setChoices?: SetChoice[];
  /**
   * A Hoops or Bowman card under a card the Topps checklist placed (his # and year in a Topps set).
   * Both are Topps-made and sign Topps too, so it is kept: last in the list, and labeled.
   */
  otherBrand?: true;
};

/** One set a plain Topps back could be: its year, its name and, when the checklist has him at the # read, that #. */
export type SetChoice = { setBrand: string; yearLabel: string; cardNumber: string; otherBrand?: true };

export type ScanMatchResult = {
  matches: ScanMatch[];
  /**
   * Every card we could find conflicts with what the back printed (another maker, another card #):
   * none is shown. The sheet says "We couldn't pin this one down" and offers search, never a guess.
   */
  unpinned?: boolean;
  /** The top match is settled on the phone: no AI step needed. */
  settled: boolean;
  /** A slab whose label didn't say which card it is: its back is worth asking for (back-step.ts). */
  labelUnread?: true;
};

/** One cached eBay sold listing (sold_comps_cache): the title is what identifies the card. */
export type SoldTitle = {
  title: string;
  price?: number | null;
  soldAt?: string | null;
  /** The grader and grade the listing was saved with, when known. Null for raw. */
  grader?: string | null;
  grade?: string | null;
  /** When this listing was saved. The scan's price ignores a batch older than 6 hours. */
  fetchedAt?: string | null;
};

export type RankOptions = {
  directory: readonly IndexedDirectoryPlayer[];
  /** Checklists. Null or empty falls back to the per-set parallel lists. */
  products: readonly ProductRecord[] | null;
  /** Cached sold listings for the player the card names. Never a live search. */
  soldTitles?: readonly SoldTitle[] | null;
  /** The checklists for the year and set this scan read (lib/cards/checklists.ts). None: no lookup by card #. */
  checklists?: readonly ChecklistProduct[] | null;
};

const MAX_MATCHES = 3;
const MAX_PARALLEL_OPTIONS = 8;
/** Most cached sold titles read per scan. */
const MAX_SOLD_TITLES = 60;
/** Each sold listing that agrees with a card adds this, up to TITLE_SUPPORT_MAX. */
const TITLE_SUPPORT = 6;
const TITLE_SUPPORT_MAX = 18;

/** Label words that mark an autograph or rookie, not a parallel. */
const FLAG_WORDS = new Set(["rookie", "rc", "auto", "autos", "autograph", "autographs", "autographed", "card", "cards"]);
/** Label words that name a subset of the set (Prospects, Rookie Ticket, Young Guns), never a parallel. */
const SLAB_SUBSET_WORDS = new Set(["prospect", "prospects", "ticket", "young", "guns", "rated", "1st"]);

/** Short forms graders print on a label's variety line, spelled out. An unknown one stays as printed. */
const LABEL_SHORT_FORMS: Record<string, readonly string[]> = {
  ref: ["refractor"],
  refr: ["refractor"],
  rfr: ["refractor"],
  xfractor: ["x", "fractor"],
  przm: ["prizm"],
  gld: ["gold"],
  slv: ["silver"],
  slvr: ["silver"],
  blu: ["blue"],
  grn: ["green"],
  prpl: ["purple"],
  orng: ["orange"],
  blk: ["black"],
  wht: ["white"],
  pnk: ["pink"],
  ylw: ["yellow"],
};

/** A cert number read with a slip ("4567B912"): mostly digits, never a parallel's word. */
function certLike(word: string): boolean {
  return (word.match(/\d/g)?.length ?? 0) >= 4;
}

/**
 * "Autograph - Blue", "AU/BLUE", "Signature - Blue": the parallel is the part after the dash.
 * The auto word is a flag, read apart from this. A dash in any other line ("LIGHT IT UP-HOLO") is left as printed.
 */
const AUTO_TAIL = /\b(?:autographed|autographs|autograph|autos|auto|signatures|signature|signed|au)\b\s*[-–—/]\s*(.+)$/i;

/** The parallel words on a slab's variety line: no flags, subset names, stray numbers, or a trailing "Prizm". */
function slabParallelWords(varietyText: string): string[] {
  const tail = AUTO_TAIL.exec(varietyText);
  const all = words(tail ? tail[1] : varietyText).flatMap((word) => LABEL_SHORT_FORMS[word] ?? [word]);
  // "TICKET" is Contenders' Rookie Ticket subset, except after another word: Championship, Playoff,
  // Cracked Ice and Super Bowl Ticket are parallels, and keep the word.
  const parallelTicket = (index: number) => all[index] === "ticket" && index > 0 && !["rookie", "rc"].includes(all[index - 1]);
  const kept = all.filter((word, index) => parallelTicket(index) || (!FLAG_WORDS.has(word) && !SLAB_SUBSET_WORDS.has(word) && !/^\d+$/.test(word) && !certLike(word)));
  // "SILVER PRIZM" is Silver. "PRIZM" alone is the parallel's own name (2012's Prizm), so it stays.
  const colors = kept.filter((word) => word !== "prizm" && word !== "prizms");
  return colors.length > 0 ? colors : kept;
}

type Evidence = {
  slab: boolean;
  /** A slab whose label didn't read: the card in the case, read as a card (`slab` is false). Its version is always asked. */
  cased?: boolean;
  players: RawPlayerHit[];
  /** A printed player name (slab label, or a raw card's nameplate) used when the directory doesn't know it. */
  playerText: string;
  /** The card printed the player's name clearly: every row must be this player. */
  playerLocked: boolean;
  /**
   * The printed name isn't in our list and nothing on the card backs it as a name (no position,
   * team or school line beside it, and not on both sides). It counts only once a catalog row or
   * a sold title names it; with neither, the player stays open. Never an invented player.
   */
  playerUnverified?: boolean;
  /** The printed name starts with no first name we know, on every side that printed it: likely at most. */
  playerWeak?: true;
  /** No name was read, and these insert names were: a card # names only a player on one of those inserts. */
  phrases?: string[];
  /** Back lines with a card word in them that read like a bio ("MVP AWARD"): an insert's name only if the card's checklist has it. */
  backPhrases?: string[];
  /** An unverified name was dropped: the card still shows, with no player. */
  playerOpen?: boolean;
  /**
   * The set on top was printed in full, or the school rule already named Bowman U Chrome.
   * A one-word logo ("PRIZM") is not enough to show a card that has no player.
   */
  setInFull?: boolean;
  /** A set logo was read that fits two sets (CHROME alone, a cut-off PRIZM DRAFT line): the set is open, and an exactly read player still shows. */
  setUnproven?: boolean;
  /** Short set names the card's own text ruled out (RawCardRead.ruledOutSets): never the set, from any source. */
  ruledOutSets?: readonly string[];
  /** The player came from the lookup (checklist or sold titles for this year, set and card #), spelled as the source spells it. */
  lookedUp?: { name: string; source: "checklist" | "sales" };
  /** Read on both the front and the back. */
  playerBothSides: boolean;
  /** From a team line when the player is new to us. */
  sport: string;
  /** An insert the card names, such as Instinct. */
  insert: string;
  /** The insert or variation a raw card's back names ("Rookie Autograph Variations"). */
  subset: string;
  /** The checklist insert section of this card # ("Rookie Code"), once a checklist placed it there. */
  insertSection?: string;
  /** The border color read from the photo, for ties only. */
  border: string | null;
  /** The photo's look, raw cards only. Orders "Which version?" and nothing else. */
  look?: PhotoLook | null;
  yearLabel: string;
  copyrightYear: string;
  /** The last season the back's stat table lists ("2019"), or "". A year only once a checklist confirms it. */
  statSeason?: string;
  /**
   * The © year is the only year, and the back's stats stop two seasons before it: last year's
   * product printed late, or this year's. The lookups try both; the sheet shows neither.
   */
  yearOpen?: boolean;
  /** The season was picked from the © year's two (withSeasonFromChecklists), not printed: the year is likely, never sure. */
  seasonFromChecklist?: boolean;
  setNames: string[];
  /** A plain Topps back whose set stayed open, with two or more Topps-made sets that list him (ScanMatch.setChoices). */
  setChoices?: SetChoice[];
  /**
   * A raw card whose back signs only "© 2025 THE TOPPS COMPANY": no product named on either side,
   * and no other maker. Its set is the one Topps checklist with this player at this # (withSetFromToppsBack).
   */
  toppsBack?: boolean;
  /** A slab's printed set when it isn't one of SETS. */
  setText: string;
  cardNumber: string;
  /** The card # was read off the front only: the back, where the # lives, printed none the usual way. */
  numberFromFront?: boolean;
  /** The card # is a number alone on a line of the back, with no "#" or "No." anywhere: a checklist can overrule it. */
  numberBare?: boolean;
  /** A plain Topps back's newest stat season read as a cell of its own ("25-26" is "2025"). Only ever picks checklist files. */
  seasonCell?: string;
  /** The team line the card printed ("New York Giants"), for a checklist row to agree with. */
  teamName?: string;
  /**
   * Numbers alone on a line of the back ("47"). Never the card # by themselves (a jersey or an age
   * prints the same way), only a tie-break between real cards the sold titles name.
   */
  backNumbers: string[];
  /**
   * Every bare number on the back with the stat cells dropped, however many (checklistNumbers). For
   * checklist checks only: one is the card # only when the checklist has this player at exactly one.
   */
  checklistNumbers?: string[];
  /** Codes read too loosely to trust alone ("RC 3", "RC" over "3"): a checklist must back one (RawCardRead.codeHints). */
  codeHints: string[];
  /** Codes the back prints where a card # goes (RawCardRead.printedCodes). Raw cards only. */
  printedCodes?: readonly PrintedCode[];
  /** The one level of its set the back prints on a line of its own ("COURTSIDE"), as a whole word. Raw cards only. */
  printedLevel?: string;
  /** The one maker the back names (Topps, Panini, Leaf, Upper Deck). A card by another maker is never shown. */
  backMaker: CardMaker | null;
  serial: { number: string; run: string } | null;
  /** The read run was replaced by the run sold titles agree on (OCR read /298, titles say /299). */
  runUnsure?: boolean;
  /** Slab: the variety line with flag words removed. Raw: parallel words. */
  parallelWords: string[];
  /**
   * Slab: the one checklist section that lists versions for this card. A label names one of them
   * when its words contain that name. Missing when no single section's list is this card's.
   */
  listedVersions?: readonly ProductParallel[];
  /** Slab: the variety is the version the collector picked ("Which version?"), not a read of the label. */
  versionPicked?: boolean;
  /**
   * Slab: the label's read can't be called sure. A variety line the phone doubted, lines off the
   * card inside the case among the label's, or a label missing its year, set, player or grade
   * (cut off, or half covered). The parallel is then asked, never named.
   */
  labelDoubt?: boolean;
  /** Slab: a number alone on a label line, with no card # read. The card # only once a checklist has the player there. */
  labelBareNumber?: string;
  /** The bare number is shaped like a grade: only the base set's checklist confirms it. */
  labelBareNumberBaseOnly?: true;
  /** Slab: the label's variety line named the insert this card # is in, and nothing more. */
  insertOnLabel?: boolean;
  /** Slab: the phone placed the variety's lines at the label's left edge, so no word before them is hidden. */
  varietyAtMargin?: boolean;
  isRookie: boolean;
  isAuto: boolean;
  /** The card says it holds a patch, a swatch or a relic. */
  isRelic?: boolean;
  grade: ScanGrade | null;
};

/** More bare numbers than this on one back is a stat table read cell by cell: none of them is trusted. */
const MAX_LONE_NUMBERS = 2;

/** Every 1-4 digit number alone on a line of the back, as a card # key. None when the back has many. */
function loneNumbers(back: RawCardRead | null | undefined): string[] {
  const numbers = [...new Set((back?.lines ?? []).map((line) => line.trim()).filter((line) => /^\d{1,4}$/.test(line)).map(cardNumberKey))];
  return numbers.length > MAX_LONE_NUMBERS ? [] : numbers;
}

/** A stat table's column header, as Vision reads it beside its cell: FG%, 3P%, REB/G, AST/G, Career, YEAR, Totals. */
const STAT_HEADER = /%\s*$|\/\s*G\s*$|^(?:career|year|totals?|pts|reb|ast|stl|blk|gp|gs|min|avg)$/i;

/**
 * Every bare number on the back that could be the card #, however many there are, for a checklist
 * to check: never trusted on its own. A back read cell by cell (a sideways back's stat table) gives
 * many, so the obvious stat cells are dropped first: a number that reads twice, one whose decimal
 * twin also reads (".438" beside "438"), a four-digit year, a number beside a stat header, and a
 * number that starts with 0. What is left is only ever the card # when the checklist puts this
 * card's player at exactly one of them.
 */
export function checklistNumbers(back: RawCardRead | null | undefined): string[] {
  const lines = (back?.lines ?? []).map((line) => line.trim());
  const count = (text: string) => lines.filter((line) => line === text).length;
  // The whole back read twice over (two photos' lines in one list): its headings read twice too, so
  // a number that reads exactly twice was printed once.
  // Two would be one back with two tables (REGULAR SEASON and TEAM TOTALS over each).
  const readTwice = new Set(lines.filter((line) => /^[A-Z][A-Z .'-]{7,}$/.test(line) && count(line) > 1)).size >= 3;
  const out: string[] = [];
  lines.forEach((line, index) => {
    if (!/^[1-9]\d{0,3}$/.test(line) || /^(?:19|20)\d{2}$/.test(line)) return;
    if (count(line) > 1 && !(readTwice && count(line) === 2)) return;
    if (lines.some((other) => other === `.${line}` || other === `0.${line}`)) return;
    if ([lines[index - 1], lines[index + 1]].some((beside) => Boolean(beside) && STAT_HEADER.test(beside!))) return;
    const key = cardNumberKey(line);
    if (!out.includes(key)) out.push(key);
  });
  return out;
}

function words(text: string): string[] {
  return normInterest(text).split(" ").filter(Boolean);
}

function compactName(name: string): string {
  return compactNorm(normInterest(name));
}

/** Words a card prints in capitals that stay capitals: a name's suffix (II, III, IV) and set initials (SP, SPx, UD). */
const KEPT_CAPITALS: Record<string, string> = { ii: "II", iii: "III", iv: "IV", sp: "SP", spx: "SPx", ud: "UD", opc: "OPC", mvp: "MVP" };

function titleCase(text: string): string {
  return text
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()
    // "C.J. STROUD" is C.J. Stroud: a letter after a period starts a word too.
    .replace(/(^|[\s.-])([a-z])/g, (_match, lead: string, letter: string) => `${lead}${letter.toUpperCase()}`)
    .split(" ")
    .map((word) => KEPT_CAPITALS[word.toLowerCase()] ?? word)
    .join(" ");
}

function cardNumberKey(value: string): string {
  return value.replace(/^#/, "").trim().toLowerCase();
}

function startYear(label: string): number | null {
  const match = label.trim().match(/^(\d{4})/);
  return match ? Number(match[1]) : null;
}

/** PSA prints 2018 for a 2018-19 basketball card. Add card stores the season. */
function seasonFor(sport: string, yearLabel: string, setBrand = ""): string {
  if (!/^\d{4}$/.test(yearLabel)) return yearLabel;
  if (sport !== "Basketball" && sport !== "Hockey") return yearLabel;
  // The WNBA plays inside one calendar year: a 2024 Prizm WNBA card is 2024, not 2024-25.
  if (/\bwnba\b/i.test(setBrand)) return yearLabel;
  const start = Number(yearLabel);
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}

/** A slab label's word for a piece of memorabilia: PATCH, RELIC, JERSEY, SWATCH, MEMORABILIA, MATERIAL(S). */
const RELIC_LABEL_WORD = /^(?:patch(?:es)?|relics?|jerseys?|swatch(?:es)?|memorabilia|materials?|rpa)$/i;

/**
 * A label read we won't call sure: the phone doubted a line the variety came from, words off the
 * card inside the case sit among the lines, or the label is missing its year, set, player or
 * grade (cut off, half covered, or lost to glare). A missing grader alone is not doubt: the logo
 * is a picture, often unread on a label whose text read whole, and it is asked on its own.
 */
function labelInDoubt(label: SlabLabelRead): boolean {
  if (label.varietyUnsure || label.strayLines?.length) return true;
  // Grade words that fit two grades are a grade the label printed: asked, and no doubt about the rest.
  const graded = Boolean(label.gradeNumber) || label.authentic || Boolean(label.gradeChoices);
  return !label.yearLabel || !(label.setName || label.setText) || !label.playerText || !graded;
}

/** A grader's word for a signed card, as its own word on the label. Never "auction", never after FACSIMILE. */
const AUTO_LABEL_WORD = /^(?:autographed|autographs|autograph|autos|auto|signatures|signature|signed|au)$/;

/**
 * A label's variety names a signed card: SIGNATURES anywhere in it ("LEGACY SIGNATURES"), or
 * SIGNATURE or SIGNED as its last word. Never after FACSIMILE: that signature is printed on.
 */
function labelSaysSigned(variety: readonly string[]): boolean {
  return variety.some((word, index) => {
    if (variety[index - 1] === "facsimile") return false;
    if (word === "signatures") return true;
    return (word === "signature" || word === "signed") && index === variety.length - 1;
  });
}

/** The sports the checklist store covers. */
const STORE_SPORTS = new Set(["baseball", "basketball", "football", "hockey"]);

function evidenceFrom(read: ScanRead, directory: readonly IndexedDirectoryPlayer[]): Evidence {
  if (read.kind === "slab") {
    const label = read.label;
    const variety = words(label.varietyText);
    return {
      slab: true,
      // Roster-file players only. The label's own text is the name for anyone else, as printed.
      players: label.playerText ? findPlayers([label.playerText], directory).filter((hit) => !hit.more) : [],
      playerText: label.playerText,
      playerLocked: false,
      playerBothSides: false,
      sport: "",
      insert: "",
      subset: "",
      border: null,
      yearLabel: label.yearLabel,
      copyrightYear: "",
      setNames: label.setName ? [label.setName] : [],
      setText: label.setName ? "" : label.setText,
      // The label's # first; else the one the back prints the way a back does ("No. 47", "BP-27").
      cardNumber: (looksLikeCatalogSku(label.cardNumber) ? "" : label.cardNumber) || (read.back?.cardNumber && !looksLikeCatalogSku(read.back.cardNumber) ? read.back.cardNumber : ""),
      backNumbers: loneNumbers(read.back),
      codeHints: [],
      backMaker: null,
      serial: label.serial ?? null,
      parallelWords: slabParallelWords(label.varietyText),
      ...(label.versionPicked ? { versionPicked: true } : {}),
      ...(!label.versionPicked && labelInDoubt(label) ? { labelDoubt: true } : {}),
      ...(label.varietyAtMargin ? { varietyAtMargin: true } : {}),
      ...(label.bareNumber && !label.cardNumber ? { labelBareNumber: label.bareNumber } : {}),
      ...(label.bareNumber && !label.cardNumber && label.bareNumberBaseOnly ? { labelBareNumberBaseOnly: true as const } : {}),
      isRookie: label.isRookie,
      // "FACSIMILE AUTO" is a signature printed on the card: never signed by that word.
      isAuto: Boolean(label.autoGrade) || variety.some((word, index) => AUTO_LABEL_WORD.test(word) && variety[index - 1] !== "facsimile") || labelSaysSigned(variety),
      ...(variety.some((word) => RELIC_LABEL_WORD.test(word)) ? { isRelic: true } : {}),
      grade: {
        company: label.grader,
        number: label.gradeNumber,
        qualifier: label.gradeQualifier,
        certNumber: label.certNumber,
        authentic: label.authentic,
        autoGrade: label.autoGrade,
        ...(label.gradeChoices ? { choices: label.gradeChoices } : {}),
      },
    };
  }
  // A name one side printed with its team glued on ("ZEKE MARLOWE UTA") and the other side's team
  // line backs ("UTAH JAZZ"): the team comes off, so both sides read the same name. An exact roster
  // name is already read this way on its own side (raw-text.ts); here the other side is the backing.
  const teamHints = [read.front.team?.name, read.back?.team?.name].filter((name): name is string => Boolean(name));
  const withoutTeam = (side: RawCardRead): RawCardRead => {
    if (!side.printedName || teamHints.length === 0 || side.players.some((hit) => hit.nameplate)) return side;
    const split = nameBesideTeam(side.printedName.toUpperCase(), directory, teamHints);
    return split ? { ...side, printedName: titleCase(split.name), team: side.team ?? split.team } : side;
  };
  read = { ...read, front: withoutTeam(read.front), back: read.back ? withoutTeam(read.back) : read.back };
  const sides = [read.front, read.back].filter((side): side is RawCardRead => Boolean(side));
  // The sport the card itself gives: a team line, a position line, a league mark, the product line.
  const cardSports = sides.flatMap((side) => [side.team?.sport ?? "", side.sportHint ?? "", side.baseballSign ? "Baseball" : ""]).filter(Boolean);
  let players: RawPlayerHit[] = [];
  // A near name (one or two letters off) from a sport the card rules out is nobody: a Bills card
  // reading "JAMES COOK" is never the Nationals' James Wood.
  // Nor is a whole name inside a bio: Walter Payton on a basketball card is somebody he read about.
  // Only what says the sport for sure counts there: GIANTS and CARDINALS are two sports' teams.
  const surelySports = sides.flatMap((side) => [side.team?.sport ?? "", side.sportHint ?? "", titleCase(productLineOf(side.lines)?.sport ?? "")]).filter(Boolean);
  const against = (hit: RawPlayerHit, sports: readonly string[]) => sports.length > 0 && !sports.includes(hit.sport);
  const otherSport = (hit: RawPlayerHit) => (hit.score < 1 ? against(hit, cardSports) : !hit.nameplate && against(hit, surelySports));
  for (const hit of sides.flatMap((side) => side.players).filter((item) => !otherSport(item))) {
    const seen = players.find((item) => item.name === hit.name && item.sport === hit.sport);
    if (!seen) players.push({ ...hit });
    else {
      if (hit.score > seen.score) seen.score = hit.score;
      if (hit.nameplate) seen.nameplate = true;
    }
  }
  players.sort((a, b) => b.score - a.score || Number(Boolean(b.nameplate)) - Number(Boolean(a.nameplate)));
  const onBoth = (compact: string) =>
    Boolean(read.back) &&
    [read.front, read.back].every((side) =>
      side!.players.some((hit) => hit.nameplate && compactName(hit.name) === compact) ||
      compactName(side!.printedName) === compact,
    );
  // The nameplate is the card telling us who it is. A name inside other text
  // (a bio line, the background) never outranks it.
  let playerText = "";
  let playerLocked = false;
  const plate = players.filter((hit) => hit.nameplate && !hit.more).sort((a, b) => {
    const both = Number(onBoth(compactName(b.name))) - Number(onBoth(compactName(a.name)));
    return both || b.score - a.score;
  })[0];
  const printed = [read.front.printedName, read.back?.printedName ?? ""].find(Boolean) ?? "";
  if (plate) {
    players = [plate];
    playerLocked = true;
  } else {
    // A wider-list name (retired, college, prospects) only confirms the name the card printed: the
    // same line the card is read by without it. And never against the card's own sport.
    const confirmed = printed ? players.find((hit) => hit.more && hit.nameplate && compactName(hit.name) === compactName(printed)) : undefined;
    players = players.filter((hit) => !hit.more);
    if (confirmed && (cardSports.length === 0 || cardSports.every((sport) => sport === confirmed.sport))) {
      players = [confirmed];
      playerLocked = true;
    } else if (printed) {
      players = [];
      playerText = printed;
      playerLocked = true;
    }
  }
  const anchoredName =
    Boolean(playerText) &&
    ([read.front, read.back].some((side) => side?.printedName === playerText && side.printedNameAnchored) || onBoth(compactName(playerText)));
  const lockedName = players[0]?.name ?? playerText;
  // The back is where the card # lives. A front number is usually something else.
  const backNumber = read.back?.cardNumber ?? "";
  // An autograph or relic checklist code ends in the player's initials (RAV-ML for Makai Lemon).
  // Only that makes a letter code the card #: any other is a word on the card.
  const initialCode = lockedName
    ? [read.back, read.front].flatMap((side) => side?.letterCodes ?? []).find((code) => code.split("-")[1] === initialsOf(lockedName)) ?? ""
    : "";
  let cardNumber = backNumber || read.front.cardNumber || initialCode;
  // A product line that names a product we list only part of ("DONRUSS ELITE"): the front's logo
  // read ("DONRUSS") is that same card, never the shorter set.
  const productLine = sides.map((side) => side.productText ?? "").find(Boolean) ?? "";
  const holidaySet = holidayProductName(productLine) ?? (backPrintsHoliday(sides) ? "Topps Holiday" : null);
  // H48 and HC48 are Topps Holiday numbers. On any other set they are not the card #.
  if (!cardNumber && holidaySet) {
    const holidayNumber = printedHolidayNumber(sides);
    if (holidayNumber) cardNumber = holidayNumber;
  }
  const merged = mergedSetNames(sides, cardNumber);
  // "2026 TOPPS HOLIDAY BASEBALL" is Topps Holiday, not flagship Topps. Chrome in that line is a signal, not a different product.
  // In a case with only the front read, a logo is not the set (TOPPS is on Topps Update too): open
  // until the back or the label says it. A year printed beside the brand is the card's own line.
  const logoOnly = Boolean(read.cased) && !read.back && !sides.some((side) => side.yearLabel);
  const setNames = logoOnly ? [] : holidaySet
    ? [holidaySet]
    : merged.some((name) => checklistPhrase(name) === checklistPhrase(productLine))
      ? merged
      : merged.filter((name) => !namesAnotherProduct(productLine, name));
  const guessedSets = printedSetNames(sides, cardNumber);
  const ruledOutSets = sides.find((side) => side.ruledOutSets)?.ruledOutSets;
  const setUnproven = (Boolean(ruledOutSets) && setNames.length === 0 && !productLine) || guessedSets.length > 0 && provenSetNames(sides, guessedSets).length === 0;
  const numberPrefix = /^([A-Z]+)-/.exec(cardNumber)?.[1] ?? "";
  const yearLabel = sides.map((side) => side.yearLabel).find(Boolean) ?? "";
  const copyrightYear = sides.map((side) => side.copyrightYear).find(Boolean) ?? "";
  const statSeason = sides.map((side) => side.statSeason ?? "").find(Boolean) ?? "";
  const yearOpen = sides.some((side) => side.seasonOpen) || (!yearLabel && /^\d{4}$/.test(copyrightYear) && Boolean(statSeason) && Number(copyrightYear) - Number(statSeason) === 2);
  const parallelWords: string[] = read.cased?.version ? slabParallelWords(read.cased.version) : [];
  // In a set with a Sapphire Edition, "Sapphire" names the product, never the parallel.
  const sapphireProduct = Boolean(setNames[0]) && inSapphireFamily(setNames[0]);
  for (const phrase of read.cased?.version ? [] : sides.flatMap((side) => side.parallelWords)) {
    for (const word of words(phrase)) {
      if (sapphireProduct && word === "sapphire") continue;
      if (!parallelWords.includes(word)) parallelWords.push(word);
    }
  }
  const printedNames = new Set(sides.flatMap((side) => side.printedSets ?? []));
  // Bowman U Chrome is not printed as those three words: the school rule already decided it.
  const setInFull = Boolean(setNames[0] && (printedNames.has(setNames[0]) || setNames[0] === "Bowman U Chrome"));
  // "DONRUSS ELITE" on a Donruss Elite card is the product, not an insert in it.
  const productWords = new Set([...setNames, productLine, ...sides.map((side) => productLineOf(side.lines)?.product ?? ""), "topps panini donruss bowman leaf upper deck score fleer football basketball baseball hockey"].flatMap(words));
  const phrases = sides.flatMap((side) => (side.phrases ?? []).map((phrase) => ({ phrase, sure: side === read.front || exactPhrase(phrase) || !BIO_LINE.test(phrase) }))).filter(({ phrase }) => !words(phrase).every((word) => productWords.has(word)));
  // The product line is the card naming its own sport: "SELECT BASEBALL" with NEW YORK GIANTS is not football.
  const productSport = sides.map((side) => titleCase(productLineOf(side.lines)?.sport ?? "")).find((sport) => STORE_SPORTS.has(sport.toLowerCase())) ?? "";
  return {
    slab: false,
    players,
    playerText,
    playerLocked,
    playerBothSides: Boolean(lockedName) && onBoth(compactName(lockedName)),
    ...(playerText && !anchoredName ? { playerUnverified: true } : {}),
    ...(playerText && sides.filter((side) => side.printedName).every((side) => side.printedNameWeak) ? { playerWeak: true as const } : {}),
    ...(!playerText && players.length === 0 && phrases.some(({ sure }) => sure) ? { phrases: phrases.filter(({ sure }) => sure).map(({ phrase }) => phrase) } : {}),
    ...(!playerText && players.length === 0 && phrases.some(({ sure }) => !sure) ? { backPhrases: phrases.filter(({ sure }) => !sure).map(({ phrase }) => phrase) } : {}),
    sport: productSport || (sides.map((side) => side.team?.sport ?? "").find(Boolean) ?? sides.map((side) => side.sportHint ?? "").find(Boolean) ?? ""),
    insert: sides.map((side) => side.insert).find(Boolean) ?? "",
    subset: sides.map((side) => side.subset ?? "").find(Boolean) ?? "",
    border: read.border ?? null,
    ...(read.look ? { look: read.look } : {}),
    yearLabel,
    copyrightYear,
    ...(statSeason ? { statSeason } : {}),
    ...(yearOpen ? { yearOpen: true } : {}),
    setNames,
    ...(setInFull ? { setInFull: true } : {}),
    ...(setUnproven ? { setUnproven: true } : {}),
    ...(ruledOutSets ? { ruledOutSets } : {}),
    ...(!ruledOutSets && plainToppsBack(read, setNames) ? { toppsBack: true } : {}),
    ...(!ruledOutSets && plainToppsBack(read, setNames) && seasonCell(read.back?.lines ?? []) ? { seasonCell: seasonCell(read.back!.lines) } : {}),
    // No set on our list was read, and the back's product line names its product in full: that is the set.
    setText: setNames.length === 0 ? (sides.map((side) => side.productText ?? "").find(Boolean) ?? "") : "",
    cardNumber,
    ...(cardNumber && !backNumber && cardNumber === read.front.cardNumber ? { numberFromFront: true } : {}),
    ...(bareBackNumber(read, cardNumber) ? { numberBare: true } : {}),
    ...(teamHints[0] ? { teamName: teamHints[0] } : {}),
    backNumbers: loneNumbers(read.back),
    checklistNumbers: checklistNumbers(read.back),
    codeHints: [...(read.back?.codeHints ?? []), ...read.front.codeHints].filter((code, index, all) => all.indexOf(code) === index),
    ...(read.back?.printedCodes ? { printedCodes: read.back.printedCodes } : {}),
    ...(printedLevel(read.back, setNames) ? { printedLevel: printedLevel(read.back, setNames) } : {}),
    backMaker: read.back ? backMakerOf(read.back.lines) : null,
    serial: sides.map((side) => side.serial).find(Boolean) ?? null,
    parallelWords,
    isRookie: sides.some((side) => side.isRookie),
    isAuto: sides.some((side) => side.isAuto) || AUTO_CODE_PREFIX.test(numberPrefix),
    ...(sides.some((side) => side.isRelic) ? { isRelic: true } : {}),
    grade: read.cased?.grade ?? null,
    ...(read.cased ? { cased: true } : {}),
    ...(read.cased?.version ? { versionPicked: true } : {}),
  };
}

/** The back's legal line signs Topps: "© 2025 THE TOPPS COMPANY, INC.", "© 2025 TOPPS". */
const TOPPS_LEGAL = /\btopps\s+company\b|(?:©|\(c\))\s*\d{4}\s+(?:the\s+)?topps\b/i;
/** Another maker or a Topps-made product line that isn't plain Topps: never a plain Topps back. */
const NOT_PLAIN_TOPPS = /\b(?:bowman|panini|donruss|upper\s+deck|leaf|fleer|skybox|o-?pee-?chee)\b/i;

/** The Topps logo as the phone reads it, slips included: TOPPS, @TOPPS, Lopps, OPPS, LepPS. */
const TOPPS_MARK_WORD = /^[^a-z0-9]*[tl1i]?[oe0]pps[^a-z0-9]*$/i;

/** A line that is only the Topps logo, alone or beside one stray glyph: "@TOPPS", "Xa @TOPPS", "Lopps". Never a sentence. */
export function toppsMarkLine(line: string): boolean {
  const parts = line.trim().split(/\s+/).filter(Boolean);
  return parts.length > 0 && parts.length <= 2 && parts.some((part) => TOPPS_MARK_WORD.test(part));
}

/** "X@TOPPS": one stray letter glued onto the logo. The logo itself still has to match. */
function gluedToppsMark(line: string): boolean {
  const parts = line.trim().split(/\s+/);
  return parts.length === 1 && /^[a-z]/i.test(parts[0]) && toppsMarkLine(parts[0].slice(1));
}

/** H48 or HC48 alone on a line. One of them, or none. */
function printedHolidayNumber(sides: readonly RawCardRead[]): string {
  const found = sides.flatMap((side) => side.lines).flatMap((line) => {
    const match = /^(HC|H)(\d{1,4})$/i.exec(line.trim());
    return match ? [`${match[1].toUpperCase()}${match[2]}`] : [];
  });
  return found.length === 1 ? found[0] : "";
}

/**
 * The back names Topps Holiday: "from 2026 Topps Holiday", or a line that is only HOLIDAY
 * beside the Topps logo or the Topps legal line. Chrome in that line is not a different set.
 */
function backPrintsHoliday(sides: readonly RawCardRead[]): boolean {
  const lines = sides.flatMap((side) => side.lines);
  if (lines.some((line) => /\btopps\s+holiday\b/i.test(line))) return true;
  const holiday = lines.some((line) => /^[^a-z0-9]*holiday[^a-z0-9]*$/i.test(line.trim()));
  const topps = lines.some((line) => TOPPS_LEGAL.test(line) || toppsMarkLine(line) || gluedToppsMark(line));
  return holiday && topps;
}

/**
 * Both sides read no set, and the back signs only Topps: its legal line, or (when that line is
 * garbled) its logo. The set is for the Topps checklists to settle.
 */
function plainToppsBack(read: Extract<ScanRead, { kind: "raw" }>, setNames: readonly string[]): boolean {
  if (!read.back || setNames.length > 0) return false;
  const lines = [...read.front.lines, ...read.back.lines];
  return read.back.lines.some((line) => TOPPS_LEGAL.test(line) || toppsMarkLine(line)) && !lines.some((line) => NOT_PLAIN_TOPPS.test(line));
}

/** A stat table's season cell alone on its line: "25-26", "2025-26". The newest one's first year, or "". */
function seasonCell(lines: readonly string[]): string {
  const years = lines
    .map((line) => /^(?:(19|20))?(\d{2})\s?[-–]\s?(\d{2})$/.exec(line.trim()))
    .filter((cell): cell is RegExpExecArray => Boolean(cell) && (Number(cell![2]) + 1) % 100 === Number(cell![3]))
    .map((cell) => Number(`${cell[1] ?? (Number(cell[2]) < 50 ? "20" : "19")}${cell[2]}`));
  return years.length > 0 ? String(Math.max(...years)) : "";
}

/** The card # is a number alone on a line of the back, and neither side prints it after "#" or "No.". */
function bareBackNumber(read: Extract<ScanRead, { kind: "raw" }>, cardNumber: string): boolean {
  if (!read.back || !/^\d+$/.test(cardNumber) || read.back.cardNumber !== cardNumber) return false;
  if (!read.back.lines.some((line) => /^\d{1,4}$/.test(line.trim()) && Number(line) === Number(cardNumber))) return false;
  return ![...read.front.lines, ...read.back.lines].some((line) => new RegExp(`(?:#|\\bNO\\.)\\s*0*${cardNumber}\\b`, "i").test(line));
}

/** "Makai Lemon" is ML; "Ja'Marr Chase" is JC. First and last word only. */
/** "Cal Ripken Jr." signs as CR. */
function initialsOf(name: string): string {
  const parts = withoutSuffix(name).replace(/[^a-z\s-]/gi, "").split(/[\s-]+/).filter(Boolean);
  if (parts.length < 2) return "";
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

/** A "Bowman U" or "Bowman Chrome U" logo read. Bowman U Best and Bowman U Now are other products. */
const BOWMAN_U_LOGO = /\bbowman\s+(?:chrome\s+)?u(?:niversity)?\b(?!\s+(?:best|now))|\bbowman\s+u(?:niversity)?\s+chrome\b/i;

/** Bowman U's other products, printed in full. */
const BOWMAN_U_OTHER = /\bbowman\s+u(?:niversity)?\s+(?:best|now)\b|\bbowman(?:'?s)?\s+(?:best|now)\s+u(?:niversity)?\b/i;

/** "SAPPHIRE EDITION" printed with a Topps or Bowman set's name. */
const SAPPHIRE_EDITION = /\bsapphire\s+edition\b/i;

/** Bowman codes for Chrome prospects and prospect autos (in Bowman Chrome and in flagship Bowman), and codes only in Draft. */
const BOWMAN_CHROME_PREFIXES = new Set(["BCP", "BCPA", "CPA"]);
const BOWMAN_DRAFT_PREFIXES = new Set(["BD", "BDC", "CDA", "BDA"]);

/**
 * The set names both sides printed, best first. A name printed in full on either side
 * ("2024 TOPPS UPDATE SERIES", "PRIZM WNBA") beats a one-word logo guess, and the fuller name
 * beats the shorter one inside it (Topps Update over Topps, Upper Deck Series 1 over Upper Deck).
 */
export function mergedSetNames(sides: readonly RawCardRead[], cardNumber: string): string[] {
  const names = provenSetNames(sides, printedSetNames(sides, cardNumber));
  // "SAPPHIRE" anywhere on the card names the Sapphire Edition of a set that has one.
  const sapphire = names[0] ? sapphireOf(names[0]) : null;
  if (sapphire && sides.some((side) => side.lines.some((line) => SAPPHIRE_WORD.test(line)))) {
    return [sapphire, ...names.filter((name) => name !== sapphire)];
  }
  // "SAPPHIRE EDITION" on a Topps or Bowman set whose Sapphire Edition isn't on our list (Topps
  // Chrome Update): it is that other product, so the set stays open. Never the plain set.
  if (names[0] && !sapphire && !isSapphireSet(names[0]) && /^(?:topps|bowman)\b/i.test(names[0]) && sides.some((side) => side.lines.some((line) => SAPPHIRE_EDITION.test(line)))) {
    return [];
  }
  return names;
}

/** The sets that were read, without the ones the card's own text doesn't prove. */
function provenSetNames(sides: readonly RawCardRead[], names: string[]): string[] {
  return withoutLoneChrome(sides, withPrizmDraftPicks(sides, names));
}

/** The PRIZM logo is on both products: the back's product line says which. Cut off partway, the set stays open. */
function withPrizmDraftPicks(sides: readonly RawCardRead[], names: string[]): string[] {
  const said = sides.map((side) => prizmDraftPicksLine(side.lines));
  if (said.includes("named")) return ["Prizm Draft Picks", ...names.filter((name) => !words(name).includes("prizm"))];
  return said.includes("cut") ? [] : names;
}

/**
 * The one word CHROME is on Topps Chrome and Bowman Chrome alike. With no Topps or Bowman printed
 * anywhere on the card, a set guessed from that word alone is not proven: it stays open.
 */
function withoutLoneChrome(sides: readonly RawCardRead[], names: string[]): string[] {
  // The signed-card notice names Topps on a Bowman card too.
  const all = sides.flatMap((side) => side.lines);
  const onBowman = bowmanNotice(all);
  const lines = all.filter((line) => !onBowman(line));
  if (lines.some((line) => /\b(?:topps|bowman)\b/i.test(line) || toppsMarkLine(line) || gluedToppsMark(line))) return names;
  // "Topps Chrome Update" stands only when the card prints CHROME UPDATE itself.
  return names.filter((name) => {
    const own = words(name).filter((word) => word !== "topps" && word !== "bowman").join(" ");
    return !words(name).includes("chrome") || (own !== "chrome" && lines.some((line) => ` ${normInterest(line)} `.includes(` ${own} `)));
  });
}

function printedSetNames(sides: readonly RawCardRead[], cardNumber: string): string[] {
  const names: string[] = [];
  for (const name of sides.flatMap((side) => side.setNames)) if (!names.includes(name)) names.push(name);
  const printed = new Set(sides.flatMap((side) => side.printedSets ?? []));
  const within = (short: string, long: string) => {
    const a = words(short);
    const b = words(long);
    return b.length > a.length && a.every((word) => b.includes(word));
  };
  const rank = (name: string) => (printed.has(name) ? 0 : 1);
  const ordered = names
    .map((name, index) => ({ name, index }))
    .sort((a, b) => rank(a.name) - rank(b.name) || Number(within(a.name, b.name)) - Number(within(b.name, a.name)) || a.index - b.index)
    .map((item) => item.name);
  // "1ST BOWMAN" is on paper and Chrome alike, and flagship Bowman prints BCP Chrome Prospects and
  // CPA autos too. So with only the Bowman name printed, a BCP, BCPA or CPA code keeps Bowman first
  // and offers Bowman Chrome second; only "BOWMAN CHROME" printed makes it Chrome. A Draft code
  // (BD-1, BDC-12) is only in Bowman Draft.
  const prefix = /^([A-Z]+)-?/i.exec(cardNumber)?.[1]?.toUpperCase() ?? "";
  // College Bowman: the logo says so, or the card prints a school where a pro card prints its team,
  // on a Bowman card that is Chrome (the Chrome trademark line, or a BCP code). A school with
  // plain Bowman and nothing saying Chrome stays as it was read.
  const lines = sides.flatMap((side) => side.lines);
  const bowman = ordered.some((name) => name === "Bowman" || name === "Bowman Chrome") || lines.some((line) => /\bbowman\b/i.test(line));
  const chrome = lines.some((line) => /\bbowman\s+chrome\b/i.test(line)) || BOWMAN_CHROME_PREFIXES.has(prefix);
  // The school must be the card's team line (beside the name or the position), and Bowman U is
  // football and basketball only: any sign of baseball on either side rules the school rule out.
  const baseball = sides.some((side) => side.baseballSign || side.sportHint === "Baseball" || side.team?.sport === "Baseball");
  const school = sides.some((side) => Boolean(side.school) && side.schoolInHeader) && !sides.some((side) => side.team) && !baseball;
  if (lines.some((line) => BOWMAN_U_LOGO.test(line)) || (bowman && chrome && school)) {
    return ["Bowman U Chrome", ...ordered.filter((name) => name !== "Bowman U Chrome" && name !== "Bowman" && name !== "Bowman Chrome")];
  }
  // "BOWMAN UNIVERSITY BEST" and "BOWMAN U NOW" are their own products, not on our list: never Bowman's Best or Bowman.
  // Bowman U Best printed in full is that set (it has its own checklist); Bowman U Now stays open.
  if (lines.some((line) => BOWMAN_U_BEST.test(line))) return ["Bowman U Best", ...ordered.filter((name) => !/^bowman/i.test(name))];
  if (lines.some((line) => BOWMAN_U_OTHER.test(line))) return ordered.filter((name) => !/^bowman/i.test(name));
  // A college Bowman card with nothing saying Chrome: Bowman U has more than one product, so the set stays open.
  if (bowman && school) return ordered.filter((name) => name !== "Bowman" && name !== "Bowman Chrome");
  // Topps Update numbers its cards US1, US175 (US-175 later): a Topps card with a US code is Update.
  if (ordered[0] === "Topps" && prefix === "US" && /^US-?\d+$/i.test(cardNumber)) return ["Topps Update", ...ordered];
  if (ordered[0] === "Bowman") {
    if (BOWMAN_CHROME_PREFIXES.has(prefix) && !ordered.includes("Bowman Chrome")) return ["Bowman", "Bowman Chrome", ...ordered.slice(1)];
    if (BOWMAN_DRAFT_PREFIXES.has(prefix)) return ["Bowman Draft", ...ordered.filter((name) => name !== "Bowman Draft")];
  }
  return ordered;
}

function bestPlayerName(evidence: Evidence): string {
  // A looked-up name keeps its source's spelling ("De'Von Achane"), never re-cased.
  return evidence.players[0]?.name ?? evidence.lookedUp?.name ?? (evidence.playerText ? titleCase(evidence.playerText) : "");
}

/** The year, set and card # a scan read off the card: what the player lookup needs. Null when one is missing, or on a slab. */
export type ScanCardKey = { years: string[]; yearPrinted: boolean; setBrand: string; cardNumber: string; run: number | null; sport: string };

/** The years a card's checklist can be under: the printed year, or the © year and the one before it. */
function cardYears(evidence: Evidence): string[] {
  // The year printed beside the brand is the card's year. A © year alone can be the year after.
  const copyright = /^\d{4}$/.test(evidence.copyrightYear) ? evidence.copyrightYear : "";
  return evidence.yearLabel ? [evidence.yearLabel] : copyright ? [copyright, String(Number(copyright) - 1)] : [];
}

/**
 * No year printed, no © year and no stats: the year of the set whose checklist has this player at
 * this # (the card's own, or one bare number on its back). Exactly one year and #, or nothing changes.
 */
/**
 * A line that is only a year: "2025", "2025-26", "2025/26", or "2025." Trailing spaces and
 * punctuation do not count. "2025 TOPPS" and a © line are not only a year.
 */
function loneYearStart(line: string): string | null {
  const text = line.trim().replace(/[.,;:!?]+$/g, "").trim().replace("/", "-");
  const span = /^((?:19|20)\d{2})-(\d{2})$/.exec(text);
  if (span) return span[1];
  if (/^(?:19|20)\d{2}$/.test(text)) return text;
  return null;
}

/**
 * A year printed alone on the front or the back. When its year is not the one a checklist is about
 * to fill, that fill does not happen: the year stays open.
 */
function loneYearDisagrees(lines: readonly string[], yearLabel: string): boolean {
  const fill = /^(\d{4})/.exec(yearLabel)?.[1] ?? "";
  return lines.some((line) => {
    const start = loneYearStart(line);
    return start != null && start !== fill;
  });
}

function withYearFromChecklists(evidence: Evidence, checklists: readonly ChecklistProduct[], name: string, setBrand: string, lines: readonly string[] = []): Evidence {
  if (!evidence.sport) return evidence;
  const numbers = evidence.cardNumber ? [evidence.cardNumber] : evidence.backNumbers;
  // Base-set hits first: a later year's insert can reuse the number (2026 Topps' Mantle #311 tribute).
  const found = { base: new Set<string>(), any: new Set<string>() };
  for (const product of checklists) {
    if (product.sport.toLowerCase() !== evidence.sport.toLowerCase()) continue;
    for (const number of numbers) {
      for (const hit of playersAt([product], { yearLabel: product.yearLabel, setBrand, cardNumber: number, sport: evidence.sport })) {
        if (!namesAgree(hit.player, name)) continue;
        found.any.add(`${product.yearLabel}|${number}`);
        if (isBaseSection(hit.section)) found.base.add(`${product.yearLabel}|${number}`);
      }
    }
  }
  const pick = found.base.size === 1 ? found.base : found.base.size === 0 && found.any.size === 1 ? found.any : null;
  if (!pick) return evidence;
  const [yearLabel, cardNumber] = [...pick][0].split("|");
  if (loneYearDisagrees(lines, yearLabel)) return evidence;
  // The year came from the checklist, not from print. Likely, never sure.
  return { ...evidence, yearLabel, cardNumber, seasonFromChecklist: true };
}

/** "2024" is the 2024-25 season. */
function seasonStarting(start: number): string {
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}

/** Basketball or Hockey when the card's season has to be settled from its © year alone; "" otherwise. */
function seasonSport(evidence: Evidence): string {
  if (evidence.slab || evidence.yearLabel || !/^\d{4}$/.test(evidence.copyrightYear)) return "";
  const sport = evidence.players[0]?.sport ?? evidence.sport;
  if (sport !== "Basketball" && sport !== "Hockey") return "";
  const setBrand = evidence.setNames[0] ?? (evidence.setText ? titleCase(evidence.setText) : "");
  return /\bwnba\b/i.test(`${setBrand} ${evidence.setText ?? ""}`) ? "" : sport;
}

/**
 * A raw basketball or hockey card with no printed season, only a © year: the season starts in the
 * © year or the year before (© 2025 is 2024-25 or 2025-26). The checklists decide: the one season
 * whose checklist for this set has this player (at this card #, when one was read) is the card's.
 * Both seasons or neither: the year is left open, never guessed. With no checklist for the set in
 * either season there is nothing to check, and the © year's season stays as it was (likely).
 * A season the back's own stats already cover is ruled out first: the stats end the season before
 * the card's. A season never starts after the © year. The WNBA plays inside one year and is left alone.
 */
function withSeasonFromChecklists(evidence: Evidence, checklists: readonly ChecklistProduct[] | null | undefined): Evidence {
  const sport = seasonSport(evidence);
  if (!sport) return evidence;
  const setBrand = evidence.setNames[0] ?? (evidence.setText ? titleCase(evidence.setText) : "");
  // The back's stats end the season before the card's: a season they already cover is not the card's.
  const stats = /^\d{4}$/.test(evidence.statSeason ?? "") ? Number(evidence.statSeason) : null;
  if (stats != null && stats >= Number(evidence.copyrightYear) - 1) return evidence;
  const name = bestPlayerName(evidence);
  const copyright = Number(evidence.copyrightYear);
  const productsOf = (season: string) =>
    (checklists ?? []).filter((product) => product.sport.toLowerCase() === sport.toLowerCase() && sameChecklistProduct(product, { yearLabel: season, setBrand }));
  const lists = (season: string): boolean =>
    productsOf(season).some((product) => product.sections.some((section) => section.cards.some(([, player]) => namesAgree(player, name))));
  // The card's own #, or the bare numbers on its back (a # printed with no "No." beside it).
  const numbers = evidence.cardNumber ? [evidence.cardNumber] : evidence.backNumbers;
  const fits = (season: string): boolean => {
    if (numbers.length === 0) return lists(season);
    return numbers.some((cardNumber) => playersAt(productsOf(season), { yearLabel: season, setBrand, cardNumber, sport }).some((hit) => namesAgree(hit.player, name)));
  };
  const [later, earlier] = [seasonStarting(copyright), seasonStarting(copyright - 1)];
  // No checklist for this set in either season (or no player or set to look up): nothing to check
  // against, so the © year's season stays as it was, likely.
  if (!name || !setBrand || (productsOf(later).length === 0 && productsOf(earlier).length === 0)) return evidence;
  const fitting = [later, earlier].filter(fits);
  if (fitting.length === 1) {
    return { ...evidence, yearOpen: false, yearLabel: fitting[0], seasonFromChecklist: true };
  }
  // A # was read that neither season's checklist puts him at, and only the © year's season can be
  // checked at all (no checklist for the season before): its checklist lists him, so the © year's
  // season stays as it was, likely. Nothing points to the earlier season.
  if (fitting.length === 0 && numbers.length > 0 && productsOf(earlier).length === 0 && lists(later)) return evidence;
  return { ...evidence, yearOpen: true };
}

/** The year a card with no printed or © year is, by its stats: the season after the last one listed. Only ever checked against a checklist. */
function statYear(evidence: Evidence): string {
  const season = evidence.statSeason || evidence.seasonCell || "";
  return !evidence.yearLabel && !evidence.copyrightYear && /^\d{4}$/.test(season) ? String(Number(season) + 1) : "";
}

/**
 * A plain Topps back with no printed or © year, numbered to a year: flagship Topps numbers its Gold
 * to the year (/2026 is 2026 Topps, 2026-27 in basketball). Only ever checked against a checklist.
 */
function runYear(evidence: Evidence): string {
  const run = evidence.serial?.run ?? "";
  return evidence.toppsBack && !evidence.yearLabel && !evidence.copyrightYear && /^(?:19[5-9]\d|20[0-4]\d)$/.test(run) ? run : "";
}

/** The years to load and check checklists for: the card's own, else a run that is a year, else the one its stats point to. */
function checklistYears(evidence: Evidence): string[] {
  const years = cardYears(evidence);
  if (years.length > 0) return years;
  const fromRun = runYear(evidence);
  const fromStats = statYear(evidence);
  return fromRun ? [fromRun] : fromStats ? [fromStats] : [];
}

function cardKeyOf(evidence: Evidence): ScanCardKey | null {
  if (evidence.slab) return null;
  // The set as read, or the product the back's own product line names (a set our list doesn't have).
  const setBrand = evidence.setNames[0] ?? (evidence.setText ? titleCase(evidence.setText) : "");
  if (!setBrand || !evidence.cardNumber) return null;
  const years = cardYears(evidence);
  if (years.length === 0) return null;
  const run = evidence.serial ? Number(evidence.serial.run) : null;
  return { years, yearPrinted: Boolean(evidence.yearLabel), setBrand, cardNumber: evidence.cardNumber, run: Number.isFinite(run) ? run : null, sport: evidence.sport };
}

/**
 * A slab's label with a number alone on a line and no card # ("238", its "#" unread): the card #
 * when the checklist for the label's year and set has the label's own player at that number.
 * Anything else leaves the # open. Never a number the checklist doesn't put him at.
 */
function withLabelNumber(evidence: Evidence, checklists: readonly ChecklistProduct[] | null | undefined): Evidence {
  if (!evidence.slab || evidence.cardNumber || !evidence.labelBareNumber || !checklists?.length) return evidence;
  const name = bestPlayerName(evidence);
  const setBrand = evidence.setNames[0] ?? "";
  if (!name || !setBrand || !evidence.yearLabel) return evidence;
  const hits = playersAt(checklists, { yearLabel: evidence.yearLabel, setBrand, cardNumber: evidence.labelBareNumber, sport: evidence.sport || undefined });
  // A number from 1 to 10 is shaped like a grade or a jersey number: an insert or autograph section never confirms it.
  const confirms = evidence.labelBareNumberBaseOnly ? hits.filter((hit) => isBaseSection(hit.section)) : hits;
  return confirms.some((hit) => namesAgree(hit.player, name)) ? { ...evidence, cardNumber: evidence.labelBareNumber } : evidence;
}

/**
 * A slab's label names the insert on its variety line ("DOWNTOWN"), which is not a parallel. When
 * the checklist has the label's player at the label's card # in a section whose whole name is on
 * that line, that section is the card's insert and its words come off the parallel. The longest
 * such name wins ("Super Bowl Downtown" over "Downtown"); two as long, and nothing is taken.
 */
function withLabelInsert(evidence: Evidence, checklists: readonly ChecklistProduct[] | null | undefined): Evidence {
  const attach = (next: Evidence): Evidence => {
    const lists = labelVersionLists(next, checklists);
    return lists.length === 1 ? { ...next, listedVersions: lists[0] } : next;
  };
  if (!evidence.slab || evidence.versionPicked || !evidence.cardNumber || evidence.parallelWords.length === 0 || !checklists?.length) return attach(evidence);
  const name = bestPlayerName(evidence);
  const setBrand = evidence.setNames[0] ?? "";
  if (!name || !setBrand || !evidence.yearLabel) return attach(evidence);
  const sectionWords = (section: string) => words(section).filter((word) => !FLAG_WORDS.has(word));
  const named = playersAt(checklists, { yearLabel: evidence.yearLabel, setBrand, cardNumber: evidence.cardNumber, sport: evidence.sport || undefined })
    .filter((hit) => !isBaseSection(hit.section) && !NOT_INSERT_NAME.test(hit.section) && namesAgree(hit.player, name))
    .map((hit) => ({ section: hit.section, own: sectionWords(hit.section) }))
    .filter(({ own }) => own.length > 0 && own.every((word) => evidence.parallelWords.includes(word)));
  if (named.length === 0) return attach(evidence);
  const longest = Math.max(...named.map(({ own }) => own.length));
  const picked = [...new Set(named.filter(({ own }) => own.length === longest).map(({ section }) => section))];
  if (picked.length !== 1) return attach(evidence);
  const own = sectionWords(picked[0]);
  const rest = evidence.parallelWords.filter((word) => !own.includes(word));
  return attach({ ...evidence, insertSection: picked[0].replace(/[!?.]+$/, "").trim(), parallelWords: rest, ...(rest.length === 0 ? { insertOnLabel: true } : {}) });
}

/**
 * A slab's year, set and card # off its label, when it printed a name our player list has only
 * under another spelling (or not at all): the checklist can back that name (withLookedUpPlayer).
 * Null on a raw card, and on a slab whose name the list already matched exactly.
 */
function slabCardKey(evidence: Evidence): ScanCardKey | null {
  if (!evidence.slab || !evidence.yearLabel || !evidence.cardNumber) return null;
  const setBrand = evidence.setNames[0] ?? "";
  if (!setBrand || evidence.players.some((hit) => hit.score === 1)) return null;
  if (!evidence.playerText && evidence.players.length === 0) return null;
  return { years: [evidence.yearLabel], yearPrinted: true, setBrand, cardNumber: evidence.cardNumber, run: null, sport: evidence.sport };
}

/** The card a scan read (year, set, card #), so its checklist can be loaded before ranking. */
/** Which checklist files a scan needs: its year and set. */
export type ScanChecklistKey = { years: string[]; setBrand: string; sport: string; allYears?: boolean; family?: "topps" | "bowman" };

/** Plain Topps backs are read for these sports only: baseball's Topps backs are left as they were. */
const TOPPS_BACK_SPORTS = new Set(["Basketball", "Football"]);

/** A plain Topps back with what the Topps checklists need: the player, the card's sport, a year and a card # (or one bare number). */
function toppsBackReady(evidence: Evidence, years: readonly string[]): boolean {
  return (
    Boolean(evidence.toppsBack) &&
    !evidence.setNames[0] &&
    Boolean(bestPlayerName(evidence)) &&
    TOPPS_BACK_SPORTS.has(toppsBackSport(evidence)) &&
    years.length > 0
  );
}

/**
 * The sport for a plain Topps back: the card's own (a team, a position, a league mark), else the
 * sport of the player whose nameplate the card printed. Inserts often print no team or position.
 */
function toppsBackSport(evidence: Evidence): string {
  return evidence.sport || (evidence.playerLocked ? (evidence.players[0]?.sport ?? "") : "");
}

/**
 * The year and set to load checklists for. The card # isn't needed here: with a player read and a
 * bare number on the back, the checklist is what can tell that number is the card # (withChecklistNumber).
 */
export function scanChecklistKey(read: ScanRead, directory: readonly IndexedDirectoryPlayer[]): ScanChecklistKey | null {
  const card = scanCardKey(read, directory);
  if (card) return card;
  const evidence = evidenceFrom(read, directory);
  const slabCard = slabCardKey(evidence);
  if (slabCard) return { years: slabCard.years, setBrand: slabCard.setBrand, sport: slabCard.sport };
  // A slab whose label left something its checklist can settle: a number with no "#" (is it his
  // card #?), or variety words that may be the name of the insert his card # is in.
  if (evidence.slab) {
    const setBrand = evidence.setNames[0] ?? "";
    const settles = Boolean(evidence.labelBareNumber) || (Boolean(evidence.cardNumber) && evidence.parallelWords.length > 0);
    if (!setBrand || !evidence.yearLabel || !bestPlayerName(evidence) || !settles) return null;
    return { years: [evidence.yearLabel], setBrand, sport: evidence.sport || evidence.players.find((hit) => hit.score === 1)?.sport || "" };
  }
  const years = checklistYears(evidence);
  // No set read, but a paper prospect code (BP-27): only Bowman prints those. Load its lists to check.
  if (!evidence.slab && !evidence.setNames[0] && bestPlayerName(evidence) && isPaperProspectCode(evidence.cardNumber)) {
    return { years, setBrand: PAPER_PROSPECT_SET, sport: evidence.sport || "Baseball", ...(years.length === 0 ? { allYears: true } : {}) };
  }
  // No set read, but a chrome prospect code (BCP-220) and a year: Bowman and Bowman Chrome both print
  // those. Load every Bowman product for the year to find the one with him at this code.
  // No year either: every year of those products. The set and the year are named only when one row fits.
  if (!evidence.slab && !evidence.setNames[0] && bestPlayerName(evidence) && isChromeProspectCode(evidence.cardNumber)) {
    if (years.length === 0) return { years: [], setBrand: "Bowman Chrome", sport: evidence.sport || "", family: "bowman", allYears: true };
    return { years, setBrand: PAPER_PROSPECT_SET, sport: evidence.sport || "Baseball", family: "bowman" };
  }
  // No set read, a back that signs only Topps: every Topps product for the year, to find the one with him at this #.
  if (!evidence.slab && toppsBackReady(evidence, years)) return { years, setBrand: "Topps", sport: toppsBackSport(evidence), family: "topps" };
  // The same back with a name printed that we don't list, and nothing giving the sport: each sport's
  // flagship Topps for those years, to find the one with that name at this # (withPlayerFromToppsNumber).
  if (toppsNumberReady(evidence, years)) return { years, setBrand: "Topps", sport: "", family: "topps" };
  // The set as read, or the product the back's own product line names.
  const setBrand = evidence.setNames[0] ?? (evidence.setText ? titleCase(evidence.setText) : "");
  if (evidence.slab || !setBrand) return null;
  // No name read: a bare back number can still be the card # when the checklist's player there is on the team the card printed.
  if (!bestPlayerName(evidence)) return years.length > 0 && evidence.teamName && numbersToCheck(evidence).length > 0 ? { years, setBrand, sport: evidence.sport } : null;
  // No year at all: every year of the set, in the sport the card names, to find the one with him at this #.
  // A letter code with the set read and the sport not (1ST BOWMAN, BP-27, the team missed): every
  // sport's file for that set. A plain number still needs the sport. A jersey is not a letter code.
  if (years.length === 0) {
    const letterCode = /[a-z]/i.test(evidence.cardNumber);
    if (!evidence.cardNumber && evidence.backNumbers.length === 0) return null;
    if (!evidence.sport && !(letterCode && bestPlayerName(evidence))) return null;
    return { years: [], setBrand, sport: evidence.sport || "", ...(letterCode ? { allYears: true } : {}) };
  }
  // Worth a load only when the checklist can settle something: a bare back number, or a year by the stats.
  // A back read cell by cell (a stat table) counts too: its numbers are checked, never trusted.
  // So does a basketball or hockey card with only a © year: the checklists say which of its two seasons it is.
  const season = seasonSport(evidence);
  // And a code printed where the card # goes, or a Select card's level.
  const printed = !evidence.cardNumber && (Boolean(evidence.printedCodes?.length) || Boolean(evidence.printedLevel));
  if (numbersToCheck(evidence).length === 0 && !(statYear(evidence) && evidence.cardNumber) && !season && !printed) return null;
  return { years, setBrand, sport: evidence.sport || season };
}

/** The one set that prints paper prospect codes (BP-27). Bowman Chrome's are BCP-, Bowman Draft's BD-. */
const PAPER_PROSPECT_SET = "Bowman";

function isPaperProspectCode(cardNumber: string): boolean {
  return /^BP-?\d{1,3}$/i.test(cardNumber.trim());
}

/**
 * The logo didn't read, but the card prints a BP- code and its player's name: it is Bowman once a
 * Bowman checklist has this player at that code, for the card's year when it printed one. Never on
 * the code alone, and never when the checklists put someone else there.
 */
function withSetFromProspectCode(evidence: Evidence, checklists: readonly ChecklistProduct[], name: string): Evidence {
  if (evidence.setNames[0] || !name || !isPaperProspectCode(evidence.cardNumber)) return evidence;
  const years = checklistYears(evidence);
  const backed = checklists.some(
    (product) =>
      (years.length === 0 || years.includes(product.yearLabel)) &&
      playersAt([product], { yearLabel: product.yearLabel, setBrand: PAPER_PROSPECT_SET, cardNumber: evidence.cardNumber, sport: product.sport }).some((hit) =>
        namesAgree(hit.player, name),
      ),
  );
  if (!backed) return evidence;
  return { ...evidence, setNames: [PAPER_PROSPECT_SET], sport: evidence.sport || "Baseball" };
}

/** BCP-220: a chrome prospect code. Bowman and Bowman Chrome both print them, never the same one in a year. */
function isChromeProspectCode(cardNumber: string): boolean {
  return /^BCP-?\d{1,3}$/i.test(cardNumber.trim());
}

/**
 * The logo didn't read, but the card prints a BCP- code, its player's name and a year. Bowman and
 * Bowman Chrome both print BCP- codes, so the set is the one Bowman product whose checklist, for
 * the card's own year, has this player at that code. Two products with him there, none, or only
 * the year before: the set stays open. A Sapphire Edition repeats its set's codes and is not
 * counted: it is offered as a pick, as when the logo reads.
 */
function withSetFromChromeProspectCode(evidence: Evidence, checklists: readonly ChecklistProduct[], name: string, lines: readonly string[] = []): Evidence {
  if (evidence.slab || evidence.setNames[0] || !name || !isChromeProspectCode(evidence.cardNumber)) return evidence;
  const years = checklistYears(evidence);
  // No year printed: the same rule across every loaded year. One set and one year, or it stays open.
  if (years.length === 0) return withChromeCodeAnyYear(evidence, checklists, name, lines);
  const sport = evidence.sport || "Baseball";
  const found = new Map<string, { setBrand: string; yearLabel: string }>();
  for (const product of checklists) {
    if (!/^bowmans?\b/.test(productPhrase(product.product)) || isSapphireSet(product.product)) continue;
    if (product.sport.toLowerCase() !== sport.toLowerCase()) continue;
    if (!years.some((yearLabel) => sameSeason(product.yearLabel, yearLabel))) continue;
    const at = playersAt([product], { yearLabel: product.yearLabel, setBrand: product.product, cardNumber: evidence.cardNumber, sport: product.sport });
    if (at.some((hit) => namesAgree(hit.player, name))) found.set(`${productPhrase(product.product)}|${product.yearLabel}`, { setBrand: product.product, yearLabel: product.yearLabel });
  }
  if (found.size !== 1) return evidence;
  const [pick] = found.values();
  // Only the card's own year: a code that is his in the year before the © names nothing.
  if (!sameSeason(pick.yearLabel, years[0])) return evidence;
  return { ...evidence, setNames: [pick.setBrand], sport };
}

/**
 * No year anywhere, and a BCP- code. The set is the one Bowman product that has this player at
 * that code, and the year is that product's year. Two products, two years, or none: both stay open.
 * A Sapphire Edition is not a second set. The sport is not assumed: two sports, and it stays open.
 */
function withChromeCodeAnyYear(evidence: Evidence, checklists: readonly ChecklistProduct[], name: string, lines: readonly string[] = []): Evidence {
  const found = new Map<string, { setBrand: string; yearLabel: string; sport: string }>();
  for (const product of checklists) {
    if (!/^bowmans?\b/.test(productPhrase(product.product)) || isSapphireSet(product.product)) continue;
    if (evidence.sport && product.sport.toLowerCase() !== evidence.sport.toLowerCase()) continue;
    const at = playersAt([product], { yearLabel: product.yearLabel, setBrand: product.product, cardNumber: evidence.cardNumber, sport: product.sport });
    if (at.some((hit) => namesAgree(hit.player, name))) {
      found.set(`${productPhrase(product.product)}|${product.yearLabel}`, { setBrand: product.product, yearLabel: product.yearLabel, sport: product.sport });
    }
  }
  if (found.size !== 1) return evidence;
  const [pick] = found.values();
  if (loneYearDisagrees(lines, pick.yearLabel)) return evidence;
  // The year and the set came from the checklist, not from print. Likely, never sure.
  return { ...evidence, setNames: [pick.setBrand], yearLabel: pick.yearLabel, sport: evidence.sport || pick.sport, seasonFromChecklist: true };
}

/**
 * The set and a letter code were read, and the year was not, and the team did not name the sport.
 * The year is the one loaded year of that set that has this player at that code. A second year,
 * a second sport, or a code that is not his: the year stays open. A plain number is not read here.
 */
function withYearFromReadCode(evidence: Evidence, checklists: readonly ChecklistProduct[], name: string, setBrand: string, lines: readonly string[] = []): Evidence {
  if (evidence.yearLabel || evidence.sport || !setBrand || !/[a-z]/i.test(evidence.cardNumber)) return evidence;
  const found = new Map<string, { yearLabel: string; sport: string }>();
  for (const product of checklists) {
    if (!sameChecklistProduct(product, { yearLabel: product.yearLabel, setBrand })) continue;
    const at = playersAt([product], { yearLabel: product.yearLabel, setBrand, cardNumber: evidence.cardNumber, sport: product.sport });
    if (!at.some((hit) => namesAgree(hit.player, name))) continue;
    found.set(`${product.yearLabel}|${product.sport.toLowerCase()}`, { yearLabel: product.yearLabel, sport: product.sport });
  }
  const years = new Set([...found.values()].map((hit) => hit.yearLabel));
  const sports = new Set([...found.values()].map((hit) => hit.sport.toLowerCase()));
  if (years.size !== 1 || sports.size !== 1) return evidence;
  const [pick] = found.values();
  if (loneYearDisagrees(lines, pick.yearLabel)) return evidence;
  // The year came from the checklist, not from print. Likely, never sure.
  return { ...evidence, yearLabel: pick.yearLabel, sport: pick.sport, seasonFromChecklist: true };
}

/**
 * A plain Topps back (basketball, football): it signs "© 2025 THE TOPPS COMPANY" and names no
 * product. Flagship, Chrome, Update and Finest backs can all read that way, so the set is the one
 * Topps product whose checklist, for the © year or the year before (or the year the card printed),
 * has this player at this card #. Two products with him there (flagship #201 and Finest's #201),
 * or none: the set stays open. The year becomes that checklist's year only when none was printed.
 */
function withSetFromToppsBack(evidence: Evidence, checklists: readonly ChecklistProduct[], name: string): Evidence {
  const years = checklistYears(evidence);
  if (!toppsBackReady(evidence, years)) return evidence;
  /** Every Topps-made product for those years that lists him at all, Hoops and Bowman included. */
  const listsAny = new Map<string, { setBrand: string; yearLabel: string }>();
  const settled = settleToppsBack(evidence, checklists, name, years, listsAny);
  if (settled.next.setNames[0]) return settled.next;
  const setChoices = toppsSetChoices([...listsAny.values()], settled.at, years);
  return setChoices.length > 1 ? { ...settled.next, setChoices } : settled.next;
}

const toppsNamed = (setBrand: string) => /^topps\b/.test(productPhrase(setBrand));

/**
 * The sets a plain Topps back could be, one row each, when its set stayed open and two or more
 * Topps-made sets list the player for the years read. Order: the sets with him at the card # read
 * first, the © year's season before the year before, a set named Topps before Hoops or Bowman.
 * When a set named Topps has him at that #, Hoops and Bowman go last and are marked (otherBrand).
 */
function toppsSetChoices(
  lists: readonly { setBrand: string; yearLabel: string }[],
  at: readonly { setBrand: string; yearLabel: string; cardNumber: string }[],
  years: readonly string[],
): SetChoice[] {
  const rows = lists.map((set, index) => {
    const numbers = [...new Set(at.filter((hit) => hit.setBrand === set.setBrand && hit.yearLabel === set.yearLabel).map((hit) => hit.cardNumber))];
    // Two of his numbers in one set can't say which is the card: that set's # stays open.
    return { ...set, cardNumber: numbers.length === 1 ? numbers[0] : "", atNumber: numbers.length > 0, index };
  });
  const toppsAtNumber = rows.some((row) => row.atNumber && toppsNamed(row.setBrand));
  const other = (row: (typeof rows)[number]) => toppsAtNumber && !toppsNamed(row.setBrand);
  const firstYear = (row: (typeof rows)[number]) => Boolean(years[0]) && sameSeason(row.yearLabel, years[0]);
  return rows
    .sort(
      (a, b) =>
        Number(other(a)) - Number(other(b)) ||
        Number(b.atNumber) - Number(a.atNumber) ||
        Number(firstYear(b)) - Number(firstYear(a)) ||
        Number(toppsNamed(b.setBrand)) - Number(toppsNamed(a.setBrand)) ||
        a.index - b.index,
    )
    .map((row) => ({ setBrand: row.setBrand, yearLabel: row.yearLabel, cardNumber: row.cardNumber, ...(other(row) ? { otherBrand: true as const } : {}) }));
}

/** withSetFromToppsBack's own work: the evidence with the set named when the checklists settle it, and every set that has him at a # the back read. */
function settleToppsBack(
  evidence: Evidence,
  checklists: readonly ChecklistProduct[],
  name: string,
  years: readonly string[],
  listsAny: Map<string, { setBrand: string; yearLabel: string }>,
): { next: Evidence; at: { setBrand: string; yearLabel: string; cardNumber: string }[] } {
  // The read # first, then the loose codes: "RC" over "3" is RC-3 when only that is his. A # read
  // as a bare number on a line of its own is one of the back's bare numbers, no surer than the rest.
  const read = evidence.cardNumber && !evidence.numberBare ? [evidence.cardNumber] : [...(evidence.cardNumber ? [evidence.cardNumber] : []), ...numbersToCheck(evidence)];
  const numbers = [...new Set([...read, ...evidence.codeHints])];
  // A plain number read after a "#" or "No." ("#1"). A Topps back prints its card # bare, so on one
  // this is often something else: the round he was drafted in, a rank, a jersey. The checklist says
  // which. A code (NL-22) is the card's own and is never second-guessed here.
  const hashNumber = Boolean(evidence.cardNumber) && !evidence.numberBare && /^\d+$/.test(evidence.cardNumber);
  const bare = hashNumber ? numbersToCheck(evidence).filter((number) => !numbers.includes(number)) : [];
  const foundBare = new Map<string, { setBrand: string; yearLabel: string; cardNumber: string }>();
  const sport = toppsBackSport(evidence);
  const found = new Map<string, { setBrand: string; yearLabel: string; cardNumber: string }>();
  /** Every Topps product for those years that lists him at all. */
  const lists = new Map<string, { setBrand: string; yearLabel: string }>();
  // Numbered to the year (0295/2026): flagship Topps prints that run on its base cards only (Gold),
  // so the card is his base card in the flagship set of that year.
  const run = evidence.serial?.run ?? "";
  const yearRun = /^(?:19[5-9]\d|20[0-4]\d)$/.test(run) ? Number(run) : null;
  const yearBase = new Map<string, { setBrand: string; yearLabel: string; cardNumber: string }>();
  for (const product of checklists) {
    if (!toppsMade(product)) continue;
    if (product.sport.toLowerCase() !== sport.toLowerCase()) continue;
    if (!years.some((yearLabel) => sameSeason(product.yearLabel, yearLabel))) continue;
    // Bowman and Hoops backs print their own names: only a product named Topps can be a plain back's set.
    if (product.sections.some((section) => section.cards.some(([, player]) => namesAgree(player, name)))) {
      const listed = { setBrand: product.product, yearLabel: product.yearLabel };
      listsAny.set(`${productPhrase(product.product)}|${product.yearLabel}`, listed);
      if (toppsNamed(product.product)) lists.set(`${productPhrase(product.product)}|${product.yearLabel}`, listed);
    }
    if (yearRun != null && productPhrase(product.product) === "topps" && startYear(product.yearLabel) === yearRun) {
      for (const section of product.sections) {
        if (!plainBaseSection(section.name)) continue;
        for (const [cardNumber, player] of section.cards) {
          if (namesAgree(player, name)) yearBase.set(`${product.yearLabel}|${checklistNumberKey(cardNumber)}`, { setBrand: product.product, yearLabel: product.yearLabel, cardNumber });
        }
      }
    }
    for (const cardNumber of [...numbers, ...bare]) {
      const at = playersAt([product], { yearLabel: product.yearLabel, setBrand: product.product, cardNumber, sport: product.sport });
      if (at.some((hit) => namesAgree(hit.player, name))) {
        (bare.includes(cardNumber) ? foundBare : found).set(`${productPhrase(product.product)}|${product.yearLabel}|${cardNumber}`, { setBrand: product.product, yearLabel: product.yearLabel, cardNumber });
      }
    }
  }
  // The "#1" is not his in any Topps product for those years, and exactly one bare number on the
  // back is (277): that is the card #, as it would be had the "#1" never read. Two of his rows, or
  // one that only Bowman or Hoops has him at: nothing is picked here.
  const at = [...found.values(), ...foundBare.values()];
  const open = { next: evidence, at };
  if (hashNumber && found.size === 0 && foundBare.size === 1) {
    const [pick] = foundBare.values();
    if (toppsNamed(pick.setBrand)) {
      return { next: { ...evidence, setNames: [pick.setBrand], cardNumber: pick.cardNumber, numberBare: true, yearLabel: evidence.yearLabel || pick.yearLabel, sport: evidence.sport || sport }, at };
    }
  }
  // His one base card in that flagship set is the card, unless the card printed another # with "#" or "No.".
  if (found.size !== 1 && yearBase.size === 1 && !(evidence.cardNumber && !evidence.numberBare)) {
    const [base] = yearBase.values();
    return { next: { ...evidence, setNames: [base.setBrand], cardNumber: base.cardNumber, numberBare: false, yearLabel: evidence.yearLabel || base.yearLabel, sport: evidence.sport || sport }, at };
  }
  // Two of his rows among the back's bare numbers (92 and 257) can't say which is the card: open.
  if (found.size !== 1) {
    // None of the back's numbers is his, and one Topps product alone lists him for those years (a
    // rookie's first set, or the flagship a /2026 run points to): that is the year and set, and the
    // card # stays open for him to be picked from that list. A bare number that isn't his there (a
    // stat, a licence code read as "1622") is never the card #.
    if (found.size > 0 || foundBare.size > 0 || lists.size !== 1) return open;
    const [only] = lists.values();
    // A code the card printed (XX-12) is its own: the set stays open rather than drop it. A plain
    // "#1" that is not his there is dropped like a bare number: a # with no set names no card, and
    // "2026-27 #1" was the wrong card. He is picked from that set's list instead.
    if (evidence.cardNumber && !evidence.numberBare && !hashNumber) return open;
    return { next: { ...evidence, setNames: [only.setBrand], cardNumber: "", numberBare: false, yearLabel: evidence.yearLabel || only.yearLabel, sport: evidence.sport || sport }, at };
  }
  const [pick] = found.values();
  // Bowman and Hoops backs print their own names: a plain back that only one of them fits stays open.
  if (!toppsNamed(pick.setBrand)) return open;
  return { next: { ...evidence, setNames: [pick.setBrand], cardNumber: pick.cardNumber, yearLabel: evidence.yearLabel || pick.yearLabel, sport: evidence.sport || sport }, at };
}

/** The levels Panini Select prints on the back of its base cards, each with card #s of its own. */
const SELECT_LEVELS = ["concourse", "premier", "courtside", "mezzanine", "diamond", "field", "club", "suite"];

/**
 * The level a Select back prints on a line of its own: "COURTSIDE", "PREMIER LEVEL", or the end of one
 * with its start unread ("RTSIDE"). "" for none, or for two.
 */
function printedLevel(back: RawCardRead | null | undefined, setNames: readonly string[]): string {
  if (!back || setNames[0] !== "Panini Select") return "";
  const found = new Set<string>();
  for (const line of back.lines) {
    const word = /^([A-Z]+)(?: LEVEL)?$/.exec(line.trim())?.[1].toLowerCase() ?? "";
    if (!word) continue;
    for (const level of SELECT_LEVELS) if (word === level || (word.length >= 6 && level.endsWith(word))) found.add(level);
  }
  return found.size === 1 ? [...found][0] : "";
}

/**
 * A Select back that prints its level, with the card # unread: his one card in that level's base
 * section is the card #. Each level numbers its cards on its own, so the level picks between them.
 * Base cards only: never a signed or relic card, or one that prints the name of an insert he is in
 * ("DIAMOND" over "ACTION" over "SIGNATURES").
 */
function withNumberFromLevel(evidence: Evidence, checklists: readonly ChecklistProduct[], name: string, lines: readonly string[]): Evidence {
  if (!evidence.printedLevel || evidence.isAuto || evidence.isRelic || evidence.cardNumber || !name || !evidence.players.some((hit) => hit.score === 1)) return evidence;
  const years = checklistYears(evidence);
  if (years.length !== 1) return evidence;
  const printed = new Set(lines.filter((line) => line.split(/\s+/).length <= 4).flatMap(words));
  const found = new Set<string>();
  for (const product of productsForCard(evidence, checklists, years)) {
    for (const section of product.sections) {
      if (!isBaseSection(section.name) && words(section.name).every((word) => printed.has(word)) && section.cards.some(([, player]) => namesAgree(player, name))) return evidence;
      if (!new RegExp(`^base ${evidence.printedLevel}(?: level)?$`, "i").test(section.name.trim())) continue;
      for (const [number, player] of section.cards) if (namesAgree(player, name)) found.add(number);
    }
  }
  return found.size === 1 ? { ...evidence, cardNumber: [...found][0], numberFromFront: false } : evidence;
}

/** Letters and digits a camera swaps, as one: 81BK-F0 is 81BK-FO. */
function lookAlikeKey(code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/[OQ]/g, "0").replace(/[IL]/g, "1").replace(/S/g, "5").replace(/B/g, "8").replace(/Z/g, "2");
}

/**
 * A code the back prints where its card # goes. With this set's checklist loaded, the one that lists
 * this player is the card #: as printed, or with a letter and a digit that look alike swapped when no
 * one has the code as read. A checklist that numbers its signed cards 1, 2, 3 can't check a letter code:
 * then only a signed, relic or numbered card's, in the card #'s own place, ending in this player's
 * initials and a letter more (SSS-TWN for Tyler Warren). A list that has letter codes and not this one
 * says it was misread (RBA-MNA for RRA-MNA), and with no list nothing says it wasn't: both stay open.
 */
function withPrintedCode(evidence: Evidence, checklists: readonly ChecklistProduct[], name: string): Evidence {
  const codes = evidence.printedCodes ?? [];
  if (codes.length === 0 || !name || !evidence.players.some((hit) => hit.score === 1) || (evidence.cardNumber && !evidence.numberFromFront)) return evidence;
  const years = checklistYears(evidence);
  const cards = productsForCard(evidence, checklists, years).flatMap((product) => product.sections.flatMap((section) => section.cards));
  const his = cards.filter(([, player]) => namesAgree(player, name)).map(([number]) => number);
  const listed = (code: string) => cards.some(([number]) => checklistNumberKey(number) === checklistNumberKey(code));
  const found = new Set<string>();
  for (const { code } of codes) {
    const exact = his.filter((number) => checklistNumberKey(number) === checklistNumberKey(code));
    const alike = listed(code) ? [] : his.filter((number) => /[a-z]/i.test(number) && lookAlikeKey(number) === lookAlikeKey(code));
    for (const number of exact.length > 0 ? exact : alike) found.add(number);
  }
  if (found.size === 1) return { ...evidence, cardNumber: [...found][0], numberFromFront: false };
  if (found.size > 1 || !his.length || !(evidence.isAuto || evidence.isRelic || evidence.serial)) return evidence;
  if (cards.some(([number]) => LETTERS_CODE.test(number))) return evidence;
  const [first, last] = initialsOf(name);
  const own = codes.filter(({ code, placed }) => {
    const [prefix, end] = code.split("-");
    return placed && !listed(code) && !readsAsWord(code) && /^[A-Z]{2,5}$/.test(prefix) && /^[A-Z]{3}$/.test(end) && end[0] === first && end.slice(1).includes(last);
  });
  return own.length === 1 ? { ...evidence, cardNumber: own[0].code, numberFromFront: false } : evidence;
}

/** The back's bare numbers a checklist may check: the one or two a clean back prints, and the rest with the stat cells dropped. */
function numbersToCheck(evidence: Evidence): string[] {
  return [...new Set([...evidence.backNumbers, ...(evidence.checklistNumbers ?? [])])];
}

/** A plain Topps back, a card # (or one bare number), a year, a printed name our list doesn't have, and no sport read. */
function toppsNumberReady(evidence: Evidence, years: readonly string[]): boolean {
  return (
    !evidence.slab &&
    Boolean(evidence.toppsBack) &&
    !evidence.setNames[0] &&
    years.length > 0 &&
    !toppsBackSport(evidence) &&
    Boolean(evidence.playerText) &&
    !evidence.players.some((hit) => hit.score === 1) &&
    (Boolean(evidence.cardNumber) || evidence.backNumbers.length > 0)
  );
}

/** Every run of two or three words in a printed line: "DARRYN PETERSON UTA" holds "Darryn Peterson". */
function nameGrams(text: string): string[] {
  const parts = text.trim().split(/\s+/).filter(Boolean);
  const grams: string[] = [];
  for (const size of [3, 2]) for (let start = 0; start + size <= parts.length; start += 1) grams.push(parts.slice(start, start + size).join(" "));
  return grams;
}

/**
 * A plain Topps back with no sport read and a printed name we don't list (a new rookie, or a name
 * with something glued on): the flagship Topps checklists for the © year and the year before are
 * asked who is at this card #. Exactly one row, across every sport, whose player is a name the card
 * printed (two or three of its words in a row): that is the player, the sport, the set and the
 * season. None or two: nothing changes. Never a player the card didn't print.
 */
function withPlayerFromToppsNumber(evidence: Evidence, checklists: readonly ChecklistProduct[] | null | undefined, directory: readonly IndexedDirectoryPlayer[]): Evidence {
  const years = checklistYears(evidence);
  if (!checklists?.length || !toppsNumberReady(evidence, years)) return evidence;
  const numbers = evidence.cardNumber ? [evidence.cardNumber] : evidence.backNumbers;
  const grams = nameGrams(evidence.playerText);
  const found = new Map<string, { hit: ChecklistHit; product: ChecklistProduct; cardNumber: string }>();
  for (const product of checklists) {
    if (!toppsMade(product) || !years.some((yearLabel) => sameSeason(product.yearLabel, yearLabel))) continue;
    for (const cardNumber of numbers) {
      for (const hit of playersAt([product], { yearLabel: product.yearLabel, setBrand: product.product, cardNumber, sport: product.sport })) {
        if (!isBaseSection(hit.section) || !grams.some((gram) => namesAgree(gram, hit.player))) continue;
        found.set(`${product.sport}|${product.yearLabel}|${productPhrase(product.product)}|${checklistNumberKey(cardNumber)}|${nameKey(hit.player)}`, { hit, product, cardNumber });
      }
    }
  }
  if (found.size !== 1) return evidence;
  const [{ hit, product, cardNumber }] = found.values();
  const known = rosterPlayer(hit.player, product.sport, directory);
  return {
    ...evidence,
    players: known ? [{ ...known, score: 1, nameplate: true }] : [],
    playerText: known ? "" : hit.player,
    playerLocked: true,
    playerUnverified: false,
    playerOpen: false,
    lookedUp: { name: known?.name ?? hit.player, source: "checklist" },
    sport: product.sport,
    setNames: [product.product],
    cardNumber,
    yearLabel: evidence.yearLabel || product.yearLabel,
  };
}

/** The checklists this card can be on: its set's for its years, or every Topps product for a plain Topps back. */
function productsForCard(evidence: Evidence, checklists: readonly ChecklistProduct[], years: readonly string[]): ChecklistProduct[] {
  const setBrand = evidence.setNames[0] ?? (evidence.setText ? titleCase(evidence.setText) : "");
  const sport = (evidence.sport || toppsBackSport(evidence)).toLowerCase();
  return checklists.filter((product) => {
    if (sport && product.sport.toLowerCase() !== sport) return false;
    if (!years.some((yearLabel) => sameSeason(product.yearLabel, yearLabel))) return false;
    if (setBrand) return checklistPhrase(product.product) === checklistPhrase(setBrand);
    return Boolean(evidence.toppsBack) && toppsMade(product);
  });
}

/**
 * The front prints an insert's name in big letters ("ROOKIE CODE") and the card # didn't read (or
 * isn't his): the one card that insert section has him on is the card #. Only the front counts (a
 * bio's "no limit" is never the No Limit insert), only an insert of the year and set the card read,
 * and exactly one card, or the # stays open.
 */
function withNumberFromInsertName(evidence: Evidence, checklists: readonly ChecklistProduct[], name: string, frontText: string): Evidence {
  if (!name || !frontText.trim()) return evidence;
  const years = checklistYears(evidence);
  if (years.length === 0) return evidence;
  const products = productsForCard(evidence, checklists, years);
  const his = (number: string) => products.some((product) => playersAt([product], { yearLabel: product.yearLabel, setBrand: product.product, cardNumber: number }).some((hit) => namesAgree(hit.player, name)));
  if (evidence.cardNumber && his(evidence.cardNumber)) return evidence;
  const found = new Map<string, { product: ChecklistProduct; section: string; cardNumber: string }>();
  for (const product of products) {
    for (const section of product.sections) {
      if (isBaseSection(section.name) || !insertNamedOnFront(section.name, frontText)) continue;
      for (const [cardNumber, player] of section.cards) {
        if (namesAgree(player, name)) found.set(`${productPhrase(product.product)}|${product.yearLabel}|${checklistNumberKey(cardNumber)}`, { product, section: section.name, cardNumber });
      }
    }
  }
  if (found.size !== 1) return evidence;
  const [pick] = found.values();
  // A plain Topps back takes the set the checklist names (withSetFromToppsBack does the same with a read #).
  const setNames = evidence.setNames[0] ? evidence.setNames : /^topps\b/.test(productPhrase(pick.product.product)) ? [pick.product.product] : evidence.setNames;
  return {
    ...evidence,
    setNames,
    cardNumber: pick.cardNumber,
    yearLabel: evidence.yearLabel || pick.product.yearLabel,
    sport: evidence.sport || pick.product.sport,
    insertSection: pick.section,
  };
}

/** Section names that are a kind of card, not a printed insert name. */
const NOT_INSERT_NAME = /\b(?:autographs?|signatures?|signed|relics?|memorabilia|patch(?:es)?|fabrics?|remnants?|redemption|swatch(?:es)?|variations?)\b/i;

/**
 * The front names this insert, whole: "ROOKIE CODE", or ROOKIE and CODE on lines of their own.
 * Two words at least, so one common word ("Drivers", "Bounce") never names an insert on its own.
 */
function insertNamedOnFront(section: string, frontText: string): boolean {
  const key = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const name = key(section);
  if (name.split(" ").length < 2 || NOT_INSERT_NAME.test(section)) return false;
  return ` ${key(frontText)} `.includes(` ${name} `);
}

/**
 * The checklist insert a card # belongs to (RC-3 is in Rookie Code only): its name goes with the
 * card, however the # was found (the back, the front's insert name, sold titles). An autograph or
 * relic section, a number the base set shares, or a # in two sections names none.
 */
function insertSectionFor(
  card: Pick<ScanMatch, "playerName" | "yearLabel" | "setBrand" | "cardNumber" | "sport">,
  checklists: readonly ChecklistProduct[] | null | undefined,
): string {
  if (!checklists?.length || !card.playerName || !card.cardNumber || !card.setBrand || !card.yearLabel) return "";
  const hits = playersAt(checklists, { yearLabel: card.yearLabel, setBrand: card.setBrand, cardNumber: card.cardNumber, sport: card.sport || undefined });
  if (hits.length === 0 || hits.some((hit) => isBaseSection(hit.section))) return "";
  const his = hits.filter((hit) => namesAgree(hit.player, card.playerName));
  const sections = new Set(his.map((hit) => hit.section));
  if (sections.size !== 1) return "";
  const [section] = sections;
  // A tier of the base set ("Base Field Level" in Select) goes by its own name: Field Level.
  return NOT_INSERT_NAME.test(section) ? "" : section.replace(/^base\s+(?=\S)/i, "");
}

/**
 * Every version the checklist lists for this card: its own section's list (an autograph or insert
 * section has its own print runs), when this player is at this # in exactly one section that has
 * one. Empty when no section's list is this card's.
 */
export function sectionVersionsFor(
  card: Pick<ScanMatch, "playerName" | "yearLabel" | "setBrand" | "cardNumber" | "sport">,
  checklists: readonly ChecklistProduct[] | null | undefined,
): ProductParallel[] {
  if (!checklists?.length || !card.playerName || !card.cardNumber || !card.setBrand || !card.yearLabel) return [];
  const number = checklistNumberKey(card.cardNumber);
  const found: ProductParallel[][] = [];
  for (const product of checklists) {
    if (!sameChecklistProduct(product, card)) continue;
    if (card.sport && product.sport.toLowerCase() !== card.sport.toLowerCase()) continue;
    for (const section of product.sections) {
      if (!section.cards.some(([cardNumber, player]) => checklistNumberKey(cardNumber) === number && namesAgree(player, card.playerName))) continue;
      // A section without a list of its own (or whose list isn't for this #) leaves the card open.
      const listed = section.versions?.length && (!section.versionCards || section.versionCards.some((item) => checklistNumberKey(item) === number));
      found.push(listed ? section.versions!.map(([name, serialRun]) => ({ name, serialRun })) : []);
    }
  }
  return found.length === 1 ? found[0] : [];
}

/**
 * Version lists for the sections that have this player at this card #. Empty lists are skipped.
 * One list: that is the card's. Two (a base card and an autograph at the same number): none, so
 * neither section's colors are treated as the other's.
 */
function labelVersionLists(evidence: Evidence, checklists: readonly ChecklistProduct[] | null | undefined): ProductParallel[][] {
  if (!evidence.slab || !checklists?.length || !evidence.cardNumber || !evidence.yearLabel) return [];
  const playerName = bestPlayerName(evidence);
  const setBrand = evidence.setNames[0] ?? "";
  if (!playerName || !setBrand) return [];
  const sport = evidence.sport || evidence.players.find((hit) => hit.score === 1)?.sport || "";
  const number = checklistNumberKey(evidence.cardNumber);
  const lists: ProductParallel[][] = [];
  for (const product of checklists) {
    if (!sameChecklistProduct(product, { yearLabel: evidence.yearLabel, setBrand })) continue;
    if (sport && product.sport.toLowerCase() !== sport.toLowerCase()) continue;
    for (const section of product.sections) {
      if (!section.versions?.length) continue;
      if (!section.cards.some(([cardNumber, player]) => checklistNumberKey(cardNumber) === number && namesAgree(player, playerName))) continue;
      if (section.versionCards && !section.versionCards.some((item) => checklistNumberKey(item) === number)) continue;
      lists.push(section.versions.map(([name, serialRun]) => ({ name, serialRun })));
    }
  }
  return lists;
}

/** A section whose name says its cards are signed: Autographs, Signatures, Signed, or a name ending in Signature. Never "Signature Moves". */
const AUTO_SECTION = /\b(?:autograph(?:ed|s)?|autos?|signatures|signed)\b|\bsignature$/i;
/** A section whose name says its cards hold a piece of memorabilia. */
const RELIC_SECTION = /\b(?:relics?|memorabilia|patch(?:es)?|swatch(?:es)?|materials?|jerseys?|fabrics?|remnants?)\b/i;
/** A checklist code: letters (or digits and letters), a hyphen, more. NAA-DP, CPA-KG, 81CRA-DP. Never a plain number. */
const LETTER_CODE = /^(?=[a-z0-9]*[a-z])[a-z0-9]+-[a-z0-9]+$/i;

/**
 * Only the card's code says what it is: the checklist has this player at this code in exactly one
 * section, and that section is an Autographs or a Relics one. Then the card is signed, or holds a
 * relic, as the section says. A code in two sections, or in a base or insert section, names nothing.
 */
export function codeSectionFor(
  card: Pick<ScanMatch, "playerName" | "yearLabel" | "setBrand" | "cardNumber" | "sport">,
  checklists: readonly ChecklistProduct[] | null | undefined,
): { isAuto: boolean; isRelic: boolean } | null {
  if (!checklists?.length || !card.playerName || !card.setBrand || !card.yearLabel || !LETTER_CODE.test(card.cardNumber.trim())) return null;
  const hits = playersAt(checklists, { yearLabel: card.yearLabel, setBrand: card.setBrand, cardNumber: card.cardNumber, sport: card.sport || undefined });
  if (hits.length !== 1 || !namesAgree(hits[0].player, card.playerName)) return null;
  const section = hits[0].section;
  const isAuto = AUTO_SECTION.test(section);
  const isRelic = RELIC_SECTION.test(section);
  return isAuto || isRelic ? { isAuto, isRelic } : null;
}

/** Words on the end of an autograph or relic section's name: what is left is the name the card prints. */
const SIGNED_SECTION_TAIL = /(?:\s+(?:autograph(?:ed|s)?|autos?|signatures?|signed|memorabilia|relics?|materials?|jerseys?|patch(?:es)?|swatch(?:es)?|prizms?))+$/i;

/**
 * An autograph or relic section the card itself names: "First Impressions Autographed
 * Memorabilia" on a card that prints FIRST IMPRESSIONS on a line of its own. The checklist has this
 * player at this # in that one section, and the card prints the section's own name (two words or
 * more), so it is the card's insert, signed and with its piece of memorabilia as the section says.
 * Anything less names nothing.
 */
export function signedSectionFor(
  card: Pick<ScanMatch, "playerName" | "yearLabel" | "setBrand" | "cardNumber" | "sport">,
  checklists: readonly ChecklistProduct[] | null | undefined,
  printedLines: readonly string[],
): { insertName: string; isAuto: boolean; isRelic: boolean } | null {
  if (!checklists?.length || !card.playerName || !card.cardNumber || !card.setBrand || !card.yearLabel) return null;
  const hits = playersAt(checklists, { yearLabel: card.yearLabel, setBrand: card.setBrand, cardNumber: card.cardNumber, sport: card.sport || undefined });
  const his = hits.filter((hit) => namesAgree(hit.player, card.playerName));
  const printed = new Set(printedLines.map(tierKey));
  const named = [...new Set(his.map((hit) => hit.section))].filter((section) => {
    const name = tierKey(section.replace(SIGNED_SECTION_TAIL, ""));
    return NOT_INSERT_NAME.test(section) && name.split(" ").length >= 2 && printed.has(name);
  });
  if (named.length !== 1) return null;
  const [section] = named;
  return {
    insertName: section.replace(SIGNED_SECTION_TAIL, "").trim(),
    isAuto: /\b(?:autograph(?:ed|s)?|autos?|signatures?|signed)\b/i.test(section),
    isRelic: /\b(?:memorabilia|relics?|materials?|jerseys?|patch(?:es)?|swatch(?:es)?)\b/i.test(section),
  };
}

const tierKey = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/**
 * A set split into tiers (Select: Concourse, Premier Level, Club Level, Field Level) names each
 * parallel after its tier, and a card can only be a parallel of its own. The card's tier is the
 * one it prints on a line of its own ("FIELD LEVEL"), or the one its checklist section is named
 * for. Then only that tier's rows are offered: a /25 Field Level is never a Club Level /25.
 * No tiers in the list, or no tier (or two) named for the card: the list is left as it is.
 * The set's own name is never a tier: MOSAIC is on every Mosaic card, and "Mosaic Red" is one of
 * its versions beside Green Sparkle and Lucky Envelopes.
 */
export function tierParallels(options: ProductParallel[], printedLines: readonly string[], section = "", setBrand = ""): ProductParallel[] {
  const keys = options.map((option) => tierKey(option.name));
  const ofSet = tierKey(setBrand).split(" ");
  const tiers = keys.filter((key, index) => key && key !== "base" && !key.split(" ").every((word) => ofSet.includes(word)) && keys.indexOf(key) === index && keys.filter((other) => other.startsWith(`${key} `)).length >= 3);
  if (tiers.length < 2) return options;
  const printed = new Set(printedLines.map(tierKey));
  const sectionKey = tierKey(section).replace(/^base /, "");
  const named = tiers.filter((tier) => printed.has(tier) || sectionKey === tier);
  if (named.length !== 1) return options;
  const [tier] = named;
  return options.filter((option, index) => keys[index] === "base" || keys[index] === tier || keys[index].startsWith(`${tier} `));
}

/**
 * A version named by its print run, called what its sales call it (withoutSetWord). A section's
 * version keeps its section: "NBA Debut Mosaic Orange" is that card's own, apart from the Orange.
 */
export function withoutSetName(pick: ParallelPick, listed: readonly ProductParallel[], setBrand: string): ParallelPick {
  if (pick.source !== "run" || !pick.parallel) return pick;
  const ofSet = tierKey(setBrand).split(" ");
  if (!ofSet.includes(tierKey(pick.parallel.trim().split(/\s+/)[0]))) return pick;
  const name = withoutSetWord(pick.parallel, listed.map((option) => option.name), setBrand);
  if (name === pick.parallel) return pick;
  return { ...pick, parallel: name, options: pick.options.map((option) => (option.name === pick.parallel ? { ...option, name } : option)) };
}

/** A base set under any of its names ("Base", "Base Rookies", "Base Concourse"): never a variation, an autograph or a relic of it. */
function plainBaseSection(name: string): boolean {
  return /^base\b/i.test(name.trim()) && !/\b(?:variations?|autographs?|signatures?|relics?|memorabilia|image|photo|sp|ssp)\b/i.test(name);
}

/** A checklist section that is the base set by another name: "Rated Rookie", "Rookies", "Chrome Prospects". */
const BASE_SET_SECTION = /^(?:rated rookies?|rookies|(?:paper|chrome|bowman chrome) prospects)$/i;

/**
 * Our parallel lists are the base set's, so a print run alone may name one only on a base card: the
 * one /150 in 2025 Absolute's base set is Spectrum Orange, but By Storm's /150 is its Red. False
 * when the checklist has this player at this # only in an insert, autograph or relic section our
 * list has no rows for, or in one of those and the base set too and the card prints the insert's
 * name. With no # read, the insert's name on a line of its own is enough, player read or not. A
 * card the checklist doesn't know is left as it was.
 */
function runCanName(
  card: Pick<ScanMatch, "playerName" | "yearLabel" | "setBrand" | "cardNumber" | "sport">,
  products: readonly ProductRecord[] | null | undefined,
  checklists: readonly ChecklistProduct[] | null | undefined,
  printedLines: readonly string[],
): boolean {
  if (!products?.length || !checklists?.length || !card.setBrand || !card.yearLabel) return true;
  if (productCovers(products, card)) return true;
  const printed = new Set(printedLines.map(tierKey));
  const sections = card.cardNumber
    ? [
        ...new Set(
          playersAt(checklists, { yearLabel: card.yearLabel, setBrand: card.setBrand, cardNumber: card.cardNumber, sport: card.sport || undefined })
            .filter((hit) => !card.playerName || namesAgree(hit.player, card.playerName))
            .map((hit) => hit.section),
        ),
      ]
    : checklists
        .filter((product) => sameChecklistProduct(product, card) && (!card.sport || product.sport.toLowerCase() === card.sport.toLowerCase()))
        .flatMap((product) => product.sections)
        .filter((section) => printed.has(tierKey(section.name)) && (!card.playerName || section.cards.some(([, player]) => namesAgree(player, card.playerName))))
        .map((section) => section.name);
  const listed = new Set(productForSet(products, card.sport, card.yearLabel, card.setBrand)?.parallels.map((row) => tierKey(row.subset ?? "")));
  const others = sections.filter((section) => !(isBaseSection(section) || plainBaseSection(section) || BASE_SET_SECTION.test(section.trim()) || listed.has(tierKey(section))));
  if (others.length === 0) return true;
  if (others.length === sections.length) return false;
  return !others.some((section) => tierKey(section).includes(" ") && printed.has(tierKey(section)));
}

/** The one player every section of the checklists puts on this card #, for the one year that has it. Null when sections or years disagree. */
function onePlayerAt(checklists: readonly ChecklistProduct[], card: { years: readonly string[]; setBrand: string; cardNumber: string; sport: string }): ChecklistHit | null {
  const hits = card.years.flatMap((yearLabel) => playersAt(checklists, { yearLabel, setBrand: card.setBrand, cardNumber: card.cardNumber, sport: card.sport || undefined }));
  if (hits.length === 0) return null;
  if (new Set(hits.map((hit) => nameKey(hit.player))).size !== 1) return null;
  return new Set(hits.map((hit) => hit.yearLabel)).size === 1 ? hits[0] : null;
}

/** The names a card printed that our list doesn't have exactly: its name line, and the text a near match was read from. */
function shakyNames(evidence: Evidence): string[] {
  return [evidence.playerText, ...evidence.players.filter((hit) => hit.score < 1).map((hit) => hit.line)].filter(Boolean);
}

/**
 * The front's # is empty or shaky and the name is shaky or missing, but the back was scanned and
 * prints bare numbers. One of them is the card # when the checklist agrees: every section puts one
 * player on it, and that player is the shaky name the card printed (namesNearlyAgree) or plays for
 * the team the card printed. Exactly one such number, or nothing changes. A # the back printed the
 * usual way ("No. 47") is never replaced.
 */
function withBackNumberByChecklist(evidence: Evidence, checklists: readonly ChecklistProduct[], setBrand: string, years: readonly string[]): Evidence {
  if (years.length === 0 || (evidence.cardNumber && !evidence.numberFromFront)) return evidence;
  const numbers = numbersToCheck(evidence);
  if (numbers.length === 0 || insertPhrases(evidence, checklists).length > 0) return evidence;
  const printed = shakyNames(evidence);
  const agreed = (number: string) => {
    const hit = onePlayerAt(checklists, { years, setBrand, cardNumber: number, sport: evidence.sport });
    if (!hit) return false;
    // A back read cell by cell: only a base card's number, and never from the team alone.
    if (evidence.backNumbers.length === 0 && number !== evidence.cardNumber && (!plainBaseSection(hit.section) || printed.length === 0)) return false;
    if (printed.length > 0) return printed.some((text) => namesNearlyAgree(text, hit.player));
    return Boolean(evidence.teamName) && teamsAgree(evidence.teamName!, hit.team);
  };
  if (evidence.cardNumber && agreed(evidence.cardNumber)) return evidence;
  const found = numbers.filter(agreed);
  return found.length === 1 ? { ...evidence, cardNumber: found[0], numberFromFront: false } : evidence;
}

/** A checklist's letter code: CPA-KG, RRA-MNA. */
const LETTERS_CODE = /^(?=[A-Z0-9]*[A-Z])[A-Z0-9]{1,6}-[A-Z]{2,4}$/i;

/**
 * A code read off the back (81CRA-LP, DCO-16, HC48, H12) is the card # only when a loaded
 * checklist for the set that was read, and the year when one was read, lists that exact code
 * for this player. A missing code or someone else's stays open. The year and the set are not
 * touched. A plain number is not a code. With no checklist loaded for the set, the printed
 * code is left as it is: there is nothing to check it against. No year and no candidate years
 * is not that case: every loaded list for the set still has to list the code for this player.
 */
function setYearLoaded(checklists: readonly ChecklistProduct[], setBrand: string, yearLabel: string, sport: string): boolean {
  return checklists.some(
    (product) =>
      checklistPhrase(product.product) === checklistPhrase(setBrand) &&
      sameSeason(product.yearLabel, yearLabel) &&
      (!sport || product.sport.toLowerCase() === sport.toLowerCase()),
  );
}

function keepBackCodeOnlyWhenListed(evidence: Evidence, checklists: readonly ChecklistProduct[], name: string): Evidence {
  const code = evidence.cardNumber.trim();
  const setBrand = evidence.setNames[0] ?? "";
  // A code with both a letter and a digit: 81CRA-LP, DCO-16, HC48, H12, BP-27. A letters-only
  // autograph code (CPA-KG) is left to its own check. No exact player yet: the code can still name him.
  if (!code || !/[a-z]/i.test(code) || !/\d/.test(code) || !setBrand || !name || checklists.length === 0 || !evidence.players.some((hit) => hit.score === 1)) return evidence;
  const settled = evidence.yearLabel;
  const years = settled ? [settled] : checklistYears(evidence);
  // The year is not settled yet, and one of the candidate years has no checklist loaded. A list
  // from another year must not veto the code. No candidate years at all is different: the loaded
  // lists for this set still say whether the code is his.
  if (!settled && years.length > 0 && years.some((yearLabel) => !setYearLoaded(checklists, setBrand, yearLabel, evidence.sport))) return evidence;
  const key = checklistNumberKey(code);
  let sawList = false;
  let printed = "";
  for (const product of checklists) {
    if (checklistPhrase(product.product) !== checklistPhrase(setBrand)) continue;
    if (years.length > 0 && !years.some((yearLabel) => sameSeason(product.yearLabel, yearLabel))) continue;
    if (evidence.sport && product.sport.toLowerCase() !== evidence.sport.toLowerCase()) continue;
    sawList = true;
    for (const section of product.sections) {
      for (const [number, player] of section.cards) {
        if (checklistNumberKey(number) !== key || !namesAgree(player, name)) continue;
        printed = number;
      }
    }
  }
  if (!sawList || printed) return printed ? { ...evidence, cardNumber: printed } : evidence;
  return { ...evidence, cardNumber: "", numberFromFront: false };
}

/**
 * H12 or HC48 printed with no Holiday line: the number only when a Topps Holiday checklist
 * lists that code for this player. The set itself is not guessed from the code.
 */
function holidayCodeListedForPlayer(evidence: Evidence, checklists: readonly ChecklistProduct[], name: string): Evidence {
  if (evidence.cardNumber || !name || holidayProductName(evidence.setNames[0] ?? "")) return evidence;
  const bare = [...new Set(evidence.codeHints.filter((code) => /^(?:HC|H)\d{1,4}$/i.test(code)))];
  if (bare.length !== 1) return evidence;
  const key = checklistNumberKey(bare[0]);
  let printed = "";
  for (const product of checklists) {
    if (holidayProductName(product.product) !== "Topps Holiday") continue;
    if (evidence.sport && product.sport.toLowerCase() !== evidence.sport.toLowerCase()) continue;
    for (const section of product.sections) {
      for (const [number, player] of section.cards) {
        if (checklistNumberKey(number) !== key || !namesAgree(player, name)) continue;
        printed = number;
      }
    }
  }
  return printed ? { ...evidence, cardNumber: printed } : evidence;
}

/**
 * No card # read, but the back has bare numbers and the card names its player: a number is the card
 * # when the checklist for the year and set the card read has this player at it. Exactly one such
 * number, or the # stays open. A jersey or an age the checklist doesn't put him at never counts.
 */
function withChecklistNumber(
  evidence: Evidence,
  checklists: readonly ChecklistProduct[] | null | undefined,
  /** The front's own text: where an insert prints its name in big letters ("ROOKIE CODE"). */
  frontText = "",
  /** Every front and back line, so a year printed alone can stop a checklist year. */
  lines: readonly string[] = [],
): Evidence {
  // A slab's label prints its #: its checklist only ever backs the name (withLookedUpPlayer).
  if (evidence.slab) return evidence;
  const name = bestPlayerName(evidence);
  evidence = withPrintedCode(evidence, checklists ?? [], name);
  evidence = withNumberFromLevel(evidence, checklists ?? [], name, lines);
  const printedCode = evidence.cardNumber;
  // A mixed code with no checklist to check is not the card #: never shown as sure.
  evidence = keepBackCodeOnlyWhenListed(evidence, checklists ?? [], name);
  const droppedForeign = Boolean(printedCode) && evidence.cardNumber !== printedCode;
  if (!checklists?.length) return evidence;
  evidence = holidayCodeListedForPlayer(evidence, checklists, name);
  evidence = withSetFromProspectCode(evidence, checklists, name);
  evidence = withSetFromChromeProspectCode(evidence, checklists, name, lines);
  evidence = withNumberFromInsertName(evidence, checklists, name, frontText);
  evidence = withSetFromToppsBack(evidence, checklists, name);
  const setBrand = evidence.setNames[0] ?? (evidence.setText ? titleCase(evidence.setText) : "");
  const years = checklistYears(evidence);
  if (!setBrand) return evidence;
  if (!name || evidence.playerUnverified || !evidence.players.some((hit) => hit.score === 1)) evidence = withBackNumberByChecklist(evidence, checklists, setBrand, years);
  if (!name) return evidence;
  if (years.length === 0) {
    return evidence.sport || !/[a-z]/i.test(evidence.cardNumber)
      ? withYearFromChecklists(evidence, checklists, name, setBrand, lines)
      : withYearFromReadCode(evidence, checklists, name, setBrand, lines);
  }
  const his = (number: string) =>
    years.some((yearLabel) => playersAt(checklists, { yearLabel, setBrand, cardNumber: number, sport: evidence.sport || undefined }).some((hit) => namesAgree(hit.player, name)));
  let next = evidence;
  // No # read, or one read off the front that isn't his on this checklist (a jersey number, a
  // draft pick): the back is where the # lives, so the one bare number there that is his is the #.
  if (!droppedForeign && (!next.cardNumber || (next.numberFromFront && !his(next.cardNumber))) && numbersToCheck(next).length > 0) {
    const numbers = numbersToCheck(next).filter(his);
    // A back read cell by cell (more bare numbers than a clean back prints): a stat can land on one
    // of his insert or variation numbers, so only his base card's number counts there, and only one.
    const tableBack = next.backNumbers.length === 0;
    const hisBase = (number: string) =>
      years.some((yearLabel) =>
        playersAt(checklists, { yearLabel, setBrand, cardNumber: number, sport: evidence.sport || undefined }).some((hit) => namesAgree(hit.player, name) && plainBaseSection(hit.section)),
      );
    const picks = tableBack ? numbers.filter(hisBase) : numbers;
    if (picks.length === 1) next = { ...next, cardNumber: picks[0], numberFromFront: false };
  }
  // The # read isn't his on this checklist (a lone "3" whose "RC" read on its own line, a bio's #),
  // and exactly one loose code is: that code is the card #.
  if (!droppedForeign && !(next.cardNumber && his(next.cardNumber)) && next.codeHints.length > 0) {
    const codes = next.codeHints.filter(his);
    if (codes.length === 1) next = { ...next, cardNumber: codes[0] };
  }
  // No year printed: the year its stats point to, once that year's checklist has him at this #.
  const fromStats = statYear(next);
  if (fromStats && next.cardNumber && his(next.cardNumber)) next = { ...next, yearLabel: fromStats };
  // No year printed, only a © year, and the named set has no checklist for that year at all (a
  // 2025-26 product signed © 2026): the year before, once its checklist has him at this #. A set
  // with a checklist for the © year keeps that year, as before.
  if (!next.yearLabel && next.cardNumber && years.length === 2) {
    const [copyright, before] = years;
    const made = (yearLabel: string) =>
      checklists.some((product) => checklistPhrase(product.product) === checklistPhrase(setBrand) && sameSeason(product.yearLabel, yearLabel) && (!next.sport || product.sport.toLowerCase() === next.sport.toLowerCase()));
    const seasons = new Set(
      playersAt(checklists, { yearLabel: before, setBrand, cardNumber: next.cardNumber, sport: next.sport || undefined })
        .filter((hit) => namesAgree(hit.player, name))
        .map((hit) => hit.yearLabel),
    );
    if (!made(copyright) && seasons.size === 1) next = { ...next, yearLabel: [...seasons][0] };
  }
  // A code a later step put back still has to be this player's. The year and the set stay.
  return keepBackCodeOnlyWhenListed(next, checklists, name);
}

/**
 * The year and set a raw card read, whether or not it read a player or a card #: what a missing
 * checklist is asked for by (lib/scan/checklist-heal.ts). The year is the one printed, else the ©
 * year. `cardNumber` is "" unless the card printed one the usual way. Null on a slab, or with no
 * year or no set.
 */
export function scanSetKey(read: ScanRead, directory: readonly IndexedDirectoryPlayer[]): { years: string[]; setBrand: string; sport: string; cardNumber: string } | null {
  const evidence = evidenceFrom(read, directory);
  if (evidence.slab) return null;
  const setBrand = evidence.setNames[0] ?? (evidence.setText ? titleCase(evidence.setText) : "");
  const years = cardYears(evidence);
  if (!setBrand || years.length === 0) return null;
  return { years, setBrand, sport: evidence.sport || toppsBackSport(evidence), cardNumber: evidence.numberFromFront ? "" : evidence.cardNumber };
}

export function scanCardKey(read: ScanRead, directory: readonly IndexedDirectoryPlayer[]): ScanCardKey | null {
  return cardKeyOf(evidenceFrom(read, directory));
}

const rosterByKey = new WeakMap<readonly IndexedDirectoryPlayer[], Map<string, IndexedDirectoryPlayer[]>>();

/**
 * The one roster-file player a source's name is, accents, periods and Jr. aside ("LaBaron Philon"
 * is our "Labaron Philon Jr.", "C.J. Stroud" is our "CJ Stroud"). Null when two share the name
 * (a father and a son), or the sport is another: then the source's own spelling is used.
 */
function rosterPlayer(name: string, sport: string, directory: readonly IndexedDirectoryPlayer[]): RawPlayerHit | null {
  let index = rosterByKey.get(directory);
  if (!index) {
    index = new Map();
    for (const player of directory) {
      if (player.more) continue;
      const key = nameKey(player.name);
      index.set(key, [...(index.get(key) ?? []), player]);
    }
    rosterByKey.set(directory, index);
  }
  const found = (index.get(nameKey(name)) ?? []).filter((player) => !sport || player.sport === sport);
  if (found.length !== 1) return null;
  const [player] = found;
  return { name: player.name, sport: player.sport, score: 1, line: name, ...(player.team ? { team: player.team } : {}) };
}

/** The insert's name the card printed is in this section's name or this title ("NIGHT MOVES" in "Night Moves Signatures"). */
function namesSection(phrase: string, text: string): boolean {
  return ` ${normInterest(text)} `.includes(` ${normInterest(phrase).trim()} `);
}

/** The player's last name, every time the card prints it as a name: its first letter a capital, so never the "judge" in "scouts judge his arm". */
function timesNamed(player: string, cardText: string): number {
  const last = normInterest(withoutSuffix(player)).split(" ").filter(Boolean).pop() ?? "";
  return cardText.split(/[^\p{L}'’-]+/u).filter((word) => /^\p{Lu}/u.test(word) && normInterest(word.replace(/['’]s$/i, "")).split(" ").filter(Boolean).pop() === last).length;
}

/** More listed players than this with one last name (Williams, Johnson), and a bio can mean any of them. */
const RARE_SURNAME = 5;

/** The last name can only mean him: not a word cards print (Green), not also a first name (Walter), not one many players have. */
function rareSurname(player: string, directory: readonly IndexedDirectoryPlayer[]): boolean {
  const last = normInterest(withoutSuffix(player)).split(" ").filter(Boolean).pop() ?? "";
  if (last.length < 4 || cardWord(last) || CARD_PHRASE_WORDS.has(last)) return false;
  let same = 0;
  for (const other of directory) {
    // A checklist row with the team stuck on the name ("Ja Morant Memphis Grizzlies") has no last name to look for.
    if (other.team && normInterest(other.team).split(" ").pop() === last) return false;
    if (!other.name.toLowerCase().includes(last)) continue;
    const parts = normInterest(withoutSuffix(other.name)).split(" ").filter(Boolean);
    if (parts[0] === last) return false;
    if (parts[parts.length - 1] === last) same += 1;
  }
  return same <= RARE_SURNAME;
}

/** The insert's names a card with no name read printed. One that reads like a bio counts only when the card's own checklist has it. */
function insertPhrases(evidence: Evidence, checklists: readonly ChecklistProduct[]): string[] {
  const back = evidence.backPhrases ?? [];
  const sections = back.length > 0 ? productsForCard(evidence, checklists, checklistYears(evidence)).flatMap((product) => product.sections.map((section) => section.name)) : [];
  return [...(evidence.phrases ?? []), ...back.filter((phrase) => sections.some((section) => namesSection(phrase, section)))];
}

/**
 * The player as a lookup. With the year, set and card # read off the card:
 *
 *   C. A name the card printed (its name line, or the text a near match was read from) is that
 *      player once the checklist's player at that number, or the market's, agrees with it:
 *      accents, case, Jr. and a small OCR slip aside.
 *   A + B. With no printed name agreeing, the checklist and the market naming the same player.
 *   A. With no name read at all, the one player every checklist section puts on that number,
 *      for a year the card printed. When inserts and autographs share the number (Panini reuses
 *      plain numbers), the one player the base sections put on it, unless the card reads as an
 *      autograph, an insert or a variation, or prints one of those sections' names. More than
 *      one player still possible: open. Never a pick.
 *   B. With no name read at all, the player a clear majority of 3+ sold titles for this card name.
 *
 * A name our player list already matched exactly is left alone. A printed name no source agrees
 * with is left to the rules below (kept when the card backs it, dropped when it doesn't), and
 * the lookup never puts someone else in its place: open beats wrong.
 */
function withLookedUpPlayer(
  evidence: Evidence,
  titles: readonly SoldTitle[],
  checklists: readonly ChecklistProduct[] | null | undefined,
  directory: readonly IndexedDirectoryPlayer[],
  /** Everything the card printed, both sides: an insert's name on it rules the base card out. */
  cardText = "",
): Evidence {
  const card = cardKeyOf(evidence) ?? slabCardKey(evidence);
  if (!card || evidence.players.some((hit) => hit.score === 1)) return evidence;
  const phrases = insertPhrases(evidence, checklists ?? []);
  // A slab: only C, the label's own name agreeing with the checklist's player at that #. Never a
  // name the label didn't print, and never the market's alone.
  const sold = evidence.slab ? [] : phrases.length > 0 ? titles.filter((item) => phrases.some((phrase) => namesSection(phrase, item.title))) : titles;
  const listed: ChecklistHit[] = checklists?.length
    ? card.years
        .flatMap((yearLabel) => playersAt(checklists, { yearLabel, setBrand: card.setBrand, cardNumber: card.cardNumber, sport: card.sport || undefined }))
        // "NIGHT MOVES" and No. 12 is Night Moves #12, never the base set's #12.
        .filter((hit) => phrases.length === 0 || phrases.some((phrase) => namesSection(phrase, hit.section)))
    : [];
  const lookup: LookupCard = { years: card.years, setBrand: card.setBrand, cardNumber: card.cardNumber, run: card.run };
  const market = sold.length > 0 ? marketPlayer(sold.slice(0, MAX_SOLD_TITLES), lookup, directory) : null;
  if (listed.length === 0 && !market) return evidence;

  const named = (name: string, source: "checklist" | "sales", sport = ""): Evidence => {
    // Someone our list knows (the near match itself, give or take Jr., or an exact name) keeps the list's row.
    const known = evidence.players.find((hit) => nameKey(hit.name) === nameKey(name)) ?? rosterPlayer(name, sport || evidence.sport, directory);
    const base = { ...evidence, playerLocked: true, playerUnverified: false, playerOpen: false, sport: evidence.sport || sport };
    if (known) {
      // The source prints a suffix our list leaves off ("Patrick Mahomes II"): the card's own name keeps it.
      const shown = withoutSuffix(name) !== name && withoutSuffix(known.name) === known.name ? name : known.name;
      return { ...base, players: [{ ...known, name: shown, score: 1, nameplate: true }], playerText: "", lookedUp: { name: shown, source } };
    }
    return { ...base, players: [], playerText: name, lookedUp: { name, source } };
  };

  const printed = [evidence.playerText, ...evidence.players.filter((hit) => hit.score < 1).map((hit) => hit.line)].filter(Boolean);
  // A slab's label prints the whole name: no surname-only match.
  const agrees = (text: string, name: string) => namesAgree(text, name) || (!evidence.slab && surnameAgrees(text, name));
  for (const text of printed) {
    const hit = listed.find((item) => agrees(text, item.player));
    if (hit) return named(hit.player, "checklist", hit.sport);
    if (market && agrees(text, market.name)) return named(market.name, "sales");
  }
  if (market) {
    const both = listed.find((item) => namesAgree(item.player, market.name));
    if (both) return named(both.player, "checklist", both.sport);
  }
  const people = new Set(listed.map((item) => nameKey(item.player)));
  // A shaky name (letters off, or cut short) and a checklist that agrees with itself: every section
  // puts one player on this #, and the printed name is a near read of that player. Sections that
  // disagree, or a name that is someone else's: open.
  if (!evidence.slab && people.size === 1 && printed.some((text) => namesNearlyAgree(text, listed[0].player))) return named(listed[0].player, "checklist", listed[0].sport);
  // A name was read and no source agrees with it: never swapped for someone else.
  if (printed.length > 0 || evidence.slab) return evidence;
  if (card.yearPrinted && people.size === 1) return named(listed[0].player, "checklist", listed[0].sport);
  // A number several cards share, and the bio is about one of them: his last name twice or more
  // ("reeling in Embiid", "plucking Embiid"), and nobody else who shares the number named at all.
  // One mention is a rival, a teammate or somebody he watched growing up.
  if (people.size > 1) {
    const about = listed.filter((item) => timesNamed(item.player, cardText) > 0);
    // Nor is he on another team than the one the card prints, and a word of the set is nobody's name.
    const his = !evidence.teamName || about.some((item) => teamsAgree(evidence.teamName!, item.team));
    const inSet = words(card.setBrand).includes(words(withoutSuffix(about[0]?.player ?? "")).pop() ?? "");
    if (new Set(about.map((item) => nameKey(item.player))).size === 1 && his && !inSet && timesNamed(about[0].player, cardText) >= 2 && rareSurname(about[0].player, directory)) {
      return named(about[0].player, "checklist", about[0].sport);
    }
  }
  // A number inserts share: the base card's player, when nothing says the card is anything else.
  if (card.yearPrinted && people.size > 1 && !evidence.isAuto && !evidence.subset && !evidence.insert) {
    const base = baseSetHits(listed, cardText);
    if (base.length > 0 && new Set(base.map((item) => nameKey(item.player))).size === 1) return named(base[0].player, "checklist", base[0].sport);
  }
  if (market && market.votes >= MARKET_ALONE_MIN_VOTES) return named(market.name, "sales");
  return evidence;
}

/** The player the card names (nameplate first), or "" when none was read. */
export function scanPlayerName(read: ScanRead, directory: readonly IndexedDirectoryPlayer[]): string {
  return bestPlayerName(evidenceFrom(read, directory));
}

/** The player a scan read and their sport ("" when the card and our list give none). Null with no player. */
export function scanPlayer(read: ScanRead, directory: readonly IndexedDirectoryPlayer[]): { name: string; sport: string } | null {
  const evidence = evidenceFrom(read, directory);
  const name = bestPlayerName(evidence);
  return name ? { name, sport: evidence.players[0]?.sport ?? evidence.sport } : null;
}

/** Sets that are only a maker's name: a seller's "Topps" on a Bowman card is the maker. */
const BARE_MAKER_SET = new Set(["Topps", "Upper Deck", "Leaf"]);

/** Checklist prefixes only Bowman prints. A search hint for solds, never the set on the sheet. */
const BOWMAN_ONLY_PREFIXES = new Set(["BP", "BCP", "BDC", "BDP", "BPA", "BCPA", "CPA"]);

/** Words that don't name a product on their own: "Topps Chrome" stays whole, "Topps Inception" searches as Inception. */
const PLAIN_PRODUCT_WORDS = new Set(["chrome", "update", "now", "heritage", "finest", "instant", "certified", "absolute", "select", "draft", "sterling", "score"]);

/** The set as sellers write it: the product's own word when it has one ("Inception"), else the full name. */
export function productWord(setBrand: string): string {
  const parts = setBrand.trim().split(/\s+/);
  if (parts.length !== 2 || !/^(?:topps|panini)$/i.test(parts[0])) return setBrand;
  return PLAIN_PRODUCT_WORDS.has(parts[1].toLowerCase()) ? setBrand : parts[1];
}

/** Most Trawl calls one scan's search ladder makes. */
export const MAX_LADDER_RUNGS = 4;

/**
 * The eBay sold searches for this scan, broadest last, stopping at the first
 * that finds this card's sales:
 *   a. player + set + card # + /run   ("Aidan Miller Bowman BP-27 /299")
 *   b. player + card # + /run         ("Aidan Miller BP-27 /299")
 *   c. player + set + card #          ("Aidan Miller Bowman BP-27")
 *   d. player + card #                ("Aidan Miller BP-27")
 * No "#" and no year: eBay titles often skip them. The set and card # come from
 * the top match only when the card backed them; a Bowman-only checklist code
 * (BP-27) adds "Bowman" to the search, never to the sheet. The printed insert
 * and a slab's grade ride along. The player alone only when nothing else was read.
 */
export function liveSearchLadder(
  read: ScanRead,
  top: ScanMatch | null | undefined,
  directory: readonly IndexedDirectoryPlayer[],
): string[] {
  const evidence = evidenceFrom(read, directory);
  // Searched without Jr. or III: sellers often leave it off, and the title filter takes both.
  const player = withoutSuffix(top?.playerName || bestPlayerName(evidence));
  if (!player) return [];
  const known = (field: keyof ScanMatch["sureness"]) => Boolean(top) && top!.sureness[field] !== "unsure";
  const number = top && top.sureness.number === "sure" ? top.cardNumber : !top ? evidence.cardNumber : "";
  const prefix = /^([A-Z]+)-/i.exec(number)?.[1]?.toUpperCase() ?? "";
  const set = known("set") ? top!.setBrand : BOWMAN_ONLY_PREFIXES.has(prefix) ? "Bowman" : "";
  // The printed insert (Instinct), else the checklist insert the card # is in ("Rookie Code"):
  // sellers name it, and it keeps the base card's sales out.
  const insert = evidence.insert || (number && top?.insertName ? top.insertName : "");
  // A run the sold titles corrected (/298 read, /299 sold) searches as theirs.
  const run = evidence.serial ? `/${top?.runUnsure && top.serialRun ? top.serialRun : evidence.serial.run}` : "";
  const grade = evidence.grade?.company && evidence.grade.number ? `${evidence.grade.company} ${evidence.grade.number}` : "";
  // An autograph searches as one ("... Inception RAV-ML auto"), by the product's own word: sellers
  // write "Inception", not always "Topps Inception".
  // A card signed by its checklist section alone (NAA-DP) is an autograph too.
  const auto = (evidence.isAuto || Boolean(top?.isAuto)) && !evidence.slab ? "auto" : "";
  // A Sapphire Edition searches the way sellers list it: "Bowman Sapphire".
  const searchSet = isSapphireSet(set) ? sapphireSearchSet(set) : auto ? productWord(set) : set;
  const rung = (...parts: string[]) => [player, ...parts].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
  const rungs = number
    ? [rung(searchSet, insert, number, run, grade, auto), rung(insert, number, run, grade, auto), rung(searchSet, insert, number, grade), rung(insert, number, grade)]
    : [rung(searchSet, insert, run, grade, auto), rung(insert, run, grade, auto), rung(searchSet, insert, grade)];
  // A slab searches by its label's own wording first: year, set, player, card #, parallel, print
  // run and grade, the way the label prints them. The wider rungs follow, for sellers who leave
  // words out. Base is never a search word, and an open parallel adds none.
  if (evidence.slab && top && set && number) {
    const year = known("year") ? top.yearLabel : "";
    const named = top.parallel.trim() && top.sureness.parallel !== "unsure" && parallelMatchKey(top.parallel) !== "base" ? top.parallel.trim() : "";
    const label = [year, searchSet, player, insert, number, named, run, grade].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
    rungs.unshift(label);
  }
  const useful = [...new Set(rungs)].filter((query) => query !== player);
  // Nothing but the name was read: search the player once, and let the titles name the card.
  return (useful.length > 0 ? useful : [player]).slice(0, MAX_LADDER_RUNGS);
}

/**
 * The search by the card itself, for when the player is open: the year, set, card # and print
 * run the card printed ("2025-26 Panini Prizm 103 /175"). Its sold titles name the player when
 * most of them agree. "" unless the card backed all three: never a search on a guess.
 */
export function cardSearchQuery(
  read: ScanRead,
  top: ScanMatch | null | undefined,
  directory: readonly IndexedDirectoryPlayer[],
): string {
  const card = scanCardKey(read, directory);
  if (!card || !card.yearPrinted || !top) return "";
  if (top.sureness.number !== "sure" || top.sureness.set === "unsure" || top.sureness.year !== "sure") return "";
  const run = card.run != null ? `/${top.runUnsure && top.serialRun ? top.serialRun : card.run}` : "";
  return [top.yearLabel, top.setBrand, top.cardNumber, run].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
}

/** The first rung of the ladder. "" with no player: no search. */
export function liveSearchQuery(
  read: ScanRead,
  top: ScanMatch | null | undefined,
  directory: readonly IndexedDirectoryPlayer[],
): string {
  return liveSearchLadder(read, top, directory)[0] ?? "";
}

/** Up to 2 search_cards queries: the full card, then the player alone. */
export function catalogQueriesFor(read: ScanRead, directory: readonly IndexedDirectoryPlayer[]): string[] {
  const evidence = evidenceFrom(read, directory);
  const player = bestPlayerName(evidence);
  if (!player) return [];
  const full = [player, evidence.yearLabel, evidence.setNames[0] ?? evidence.setText, evidence.cardNumber]
    .filter(Boolean)
    .join(" ");
  return full === player ? [player] : [full, player];
}

type Candidate = {
  catalogId: string | null;
  playerName: string;
  sport: string;
  yearLabel: string;
  setBrand: string;
  cardNumber: string;
  isRookie: boolean;
  /** Catalog rows for this card, by parallel key, so a resolved parallel can keep its row id. */
  rowsByParallel: Map<string, string>;
  /** Cached sold listings that name this exact card. */
  titles?: TitleFacts[];
  /**
   * Sold titles name 2+ real cards for this player in this set (Select's #47 and #247): +20 for the
   * one the card itself backs (a lone back number, the label's variety), -20 for the others.
   */
  numberNudge?: number;
  /** The card with the # left open because the titles split between real cards: it stands in for the scan's own bare card. */
  openSplit?: boolean;
};

/** The sport a listing's own words give (a team, a league, "Baseball"). "" when it says nothing. */
function titleSport(read: RawCardRead): string {
  return read.team?.sport || read.sportHint || (read.baseballSign ? "Baseball" : "");
}

/** A listing from a sport the card rules out is another card, whatever name, run or code it shares. */
function otherSportTitle(read: RawCardRead, sport: string): boolean {
  const said = titleSport(read);
  return Boolean(sport) && Boolean(said) && said !== sport;
}

/** "CCS-JW" for a player whose initials aren't JW. Only two-letter endings and two-word names: "CPA-JDL" and "De La Cruz" are left alone. */
function otherPlayerCode(cardNumber: string, playerName: string): boolean {
  const ending = /^[A-Z]{2,5}-([A-Z]{2})$/.exec(cardNumber.toUpperCase())?.[1];
  const name = withoutSuffix(playerName).replace(/[^a-z\s]/gi, "").split(/\s+/).filter(Boolean);
  return Boolean(ending) && name.length === 2 && ending !== initialsOf(name.join(" "));
}

function titleNamesPlayer(title: string, playerName: string): boolean {
  const name = compactName(playerName);
  return name.length > 0 && compactNorm(normInterest(title)).includes(name);
}

/** What one cached sold title says about the card. */
type TitleFacts = {
  /** Print runs the title names ("/199"). */
  runs: number[];
  /** Color and finish words, upper case ("ORANGE"). */
  colors: string[];
  insert: string;
  /** The title says Sapphire. */
  sapphire?: boolean;
  /** The title names a second version of an old card (Tiffany, Glossy, Gold): lib/scan/early-parallels.ts. */
  early?: boolean;
};

function identityKey(card: { playerName: string; yearLabel: string; setBrand: string; cardNumber: string }): string {
  return [
    compactName(card.playerName),
    startYear(card.yearLabel) ?? "",
    setMatchPhrase(card.setBrand),
    cardNumberKey(card.cardNumber),
  ].join("|");
}

function playerHit(evidence: Evidence, name: string): { score: number } | null {
  const key = compactName(name);
  const hit = evidence.players.find((item) => compactName(item.name) === key);
  if (hit) return hit;
  if (evidence.playerText && compactName(evidence.playerText) === key) return { score: 1 };
  return null;
}

function sameSet(left: string, right: string): boolean {
  const a = setMatchPhrase(left);
  return Boolean(a) && a === setMatchPhrase(right);
}

function setIndex(evidence: Evidence, setBrand: string): number {
  const index = evidence.setNames.findIndex((name) => sameSet(name, setBrand));
  if (index >= 0) return index;
  if (evidence.setText && sameSet(titleCase(evidence.setText), setBrand)) return 0;
  return -1;
}

function copyrightFits(evidence: Evidence, yearLabel: string): boolean {
  const start = startYear(yearLabel);
  const copyright = Number(evidence.copyrightYear);
  return start != null && Boolean(copyright) && (copyright === start || copyright === start + 1);
}

function identityScore(evidence: Evidence, card: Candidate): number {
  let score = 0;
  const hit = playerHit(evidence, card.playerName);
  if (hit) score += 40 * hit.score;
  if (evidence.yearLabel) score += sameSeason(card.yearLabel, evidence.yearLabel) ? 20 : -20;
  else if (copyrightFits(evidence, card.yearLabel)) score += 6;
  const set = setIndex(evidence, card.setBrand);
  if (evidence.setNames.length > 0 || evidence.setText) score += set === 0 ? 20 : set > 0 ? 12 : -10;
  if (evidence.cardNumber) {
    score += cardNumberKey(evidence.cardNumber) === cardNumberKey(card.cardNumber) ? 25 : -25;
  }
  if (evidence.isRookie && card.isRookie) score += 3;
  // The card prints an insert (Instinct): a base catalog row without it is a different card.
  if (evidence.insert && card.catalogId != null) {
    const insert = parallelMatchKey(evidence.insert);
    if (![...card.rowsByParallel.keys()].some((key) => key.includes(insert))) score -= 8;
  }
  return score;
}

type ParallelPick = {
  parallel: string;
  sureness: FieldSureness;
  serialRun: number | null;
  options: ProductParallel[];
  source?: "card" | "sales" | "run" | "era";
  /**
   * The version stays open on purpose: a read serial must not settle on Base, or a finish word
   * that was read fits more than one parallel (or rules the one we would have named out).
   * The pick list stays unpicked, the same as a color shared by two parallels at one print run.
   */
  ask?: boolean;
};

const COLOR_WORDS = new Set(["red", "pink", "magenta", "fuchsia", "purple", "blue", "aqua", "green", "yellow", "orange", "gold", "black", "silver", "bronze", "white"]);

/** Colors the card itself showed: a printed color word, and the photo's border when it has one. */
function colorsTheCardShowed(evidence: Pick<Evidence, "parallelWords" | "border">): string[] {
  const colors = evidence.parallelWords.filter((word) => COLOR_WORDS.has(word));
  const border = evidence.border?.toLowerCase() ?? "";
  if (COLOR_WORDS.has(border) && !colors.includes(border)) colors.push(border);
  return colors;
}

/**
 * A color on the card and a print run, with more than one checklist parallel at that run carrying
 * the color. "Blue" and /150 on 2026-27 Topps is Blue Rainbow and Blue Holo Foil: neither is named.
 */
export function colorRunAmbiguous(versions: readonly ProductParallel[], run: number | null, colors: readonly string[]): boolean {
  if (run == null || colors.length === 0) return false;
  const wanted = new Set(colors.map((color) => color.toLowerCase()));
  let fits = 0;
  for (const option of versions) {
    if (option.serialRun !== run) continue;
    if (words(option.name).some((word) => wanted.has(word))) fits += 1;
    if (fits > 1) return true;
  }
  return false;
}

/** "PINK RED" → "Pink/Red" (colors only, the way eBay lists them); "GREEN REFRACTOR" → "Green Refractor". */
export function parallelLabel(colorWords: readonly string[]): string {
  const list = colorWords.flatMap((phrase) => words(phrase));
  // One parallel with its own name, not three colors.
  if (list.filter((word) => word !== "and").join(" ") === "red white blue") return "Red White & Blue";
  if (list.length >= 2 && list.every((word) => COLOR_WORDS.has(word))) return list.map((word) => titleCase(word)).join("/");
  return titleCase(list.join(" "));
}

function checklistFor(
  products: readonly ProductRecord[] | null,
  card: Pick<Candidate, "sport" | "yearLabel" | "setBrand" | "cardNumber">,
  checklists: readonly ChecklistProduct[] | null | undefined = null,
): ProductParallel[] {
  // No set: no list of parallels is this card's. Nothing to pick from beats a made-up list.
  if (!card.setBrand.trim()) return [];
  const insert = insertCode(card, checklists);
  const listed = products?.length ? parallelsIn(products, card.sport, card.yearLabel, card.setBrand, card.cardNumber) : [];
  // An insert (Rookie Code RC-3) has its own parallels: the set's list counts only when its rows name this code's prefix.
  if (insert) return listed.length > 0 && productCovers(products!, card) ? listed : ownSubsetParallels(products, card, checklists);
  if (listed.length > 0) return listed;
  // A set family we know (Prizm, Optic, Chrome…) has its real parallels. Any other set gets none:
  // a generic Base, Silver, Refractor, Gold list would be a guess dressed up as a choice.
  return parallelSetFamily(card.setBrand) ? parallelsForSet(card.setBrand).map((name) => ({ name, serialRun: null })) : [];
}

/**
 * The set's parallel list names this card's own checklist section ("Bowman Chrome Prospects"), though
 * its rows carry no card # prefix: those rows, and only those, are this card's.
 */
function ownSubsetParallels(products: readonly ProductRecord[] | null, card: Pick<Candidate, "sport" | "yearLabel" | "setBrand" | "cardNumber">, checklists: readonly ChecklistProduct[] | null | undefined): ProductParallel[] {
  const product = products?.length ? productForSet(products, card.sport, card.yearLabel, card.setBrand) : null;
  if (!product || !checklists?.length) return [];
  const sections = new Set(playersAt(checklists, { yearLabel: card.yearLabel, setBrand: card.setBrand, cardNumber: card.cardNumber, sport: card.sport || undefined }).map((hit) => tierKey(hit.section)));
  if (sections.size !== 1) return [];
  const [section] = sections;
  return product.parallels.filter((row) => tierKey(row.subset ?? "") === section).map((row) => ({ name: displayParallelName(row.name), serialRun: row.serialRun ?? null, ...(row.runVaries ? { runVaries: true } : {}) }));
}

/** A card's versions to pick ("Which version?"): an insert's own list, else its set's. */
export function versionOptionsFor(
  products: readonly ProductRecord[] | null,
  card: Pick<ScanMatch, "sport" | "yearLabel" | "setBrand" | "cardNumber">,
  checklists: readonly ChecklistProduct[] | null | undefined,
): ProductParallel[] {
  return checklistFor(products, card, checklists);
}

/** The checklist puts this card # (a letter code) in an insert section only, never the base set. */
function insertCode(card: Pick<Candidate, "sport" | "yearLabel" | "setBrand" | "cardNumber">, checklists: readonly ChecklistProduct[] | null | undefined): boolean {
  if (!checklists?.length || !/^[a-z]+\d*-?\d/i.test(card.cardNumber.trim())) return false;
  const hits = playersAt(checklists, { yearLabel: card.yearLabel, setBrand: card.setBrand, cardNumber: card.cardNumber, sport: card.sport || undefined });
  return hits.length > 0 && hits.every((hit) => !isBaseSection(hit.section));
}

/** The product's parallel rows name this card #'s prefix (Bowman's BP- rows), so they are this card's. */
function productCovers(products: readonly ProductRecord[], card: Pick<Candidate, "sport" | "yearLabel" | "setBrand" | "cardNumber">): boolean {
  const prefix = /^([a-z]+)/i.exec(card.cardNumber.trim())?.[1]?.toUpperCase() ?? "";
  const product = productForSet(products, card.sport, card.yearLabel, card.setBrand);
  return Boolean(prefix && product?.parallels.some((row) => row.cardPrefixes?.some((item) => item.toUpperCase() === prefix)));
}

/**
 * A slab whose player our list doesn't know has no sport, so no season and no checklist to look the
 * player up in. PSA prints the first year of a season ("2025 PANINI PRIZM" on a 2025-26 basketball
 * card). When the label names a parallel that only one sport's list for that year and set has
 * (Orange Pulsar is only in 2025-26 basketball Prizm), that is the sport. Two sports' lists having
 * it, or none, leaves it open.
 */
function withSportFromParallel(evidence: Evidence, products: readonly ProductRecord[] | null | undefined): Evidence {
  if (!evidence.slab || evidence.sport || evidence.parallelWords.length === 0 || !products?.length) return evidence;
  const setBrand = evidence.setNames[0] ?? "";
  const phrase = productPhrase(setBrand);
  if (!phrase || !evidence.yearLabel) return evidence;
  const sports = new Set<string>();
  for (const product of products) {
    if (!sameSeason(product.yearLabel, evidence.yearLabel) || productPhrase(product.product) !== phrase) continue;
    const list = parallelsIn([product], product.sport, product.yearLabel, product.product, evidence.cardNumber);
    if (coveringLabel(list, evidence.parallelWords).length > 0) sports.add(product.sport);
  }
  return sports.size === 1 ? { ...evidence, sport: [...sports][0] } : evidence;
}

/** Parallels (Refractor, Silver, Holo) arrived in the 1993-94 season: Finest's Refractor was the first. */
const FIRST_PARALLEL_YEAR = 1993;

/**
 * A pre-1993 set we have no parallel list for that year: the general list and the family lists
 * (Donruss Press Proofs, Prizm colors) describe modern products only, so "Which version?" offers
 * Base and Something else.
 */
function vintageWithoutList(
  products: readonly ProductRecord[] | null,
  card: Pick<Candidate, "sport" | "yearLabel" | "setBrand" | "cardNumber">,
): boolean {
  const year = Number(/^(\d{4})/.exec(card.yearLabel.trim())?.[1] ?? Number.NaN);
  if (!(year < FIRST_PARALLEL_YEAR)) return false;
  const listed = products?.length ? parallelsIn(products, card.sport, card.yearLabel, card.setBrand, card.cardNumber) : [];
  return listed.length === 0;
}

/** The parallel's own words all appear in what the card showed. */
function namedBy(option: ProductParallel, shown: readonly string[]): boolean {
  const own = words(parallelMatchKey(option.name));
  return own.length > 0 && own.every((word) => shown.includes(word));
}

function longestNamed(options: ProductParallel[], shown: readonly string[]): ProductParallel[] {
  const named = options.filter((option) => namedBy(option, shown));
  if (named.length <= 1) return named;
  const longest = Math.max(...named.map((option) => words(option.name).length));
  return named.filter((option) => words(option.name).length === longest);
}

/** Words a label adds to a color that the list's name may leave off: "GOLD REFRACTOR" is the list's Gold. */
const LABEL_OPTIONAL_WORDS = new Set(["refractor", "border"]);

/**
 * The list's parallels that are the label's variety, whole: every word of the name is on the
 * label, and the label printed nothing more (bar "Refractor" or "Border" after a color).
 * "ORANGE PULSAR" is not the list's Orange, and "GOLD WAVE" is neither Gold nor Wave.
 */
function coveringLabel(options: ProductParallel[], printed: readonly string[]): ProductParallel[] {
  // A label prints "RED WHITE BLUE" for the list's "Red White and Blue": the joining word never decides it.
  const joined = (list: readonly string[]) => list.filter((word) => word !== "and");
  const shown = joined(printed);
  const covering = options.filter((option) => {
    const own = joined(words(parallelMatchKey(option.name)));
    if (own.length === 0 || !own.every((word) => shown.includes(word))) return false;
    const extra = shown.filter((word) => !own.includes(word));
    return extra.every((word) => LABEL_OPTIONAL_WORDS.has(word)) && (extra.length === 0 || own.some((word) => !LABEL_OPTIONAL_WORDS.has(word)));
  });
  if (covering.length <= 1) return covering;
  const longest = Math.max(...covering.map((option) => words(option.name).length));
  const longestOnes = covering.filter((option) => words(option.name).length === longest);
  // "Red/Ice" and "Red-Ice" are one parallel: the label named it, so one spelling is kept.
  const keys = new Set(longestOnes.map((option) => parallelWordKey(option.name)));
  return keys.size === 1 ? [longestOnes[0]] : longestOnes;
}

/** A parallel's words, hyphens and slashes aside, in one order. "Red/Ice" and "Red Ice" share a key. */
function parallelWordKey(name: string): string {
  return words(parallelMatchKey(name))
    .filter((word) => word !== "and")
    .slice()
    .sort()
    .join(" ");
}

/** Every word of the parallel is on the label. "Red Ice" is in "Red Ice". "True Red" is not. */
function containedInLabel(name: string, shown: readonly string[]): boolean {
  const own = words(parallelMatchKey(name)).filter((word) => word !== "and" && !LABEL_OPTIONAL_WORDS.has(word));
  return own.length > 0 && own.every((word) => shown.includes(word));
}

/** Colors a set pairs with a pattern ("Red Stars", "Blue Hyper", "Green Pulsar"). Silver stands alone. */
const PAIRING_COLORS = new Set(["red", "blue", "green", "orange", "purple", "pink", "black", "white", "yellow", "gold", "bronze", "aqua", "teal", "neon"]);

/** A parallel's own words as a label would print them: no joining "and", no word a label may add or leave off. */
function ownParallelWords(name: string): string[] {
  return words(parallelMatchKey(name)).filter((word) => word !== "and" && !LABEL_OPTIONAL_WORDS.has(word));
}

/**
 * The list's parallels that carry every word of `option` and more ("Red Stars" and "Red Wave"
 * for "Red"), at a print run the label doesn't rule out. Base is never one.
 */
function longerParallels(options: ProductParallel[], option: ProductParallel, labelRun: number | null): ProductParallel[] {
  const own = ownParallelWords(option.name);
  if (own.length === 0) return [];
  return options.filter((other) => {
    if (labelRun != null && other.serialRun != null && other.serialRun !== labelRun) return false;
    const theirs = ownParallelWords(other.name);
    return theirs.length > own.length && own.every((word) => theirs.includes(word));
  });
}

/** A word with the digits a phone reads for letters put back: "star5" is "stars", "h0l0" is "holo". */
function lookalike(word: string): string {
  return word.replace(/5/g, "s").replace(/0/g, "o").replace(/[1l]/g, "i").replace(/8/g, "b");
}

/** The list's parallels the label's words name whole once look-alike letters and digits count as the same. */
function nearlyNamed(options: ProductParallel[], printed: readonly string[], labelRun: number | null): ProductParallel[] {
  const shown = printed.filter((word) => word !== "and" && !LABEL_OPTIONAL_WORDS.has(word)).map(lookalike);
  if (shown.length === 0 || !printed.some((word) => /\d/.test(word))) return [];
  return options.filter((option) => {
    if (labelRun != null && option.serialRun != null && option.serialRun !== labelRun) return false;
    const own = ownParallelWords(option.name).map(lookalike);
    return own.length === shown.length && own.every((word) => shown.includes(word));
  });
}

/** Finishes a base chrome card already looks like: the border can't tell them apart. */
const CHROME_FINISH = new Set(["SILVER", "REFRACTOR", "HOLO", "PRIZM", "CHROME", "SHIMMER", "MOJO"]);

/**
 * The color every sold listing with this print run names ("GREEN" from
 * "Green Refractor /99" and "Green 61/99"), or "" when they don't agree or
 * none names one. One listing that disagrees leaves it open.
 */
function titleColor(titles: readonly TitleFacts[], run: number | null, border: string | null = null): string {
  const named = titles
    .filter((item) => item.colors.length > 0 && (run == null ? item.runs.length === 0 : item.runs.includes(run)))
    .map((item) => item.colors.flatMap((phrase) => phrase.split(" ")));
  if (named.length === 0) return "";
  // Most of the sales name one parallel: that's it (Pink/Red /299, with one Base /299 listing that's mislabeled).
  const groups = new Map<string, { words: string[]; count: number }>();
  for (const list of named) {
    const key = [...new Set(list)].sort().join(" ");
    const group = groups.get(key) ?? { words: [...new Set(list)], count: 0 };
    group.count += 1;
    groups.set(key, group);
  }
  const ranked = [...groups.values()].sort((a, b) => b.count - a.count);
  if (ranked[0].count >= 2 && ranked[0].count * 2 > named.length) return ranked[0].words.join(" ");
  // All of them share a color: that much is sure (Green from "Green Refractor" and "Green").
  const shared = named[0].filter((word) => named.every((list) => list.includes(word)));
  if (shared.length > 0) return [...new Set(shared)].join(" ");
  // The titles offer a few parallels at this run: the border's color picks one, only when exactly one fits.
  if (border) {
    // A chrome finish (Silver, Refractor, Holo, Prizm) is never told from the border: base chrome looks the same.
    const fits = ranked.filter(
      (group) =>
        !group.words.some((word) => CHROME_FINISH.has(word.toUpperCase())) &&
        group.words.some((word) => word.toLowerCase() === border.toLowerCase()),
    );
    if (fits.length === 1) return fits[0].words.join(" ");
  }
  return "";
}

/** The one print run the sold titles naming this parallel agree on, or null. */
function titleRunFor(titles: readonly TitleFacts[], parallel: string): number | null {
  const own = words(parallel);
  const runs = new Set<number>();
  for (const item of titles) {
    const shown = item.colors.flatMap((phrase) => words(phrase));
    if (!own.every((word) => shown.includes(word))) continue;
    if (item.runs.length !== 1) return null;
    runs.add(item.runs[0]);
  }
  return runs.size === 1 ? [...runs][0] : null;
}

/** "2026" → "2025"; "2025-26" → "2024-25". "" when the label isn't a year. */
export function yearBefore(label: string): string {
  const season = /^(\d{4})-(\d{2})$/.exec(label.trim());
  if (season) return `${Number(season[1]) - 1}-${String((Number(season[2]) + 99) % 100).padStart(2, "0")}`;
  return /^\d{4}$/.test(label.trim()) ? String(Number(label.trim()) - 1) : "";
}

/** A label's variety longer than this is not offered back as a choice: a parallel's name is a few words. */
const MAX_PRINTED_WORDS = 3;

/** How many versions "Which version?" offers, Base included. */
const CLOSEST_VERSIONS = 5;

/**
 * The versions closest to Base on a label that names no parallel, always unnumbered (a numbered
 * card prints its run). First the look-alikes, with no color of their own (Refractor, X-Fractor,
 * Silver, Holo). A set with none of those offers its unnumbered colors instead. Plain names lead
 * ("Refractor" before "Negative Refractor"). Empty when the list has neither: then only Base.
 */
function closestToBase(checklist: readonly ProductParallel[]): ProductParallel[] {
  const spaced = (name: string) => name.trim().split(/\s+/).length;
  const unnumbered = checklist
    .map((option, index) => ({ option, index, kind: parallelSwatch(option.name).kind }))
    .filter(({ option }) => option.serialRun == null && !option.runVaries && parallelMatchKey(option.name) !== "base");
  const lookalike = (kind: string) => kind === "shimmer" || kind === "neutral";
  const pool = unnumbered.some(({ kind }) => lookalike(kind)) ? unnumbered.filter(({ kind }) => lookalike(kind)) : unnumbered;
  const rank = (kind: string) => (kind === "shimmer" ? 0 : 1);
  return pool
    .sort((a, b) => rank(a.kind) - rank(b.kind) || spaced(a.option.name) - spaced(b.option.name) || a.index - b.index)
    .slice(0, CLOSEST_VERSIONS - 1)
    .map(({ option }) => option);
}

/** A finish the card can print. "Chrome" and "Prizm" also name whole sets, so those count only on a different set. */
const READ_FINISH = new Set(["refractor", "holo", "foil", "chrome", "prizm"]);

/** Finish words actually read. A word that is the set's own name is not a finish. */
function finishWordsRead(lines: readonly string[], setBrand: string): string[] {
  const tokens = words(lines.join(" "));
  const set = new Set(words(setBrand));
  const found: string[] = [];
  const add = (word: string) => {
    if (!found.includes(word)) found.push(word);
  };
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token === "refractor" || token === "superfractor" || token.endsWith("fractor")) add("refractor");
    if (token === "holo" || token === "foil") add(token);
    if ((token === "chrome" || token === "prizm") && !set.has(token)) add(token);
  }
  return found.filter((word) => READ_FINISH.has(word));
}

function paperWordRead(lines: readonly string[]): boolean {
  return words(lines.join(" ")).includes("paper");
}

/** Refractor, holo, foil, chrome, prizm: the chrome side of a paper-or-chrome pair. */
function chromeFinishName(name: string): boolean {
  return words(name).some((word) => word === "refractor" || word.endsWith("fractor") || word === "holo" || word === "foil" || word === "chrome" || word === "prizm");
}

function nameHasFinish(name: string, finish: string): boolean {
  if (finish === "chrome") return chromeFinishName(name);
  if (finish === "refractor") return words(name).some((word) => word === "refractor" || word.endsWith("fractor"));
  return words(name).includes(finish);
}

/** Parallels printed to this run, never Base. */
function parallelsAtRun(checklist: readonly ProductParallel[], run: number): ProductParallel[] {
  return checklist.filter((option) => option.serialRun === run && parallelMatchKey(option.name) !== "base");
}

function openVersion(run: number | null, options: readonly ProductParallel[], ask: boolean): ParallelPick {
  return {
    parallel: "",
    sureness: "unsure",
    serialRun: run,
    options: options.slice(0, MAX_PARALLEL_OPTIONS),
    ...(ask ? { ask: true } : {}),
  };
}

/** The one parallel in `options` these words name, or null when they name none or more than one. */
function oneNamedParallel(options: readonly ProductParallel[], shown: readonly string[]): ProductParallel | null {
  const named = longestNamed([...options], shown);
  if (named.length === 1) return named[0];
  if (named.length > 1) return null;
  const label = parallelLabel([shown.join(" ")]);
  const loose = options.filter((option) => sameParallelLoosely(option.name, label));
  return loose.length === 1 ? loose[0] : null;
}

/**
 * Sold titles may name one parallel among several that fit a finish only when every title
 * that names a parallel (and this print run) names that same one, and our list prints it
 * to this run. A split, a lean, or a parallel from another run does not.
 */
function agreedFinishParallel(
  titles: readonly TitleFacts[],
  pool: readonly ProductParallel[],
  checklist: readonly ProductParallel[],
  run: number,
): ProductParallel | null {
  const elsewhere = checklist.filter((option) => !pool.some((item) => item.name === option.name) && parallelMatchKey(option.name) !== "base");
  const names: string[] = [];
  for (const title of titles) {
    if (!title.runs.includes(run) || title.colors.length === 0) continue;
    const shown = [...new Set(title.colors.flatMap((phrase) => words(phrase)))];
    const inPool = oneNamedParallel(pool, shown);
    if (inPool) {
      names.push(inPool.name);
      continue;
    }
    const other = oneNamedParallel(elsewhere, shown);
    if (other) {
      names.push(other.name);
      continue;
    }
    return null;
  }
  if (names.length === 0 || new Set(names).size !== 1) return null;
  return pool.find((option) => option.name === names[0] && option.serialRun === run) ?? null;
}

/**
 * On a raw card, the serial and any finish word that was read are decided before the parallel.
 * A read print run never settles on Base. One parallel at that run is named only when the finish
 * agrees. Two that fit the finish stay on the pick list with nothing chosen. Sold titles keep
 * one of them only when every title that names a parallel names that same one, and our list
 * prints it to this run. A finish the list doesn't have at that run leaves the version open,
 * and the print run stays.
 */
function settleSerialFinish(
  evidence: Evidence,
  checklist: readonly ProductParallel[],
  pick: ParallelPick,
  lines: readonly string[],
  setBrand: string,
  titles: readonly TitleFacts[] = [],
): ParallelPick {
  // The collector's own pick is the version: no finish word on the card overrules it.
  if (evidence.slab || evidence.insert || evidence.versionPicked) return pick;
  const run = evidence.serial ? Number(evidence.serial.run) : null;
  const finishes = finishWordsRead(lines, setBrand);
  const paper = paperWordRead(lines);
  const atRun = run != null ? parallelsAtRun(checklist, run) : [];
  // A stamped run is never Base, even when the list has no parallel at that run.
  if (run != null && parallelMatchKey(pick.parallel) === "base") return openVersion(run, atRun, true);
  if (finishes.length === 0 && !paper) return pick;

  const colors = evidence.parallelWords.filter((word) => COLOR_WORDS.has(word));
  const fitsFinish = (name: string) => {
    if (finishes.length > 0) return finishes.every((finish) => nameHasFinish(name, finish));
    return !chromeFinishName(name);
  };
  const poolOf = (options: readonly ProductParallel[]) => {
    const finished = options.filter((option) => fitsFinish(option.name));
    if (colors.length === 0) return finished;
    const colored = finished.filter((option) => colors.some((color) => words(option.name).includes(color)));
    return colored.length > 0 ? colored : finished;
  };

  if (run != null) {
    const pool = poolOf(atRun);
    if (pool.length === 1) {
      if (pick.parallel === pool[0].name) return pick;
      return { parallel: pool[0].name, sureness: "likely", serialRun: run, options: pool, source: "card" };
    }
    if (pool.length > 1) {
      // A parallel the card itself named still stands. One that sold titles leaned toward
      // stands only when every one of those titles names it, and the list prints it to this run.
      if (pick.source === "sales") {
        const agreed = agreedFinishParallel(titles, pool, checklist, run);
        if (agreed && agreed.name === pick.parallel) return pick;
        return openVersion(run, pool, true);
      }
      if (pick.parallel && pool.some((option) => option.name === pick.parallel)) return pick;
      return openVersion(run, pool, true);
    }
    // The finish rules out the parallel we would have named, and no other at this run fits it.
    if (pick.parallel && !fitsFinish(pick.parallel)) return openVersion(run, atRun, atRun.length === 1);
    if (!pick.parallel) return openVersion(run, atRun, atRun.length === 1);
    return pick;
  }

  if (!pick.parallel || fitsFinish(pick.parallel)) return pick;
  const unnumbered = checklist.filter((option) => option.serialRun == null && !option.runVaries && parallelMatchKey(option.name) !== "base");
  const pool = poolOf(unnumbered);
  if (pool.length === 1) return { parallel: pool[0].name, sureness: "likely", serialRun: null, options: pool, source: "card" };
  return openVersion(null, pool, false);
}

function pickParallel(
  evidence: Evidence,
  checklist: ProductParallel[],
  titles: readonly TitleFacts[] = [],
  /** Last year's parallels of the same set: quick picks for a numbered card this year's list can't place. */
  yearAgo: ProductParallel[] = [],
  /** A pre-1993 set with no parallel list: "Which version?" offers Base alone (and Something else). */
  baseOnly = false,
  /** The list is this year and set's own. False: a set family's general list, which can't show what a color pairs with. */
  ownList = true,
  /** A raw card of a pre-1993 set that never had a second version, pinned to its card #: Base, when nothing says otherwise. */
  baseSettles = false,
  /** The list can be this card's by its print run alone (runCanName). False: an insert or autograph, whose runs are its own. */
  runNames = true,
): ParallelPick {
  const runOf = (option: ProductParallel | undefined) => option?.serialRun ?? null;

  if (evidence.slab || evidence.versionPicked) {
    // The card's own checklist versions join the set's list when the label contains them.
    // "Red Ice" is then on the list a 2022-23 Prizm slab is matched against, ahead of Red and True Red.
    if (evidence.listedVersions?.length && evidence.parallelWords.length > 0) {
      const have = new Set(checklist.map((option) => parallelWordKey(option.name)));
      const extra = evidence.listedVersions.filter((option) => containedInLabel(option.name, evidence.parallelWords) && !have.has(parallelWordKey(option.name)));
      if (extra.length > 0) checklist = [...checklist, ...extra];
    }
    // A serial stamped on the label ("432/499", "/99") is the card's run.
    const labelRun = evidence.serial ? Number(evidence.serial.run) : null;
    if (evidence.parallelWords.length === 0) {
      // A numbered card is never Base: with no parallel named, it stays open.
      if (labelRun != null) return { parallel: "", sureness: "unsure", serialRun: labelRun, options: [] };
      const base = checklist.find((option) => parallelMatchKey(option.name) === "base") ?? { name: "Base", serialRun: null };
      // The label's variety line read, and all it named was the insert this card # is in
      // ("DOWNTOWN"): the plain insert. The line was there, so nothing is asked.
      if (evidence.insertOnLabel && !evidence.labelDoubt) return { parallel: "Base", sureness: "sure", serialRun: null, options: [{ name: "Base", serialRun: null }] };
      // A pre-1993 set with no list of ours had no parallels to print: a label read whole, with no
      // variety line, is the base card. Nothing to ask.
      if (baseOnly && !evidence.labelDoubt) return { parallel: base.name, sureness: "sure", serialRun: null, options: [base] };
      // A base label prints no variety line, and neither does one whose variety line didn't read.
      // So we always ask "Which version?", Base first, in every set. Never Base on our say-so.
      return { parallel: "", sureness: "unsure", serialRun: null, options: baseOnly ? [base] : [base, ...closestToBase(checklist)] };
    }
    // The list's "Red White and Blue" is the "Red White & Blue" sold titles read as: one name for one parallel.
    const named = coveringLabel(checklist, evidence.parallelWords).map((option) =>
      parallelLabel([option.name]) === "Red White & Blue" ? { ...option, name: "Red White & Blue" } : option,
    );
    const printed = titleCase(evidence.parallelWords.join(" "));
    // The collector's own pick ("Which version?") is the version: the list's name for it, else as picked.
    if (evidence.versionPicked) {
      const option = named.length === 1 ? named[0] : { name: printed, serialRun: labelRun };
      return { parallel: option.name, sureness: "sure", serialRun: labelRun ?? runOf(option), options: [option] };
    }
    // The label names exactly one parallel on this set's list, whole, on a read nothing casts doubt on.
    if (named.length === 1 && !evidence.labelDoubt) {
      // The list has a longer parallel that carries every word of this one ("Red Stars" beside
      // "Red"): a word hidden on the label (a thumb, a sticker, glare) would read exactly like
      // this, and the phone would be sure of it. Asked, the named one first: a tap beats a wrong price.
      // "Stars" beside "Red Stars" is different: the hidden word would come first, and the phone
      // can prove none did when the line starts at the label's left edge with its other lines.
      // Named only when every longer one is ruled out.
      const longer = longerParallels(checklist, named[0], labelRun);
      const own = ownParallelWords(named[0].name);
      // The label printed its closing word after the parallel ("GOLD REFRACTOR"): the end of the
      // line read, so no word is hidden after it ("Gold Wave").
      const endRead = LABEL_OPTIONAL_WORDS.has(evidence.parallelWords[evidence.parallelWords.length - 1] ?? "");
      const ruledOut = longer.every((other) => {
        const theirs = ownParallelWords(other.name);
        if (theirs.slice(-own.length).join(" ") === own.join(" ")) return evidence.varietyAtMargin === true;
        if (theirs.slice(0, own.length).join(" ") === own.join(" ")) return endRead;
        return false;
      });
      // A color alone, on a set we have only the family's general list for: that list can't show
      // the patterns this year's colors pair with (Red Stars, Blue Hyper), so it is asked too.
      // The card's own checklist is that list: "Blue" on it is Blue.
      const onCardList = evidence.listedVersions?.some((option) => parallelWordKey(option.name) === parallelWordKey(named[0].name)) ?? false;
      const colorAlone = !ownList && !onCardList && own.length === 1 && PAIRING_COLORS.has(own[0]);
      if (!colorAlone && ruledOut) return { parallel: named[0].name, sureness: "sure", serialRun: labelRun ?? runOf(named[0]), options: named };
      return { parallel: "", sureness: "unsure", serialRun: labelRun, options: [named[0], ...longer].slice(0, MAX_PARALLEL_OPTIONS) };
    }
    // Anything else is asked ("Which version?"), never named: words the list doesn't have whole
    // (a misread, a line off the card inside the case), a set with no list of ours, or a read in
    // doubt. Offered, in order: the list's parallels that carry every word the label printed, the
    // label's own words (when short enough to be a parallel's name), then the list's parallels
    // that share only some of them. Never one at another print run than the label's own.
    const isNamed = (option: ProductParallel) => named.some((item) => sameParallelLoosely(item.name, option.name));
    const shared = (option: ProductParallel) => words(parallelMatchKey(option.name)).filter((word) => evidence.parallelWords.includes(word)).length;
    const close = checklist
      .map((option, index) => ({ option, index, count: shared(option) }))
      .filter(({ option, count }) => count > 0 && parallelMatchKey(option.name) !== "base" && (labelRun == null || option.serialRun == null || option.serialRun === labelRun))
      .sort((a, b) => Number(isNamed(b.option)) - Number(isNamed(a.option)) || b.count - a.count || words(a.option.name).length - words(b.option.name).length || a.index - b.index);
    const whole = close.filter(({ count }) => count === evidence.parallelWords.length).map(({ option }) => option);
    const partial = close.filter(({ count }) => count < evidence.parallelWords.length).map(({ option }) => option);
    // A letter read as the digit it looks like ("STAR5"): the one parallel on the list it would be
    // is offered first, in place of the misread. Still asked, never named.
    const near = named.length === 0 ? nearlyNamed(checklist, evidence.parallelWords, labelRun) : [];
    const asPrinted =
      near.length !== 1 && evidence.parallelWords.length <= MAX_PRINTED_WORDS && !close.some(({ option }) => sameParallelLoosely(option.name, printed)) ? [{ name: printed, serialRun: labelRun }] : [];
    const nearFirst = near.length === 1 ? near : [];
    const offered = [...nearFirst, ...whole, ...asPrinted, ...partial].filter((option, index, list) => list.findIndex((item) => item.name === option.name) === index);
    // Nothing of ours to offer (a long junk line, a set with no list): the closest to Base, so the sheet still asks first.
    const options = offered.length > 0 ? offered : labelRun != null ? [] : closestToBase(checklist);
    return { parallel: "", sureness: "unsure", serialRun: labelRun, options: options.slice(0, MAX_PARALLEL_OPTIONS) };
  }

  // A raw card of a pre-1993 set we have no list for: the family's list (Donruss Press Proofs)
  // describes modern products only, so none of it is this card's. Base alone is offered, as on a slab.
  if (baseOnly) checklist = [];
  const run = evidence.serial ? Number(evidence.serial.run) : null;
  // A color word printed on the card wins. Otherwise a clear sold title for this print run can pin one.
  const printedColor = evidence.parallelWords.length > 0;
  // Sold titles may pick a parallel only for a card with a read print run. An unnumbered card's
  // base can look like its Silver/Refractor (Prizm, Optic, Select, Mosaic), so titles never flip it.
  // An autograph or a named variation is never Base either, so titles that agree may name its color.
  const neverBase = run != null || evidence.isAuto || Boolean(evidence.subset);
  // A patch card whose serial wasn't read: its versions differ by run, so a color most titles name
  // (the Red /99 that sold last week) says nothing about this one. Open, never a guess.
  const runMissed = Boolean(evidence.isRelic) && run == null;
  const soldColor = neverBase && !runMissed ? titleColor(titles, run, evidence.border) : "";

  // A printed insert is the card's own name (Instinct), not a guess. Its color comes from the card or a sold title.
  if (evidence.insert) {
    const color = printedColor ? titleCase(evidence.parallelWords.join(" ")) : soldColor ? parallelLabel([soldColor]) : "";
    const name = color ? `${evidence.insert} ${color}` : evidence.insert;
    const options: ProductParallel[] = [{ name, serialRun: run }];
    if (name !== evidence.insert) options.push({ name: evidence.insert, serialRun: run });
    return { parallel: name, sureness: "likely", serialRun: run, options };
  }

  if (baseOnly && run == null && !printedColor && !evidence.isAuto && !evidence.subset && !evidence.isRelic) {
    const base: ProductParallel = { name: "Base", serialRun: null };
    // The set came in one version, and nothing on the card or in its sold titles names another:
    // Base, likely (the collector sees it and can change it). One title that names a version
    // (Tiffany, Gold, a print run) and it is asked instead, Base alone until the sales add theirs.
    const titlesQuiet = titles.every((item) => item.colors.length === 0 && item.runs.length === 0 && !item.insert && !item.early && !item.sapphire);
    if (baseSettles && titlesQuiet) return { parallel: base.name, sureness: "likely", serialRun: null, options: [base], source: "era" };
    return { parallel: "", sureness: "unsure", serialRun: null, options: [base] };
  }
  const fitsRun = run == null ? checklist : checklist.filter((option) => option.serialRun === run || option.runVaries);
  if (run != null && fitsRun.length === 1) {
    // The only parallel at this run. Sure once the card's print or its sold titles name it too;
    // on the run alone it is likely, and its sales price from the run's majority.
    const only = fitsRun[0];
    const backed = namedBy(only, evidence.parallelWords) || (Boolean(soldColor) && sameParallelLoosely(parallelLabel([soldColor]), only.name));
    if (backed) return { parallel: only.name, sureness: "sure", serialRun: run, options: fitsRun };
    if (!runNames) return openVersion(run, [], false);
    return { parallel: only.name, sureness: "likely", serialRun: run, options: fitsRun, source: "run" };
  }
  // The card is numbered (15/97) and our list has a few parallels at that run: the photo's border
  // color picks one, only when exactly one of them names that color and nothing printed or sold
  // says otherwise. Likely, never sure: the collector sees it and can change it.
  if (runNames && run != null && fitsRun.length > 1 && !printedColor && !soldColor && evidence.border) {
    const border = evidence.border.toLowerCase();
    const colored = fitsRun.filter((option) => words(option.name).includes(border));
    if (colored.length === 1) return { parallel: colored[0].name, sureness: "likely", serialRun: run, options: fitsRun, source: "card" };
  }
  const named = longestNamed(fitsRun, evidence.parallelWords);
  if (named.length === 1) {
    return { parallel: named[0].name, sureness: "likely", serialRun: run ?? runOf(named[0]), options: named };
  }
  // The card prints its parallel ("REFRACTOR" on the back) and its run, and our list has no runs
  // for this set: the printed word is the parallel when it names exactly one on the list.
  if (run != null && fitsRun.length === 0 && printedColor) {
    const printedOnCard = longestNamed(checklist, evidence.parallelWords);
    if (printedOnCard.length === 1 && parallelMatchKey(printedOnCard[0].name) !== "base") {
      const option = { name: printedOnCard[0].name, serialRun: run };
      return { parallel: option.name, sureness: "likely", serialRun: run, options: [option], source: "card" };
    }
  }
  // Sold titles must not name one blue /150 when the card only showed "blue" and the list has several.
  if (!printedColor && soldColor && named.length === 0 && !colorRunAmbiguous(fitsRun.length > 0 ? fitsRun : checklist, run, colorsTheCardShowed(evidence))) {
    const fromList = longestNamed(fitsRun.length > 0 ? fitsRun : checklist, words(soldColor));
    const label = parallelLabel([soldColor]);
    // Titles skip "Border" and "Refractor": "Sky Blue" is the list's Sky Blue Border when only one
    // listed name is the same give or take those words. Never shortened, never picked from two.
    const fuller = (fitsRun.length > 0 ? fitsRun : checklist).filter(
      (option) => sameParallelLoosely(option.name, label) && words(option.name).length > words(label).length,
    );
    const pinned = fromList.length === 1 ? fromList[0].name : fuller.length === 1 ? fuller[0].name : label;
    return { parallel: pinned, sureness: "likely", serialRun: run, options: [{ name: pinned, serialRun: run }], source: "sales" };
  }
  // A numbered card is never Base, and with no checklist run that fits, any color would be a guess:
  // leave it open with no chips. The print run the card showed still shows on the sheet.
  // Then last year's parallels with the same run are offered as quick picks, never preselected.
  // Last year's name gives way to this year's for the same parallel: 2024's "Green Pattern" /99 is
  // 2025's Green Pattern Border, when exactly one name on this year's list is it, give or take Border.
  const thisYearsName = (option: ProductParallel): ProductParallel => {
    const same = checklist.filter((item) => sameParallelLoosely(item.name, option.name));
    return same.length === 1 ? { ...option, name: same[0].name } : option;
  };
  const sameRunLastYear =
    run != null && fitsRun.length === 0 ? yearAgo.filter((option) => option.serialRun === run && parallelMatchKey(option.name) !== "base").map(thisYearsName) : [];
  const pool = run != null && fitsRun.length === 0 ? sameRunLastYear : fitsRun;
  const ordered = [
    ...named,
    // An autograph, a variation and a numbered card are never offered Base.
    ...(neverBase ? [] : pool.filter((option) => !named.includes(option) && parallelMatchKey(option.name) === "base")),
    ...pool.filter((option) => !named.includes(option) && parallelMatchKey(option.name) !== "base"),
  ];
  // The photo's look (border color, rainbow sheen) puts the closest versions first and trims the
  // far colors. It only orders the picker: the parallel stays open, and Base is never chosen for them.
  const looked = evidence.look ? rankVersionsByLook(ordered, evidence.look, { runRead: run != null }) : ordered;
  return { parallel: "", sureness: "unsure", serialRun: run, options: looked.slice(0, MAX_PARALLEL_OPTIONS) };
}

function sureness(evidence: Evidence, card: Candidate, parallel: ParallelPick): ScanMatch["sureness"] {
  const hit = playerHit(evidence, card.playerName);
  const inDirectory = evidence.players.some((item) => compactName(item.name) === compactName(card.playerName));
  const printedOnly = !evidence.slab && !inDirectory && (!evidence.playerBothSides || Boolean(evidence.playerWeak));
  // A looked-up player is likely until the collector confirms: the card alone didn't say so.
  const player: FieldSureness =
    !hit ? "unsure" : hit.score === 1 && (inDirectory || !evidence.slab) && !printedOnly && !evidence.lookedUp ? "sure" : "likely";
  const year: FieldSureness =
    evidence.yearLabel && sameSeason(card.yearLabel, evidence.yearLabel)
      ? evidence.seasonFromChecklist
        ? "likely"
        : "sure"
      : copyrightFits(evidence, card.yearLabel)
        ? "likely"
        : "unsure";
  const index = setIndex(evidence, card.setBrand);
  const set: FieldSureness =
    index < 0 ? "unsure" : evidence.slab && !evidence.setText ? "sure" : index === 0 ? "likely" : "unsure";
  const number: FieldSureness =
    evidence.cardNumber && cardNumberKey(evidence.cardNumber) === cardNumberKey(card.cardNumber) ? "sure" : "unsure";
  return { player, year, set, number, parallel: parallel.sureness };
}

function synthesized(evidence: Evidence): Candidate | null {
  const playerName = bestPlayerName(evidence);
  if (!playerName && !evidence.playerOpen) return null;
  const setBrand = evidence.setNames[0] ?? (evidence.setText ? titleCase(evidence.setText) : "");
  // No year on the front: the back's © year is usually the card's year (marked likely, not sure).
  const year = evidence.yearLabel || (evidence.slab || evidence.yearOpen ? "" : evidence.copyrightYear);
  // A clearly printed name with a print run still shows the player, with the set and number open.
  // So does the nameplate of a player on our roster, read exactly, with nothing else read: the
  // player is right, and the year, set and # stay open for the back (or the pick list) to settle.
  const rosterNameplate = evidence.playerLocked && evidence.players.some((hit) => hit.score === 1 && hit.nameplate && !hit.more);
  const unprovenSetNameplate = Boolean(evidence.setUnproven) && evidence.playerLocked && evidence.players.some((hit) => hit.score === 1 && hit.nameplate);
  if (!year && !setBrand && !evidence.cardNumber && !(evidence.playerLocked && evidence.serial) && !rosterNameplate && !unprovenSetNameplate) return null;
  const sport = evidence.players[0]?.sport ?? evidence.sport;
  return {
    catalogId: null,
    playerName,
    sport,
    yearLabel: seasonFor(sport, year, setBrand),
    setBrand,
    cardNumber: evidence.cardNumber,
    isRookie: evidence.isRookie,
    rowsByParallel: new Map(),
  };
}

/** Every field the card showed agrees with this catalog card. */
function covers(card: Candidate, built: Candidate): boolean {
  if (compactName(card.playerName) !== compactName(built.playerName)) return false;
  if (built.yearLabel && !sameSeason(card.yearLabel, built.yearLabel)) return false;
  if (built.setBrand && !sameSet(card.setBrand, built.setBrand)) return false;
  if (built.cardNumber && cardNumberKey(card.cardNumber) !== cardNumberKey(built.cardNumber)) return false;
  return true;
}

/** A short set name the card's own text ruled out. "Topps Series 1" is Topps here. */
function ruledOut(evidence: Evidence, setBrand: string): boolean {
  return Boolean(evidence.ruledOutSets?.some((name) => checklistPhrase(name) === checklistPhrase(setBrand)));
}

function candidatesFrom(rows: readonly CatalogCard[], evidence: Evidence): Candidate[] {
  const byIdentity = new Map<string, Candidate>();
  for (const row of rows) {
    if (!playerHit(evidence, row.playerName)) continue;
    // A row whose number is a catalog SKU is junk: it never shows, not even as an alternative.
    if (looksLikeCatalogSku(row.cardNumber)) continue;
    if (ruledOut(evidence, row.setBrand)) continue;
    const key = identityKey(row);
    let card = byIdentity.get(key);
    if (!card) {
      card = {
        catalogId: row.id,
        playerName: row.playerName,
        sport: row.sport,
        yearLabel: row.yearLabel,
        setBrand: row.setBrand,
        cardNumber: row.cardNumber,
        isRookie: row.isRookie === true,
        rowsByParallel: new Map(),
      };
      byIdentity.set(key, card);
    }
    const parallelKey = parallelMatchKey(row.parallel || "Base");
    if (!card.rowsByParallel.has(parallelKey)) card.rowsByParallel.set(parallelKey, row.id);
    if (parallelKey === "base") card.catalogId = row.id;
  }
  const candidates = [...byIdentity.values()];
  const built = synthesized(evidence);
  // A printed insert (Instinct) is its own card: a base catalog row doesn't cover it.
  const coveredBy = (card: Candidate) => covers(card, built!) && (!evidence.insert || card.catalogId == null);
  if (built && !candidates.some(coveredBy)) candidates.push(built);
  return candidates;
}

/**
 * Cards named by cached sold listings for the player the card prints. The
 * title gives the year, set, card # and print run, so a card our catalog
 * doesn't have (a Mosaic, an insert) can still be found. Only titles with that
 * player's name count, and only ones that name a year and a set.
 */
function titleCandidates(
  evidence: Evidence,
  titles: readonly SoldTitle[],
  directory: readonly IndexedDirectoryPlayer[],
  checklists: readonly ChecklistProduct[] | null | undefined = null,
): Candidate[] {
  const playerName = bestPlayerName(evidence);
  if (!playerName) return [];
  const sport = evidence.players[0]?.sport ?? evidence.sport;
  const printedNumber = cardNumberKey(evidence.cardNumber);
  const printedRun = evidence.serial ? Number(evidence.serial.run) : null;

  // Every title for this player (and the printed # and run, when read), with or without a year or a set.
  const parsed = titles
    .slice(0, MAX_SOLD_TITLES)
    .map((sold) => (typeof sold?.title === "string" ? sold.title.trim() : ""))
    .filter((title) => title && !TITLE_LOT.test(title) && titleNamesPlayer(title, playerName))
    .map((title) => {
      const read = readRawCardText([title], directory);
      return { title, read, number: cardNumberKey(read.cardNumber), runs: titleRuns(title) };
    })
    .filter((item) => !otherSportTitle(item.read, sport))
    // An autograph code ends in its player's initials: CCS-JW is never a James Cook card.
    .filter((item) => !otherPlayerCode(item.read.cardNumber, playerName))
    .filter((item) => (!printedNumber || !item.number || item.number === printedNumber))
    .filter((item) => printedRun == null || item.runs.length === 0 || item.runs.includes(printedRun));

  // A seller's bare "Topps" is the maker, not the set, when the card is a Bowman one: a Bowman-only
  // code (BP-27) or any matching title that names Bowman.
  const bowmanCard = (number: string) =>
    BOWMAN_ONLY_PREFIXES.has(/^([a-z]+)-/.exec(number)?.[1]?.toUpperCase() ?? "") ||
    parsed.some((item) => item.number === number && item.read.setNames.some((name) => /^bowman/i.test(name)));
  const printedSet = evidence.setNames[0] ?? "";
  // Flagship Bowman prints the BCP Chrome Prospects, and sellers title them "Bowman Chrome Prospects".
  // When the checklist for the Bowman the card printed has this player at this number, it is that card.
  const inPrintedBowman =
    printedSet === "Bowman" &&
    Boolean(evidence.yearLabel && printedNumber && checklists?.length) &&
    playersAt(checklists!, { yearLabel: evidence.yearLabel, setBrand: printedSet, cardNumber: evidence.cardNumber }).some((hit) => namesAgree(hit.player, playerName));
  const titleSet = (item: (typeof parsed)[number]) => {
    const set = item.read.setNames[0] ?? "";
    if (BARE_MAKER_SET.has(set) && bowmanCard(item.number || printedNumber)) return "";
    if (inPrintedBowman && set === "Bowman Chrome") return printedSet;
    // A title for this card's product family ("Bowman U Chrome Sapphire", "Bowman Chrome U") backs the
    // set the card printed: Sapphire is settled separately, by the card or by most of the titles.
    if (printedSet && inSapphireFamily(printedSet) && inSapphireFamily(set)) return printedSet;
    // Sellers shorten it: "Bowman Sapphire", "Bowman Chrome U". Any Bowman title for a Bowman U card,
    // and a Sapphire title by the same maker, is this card's product.
    if (/^bowman u chrome/i.test(printedSet) && /^bowman\b/i.test(set)) return printedSet;
    if (printedSet && inSapphireFamily(printedSet) && SAPPHIRE_WORD.test(item.title) && words(set)[0] === words(printedSet)[0]) return printedSet;
    return set;
  };

  const groups = new Map<string, TitleGroup>();
  for (const item of parsed) {
    const set = titleSet(item);
    if (!set || ruledOut(evidence, set)) continue;
    const key = `${setMatchPhrase(set)}|${item.number}`;
    const group: TitleGroup = groups.get(key) ?? { set, number: item.read.cardNumber, years: new Map(), isRookie: false, titles: [], nudge: 0 };
    if (item.read.yearLabel) group.years.set(item.read.yearLabel, (group.years.get(item.read.yearLabel) ?? 0) + 1);
    if (item.read.isRookie) group.isRookie = true;
    group.titles.push(item.title);
    groups.set(key, group);
  }
  if (!printedNumber) settleSplitNumbers(evidence, groups);

  // No title names a set ("Aidan Miller Pink/Red /299 BP-27"): they still count toward the parallel of
  // the card the scan built, for its # and run.
  if (groups.size === 0) return [];
  const grouped = [...groups.values()];
  const candidates: Candidate[] = grouped.map((group) => {
    // The year most titles give; titles that skip it still count toward everything else.
    const year = [...group.years.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? (evidence.yearLabel || (evidence.yearOpen ? "" : evidence.copyrightYear));
    const number = cardNumberKey(group.number);
    // Agreement is counted across ALL matching titles for this card: no year, no set, or a maker's
    // bare name on a Bowman card all count; a title naming another set doesn't.
    const facts = parsed
      .filter((item) => !number || !item.number || item.number === number)
      .filter((item) => {
        const set = titleSet(item);
        return !set || sameSet(set, group.set);
      })
      .map((item) => ({ runs: item.runs, colors: item.read.parallelWords, insert: item.read.insert, sapphire: SAPPHIRE_WORD.test(item.title), early: EARLY_VERSION_WORDS.test(item.title) }));
    return {
      catalogId: null,
      playerName,
      sport,
      yearLabel: seasonFor(sport, year, group.set),
      setBrand: group.set,
      cardNumber: group.number,
      isRookie: group.isRookie,
      rowsByParallel: new Map(),
      titles: facts,
      ...(group.nudge ? { numberNudge: group.nudge } : {}),
      ...(group.openSplit ? { openSplit: true } : {}),
    };
  });
  // A card a title names must exist: the loaded checklist has to put this player at that card #.
  return candidates.map((card, index) => onChecklist(card, checklists, grouped[index].titles)).filter((card): card is Candidate => card !== null);
}

/** Every row the loaded checklists for this card's year and set have for its player: the card # and its section. */
function listedCards(
  card: Pick<Candidate, "playerName" | "sport" | "yearLabel" | "setBrand">,
  checklists: readonly ChecklistProduct[] | null | undefined,
): { number: string; section: string }[] {
  if (!checklists?.length || !card.playerName || !card.yearLabel || !card.setBrand) return [];
  const phrase = productPhrase(card.setBrand);
  const products = checklists.filter(
    (product) => sameSeason(product.yearLabel, card.yearLabel) && productPhrase(product.product) === phrase && (!card.sport || product.sport.toLowerCase() === card.sport.toLowerCase()),
  );
  return products.flatMap((product) =>
    product.sections.flatMap((section) => section.cards.filter(([, player]) => namesAgree(player, card.playerName)).map(([number]) => ({ number, section: section.name }))),
  );
}

/** The checklist lists this player at more than one card # in this year and set: which one is in hand, only the card can say. */
function severalListed(card: Pick<Candidate, "playerName" | "sport" | "yearLabel" | "setBrand">, checklists: readonly ChecklistProduct[] | null | undefined): boolean {
  return new Set(listedCards(card, checklists).map((row) => checklistNumberKey(row.number))).size > 1;
}

/** A section that is signed or holds a relic: last in a pick list, since most cards in hand are neither. */
const HIT_SECTION = /\b(?:autographs?|autos?|signatures?|signed|relics?|remnants?|memorabilia|patch(?:es)?|swatch(?:es)?|materials?|jerseys?)\b/i;

/**
 * The player's cards on the checklist for the year and set a raw card read, when its card # is open
 * and he has more than one there: choices for the collector, his base card first, signed and relic
 * cards last. Empty with a card # read, on a slab, or with one card (or none) listed.
 */
function cardChoicesFor(match: Pick<ScanMatch, "playerName" | "sport" | "yearLabel" | "setBrand" | "cardNumber" | "grade">, checklists: readonly ChecklistProduct[] | null | undefined): NonNullable<ScanMatch["cardChoices"]> {
  if (match.grade || match.cardNumber.trim()) return [];
  const seen = new Set<string>();
  const rows = listedCards(match, checklists).filter((row) => {
    const key = checklistNumberKey(row.number);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  if (rows.length < 2) return [];
  const order = (section: string) => (isBaseSection(section) ? 0 : HIT_SECTION.test(section) ? 2 : 1);
  return rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => order(a.row.section) - order(b.row.section) || a.index - b.index)
    .map(({ row }) => ({ cardNumber: row.number, insertName: isBaseSection(row.section) ? "" : row.section }));
}

/**
 * A card named by sold titles, checked against the checklist for its year and set, when that list
 * is loaded and knows the player. Sellers drop an insert's prefix ("Hardwood Stars #17" is HS-17),
 * so a # the list doesn't put him at is not a card of his:
 *   - the list has him at that #: the card, as it is;
 *   - the digits are exactly one of his code rows there (17 and HS-17): that code, its insert named
 *     by the checklist as for any card # in an insert. Several of his codes end in those digits
 *     (AK-17, TB-17, HS-17): the one whose insert every one of these titles names ("Hardwood Stars");
 *   - anything else: no such card, so it is never shown.
 * No list loaded for that year and set, or one that doesn't have the player at all (a list that is
 * not complete): nothing is checked and the card stays.
 */
function onChecklist(card: Candidate, checklists: readonly ChecklistProduct[] | null | undefined, titles: readonly string[] = []): Candidate | null {
  if (!checklists?.length || !card.cardNumber || !card.yearLabel || !card.setBrand) return card;
  const rows = listedCards(card, checklists);
  if (rows.length === 0) return card;
  const key = checklistNumberKey(card.cardNumber);
  if (rows.some((row) => checklistNumberKey(row.number) === key)) return card;
  if (!/^\d+$/.test(key)) return null;
  const coded = rows.filter((row) => /^[a-z]+\d*-?\d+$/i.test(row.number.trim()) && checklistNumberKey(row.number).replace(/^[a-z]+/, "") === key);
  const plain = (text: string) => ` ${text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `;
  const named = coded.length > 1 && titles.length > 0 ? coded.filter((row) => titles.every((title) => plain(title).includes(plain(row.section)))) : coded;
  const codes = [...new Set(named.map((row) => row.number))];
  return codes.length === 1 ? { ...card, cardNumber: codes[0] } : null;
}

/** Sold titles for one set and card # (# "" when they give none). */
type TitleGroup = { set: string; number: string; years: Map<string, number>; isRookie: boolean; titles: string[]; nudge: number; openSplit?: boolean };

/** Titles for one card # count as a second card only with 2+ of them: one is a seller's slip. */
const SPLIT_NUMBER_MIN_TITLES = 2;
const NUMBER_NUDGE = 20;

/**
 * The card printed no # we read, and its sold titles name 2+ cards of this player in one set, each
 * in 2+ titles (Select's Concourse #47 and Club Level #247). How many sold says nothing about which
 * one is in hand. The card picks one when it can: a number alone on its back that one of them has,
 * or, on a slab, the label's variety in only one of them's titles ("CONCOURSE"). Then that one is
 * nudged up and the rest down. Otherwise every one is nudged down and a card with the # open leads:
 * open beats wrong, and the numbers stay under "Or one of these".
 */
function settleSplitNumbers(evidence: Evidence, groups: Map<string, TitleGroup>) {
  const bySet = new Map<string, TitleGroup[]>();
  for (const group of groups.values()) {
    if (!group.number || group.titles.length < SPLIT_NUMBER_MIN_TITLES) continue;
    const phrase = setMatchPhrase(group.set);
    bySet.set(phrase, [...(bySet.get(phrase) ?? []), group]);
  }
  for (const [phrase, split] of bySet) {
    if (split.length < 2) continue;
    let picked = split.filter((group) => evidence.backNumbers.includes(cardNumberKey(group.number)));
    if (picked.length !== 1 && evidence.slab && evidence.parallelWords.length > 0) {
      const says = (title: string) => {
        const titleWords = new Set(words(title));
        return evidence.parallelWords.every((word) => titleWords.has(word));
      };
      picked = split.filter((group) => group.titles.some(says));
    }
    if (picked.length === 1) {
      for (const group of split) group.nudge = group === picked[0] ? NUMBER_NUDGE : -NUMBER_NUDGE;
      continue;
    }
    for (const group of split) group.nudge = -NUMBER_NUDGE;
    const openKey = `${phrase}|`;
    if (!groups.has(openKey)) {
      const years = new Map<string, number>();
      for (const group of split) for (const [year, count] of group.years) years.set(year, (years.get(year) ?? 0) + count);
      groups.set(openKey, { set: split[0].set, number: "", years, isRookie: split.some((group) => group.isRookie), titles: split.flatMap((group) => group.titles), nudge: 0, openSplit: true });
    }
  }
}

/** How far an OCR'd print run can be from the run sold titles agree on (/298 for /299). */
const RUN_MISREAD = 2;

/**
 * The read print run when a sold title backs it. When none does but 2+ titles for this player
 * (and card #, when read) agree on one run within 2 of it, the titles' run: OCR misread a digit.
 * The read run then counts as unsure.
 */
function withAgreedRun(evidence: Evidence, titles: readonly SoldTitle[], directory: readonly IndexedDirectoryPlayer[]): Evidence {
  const playerName = bestPlayerName(evidence);
  if (!evidence.serial || !playerName || titles.length === 0) return evidence;
  const read = Number(evidence.serial.run);
  if (!Number.isInteger(read) || read <= 0) return evidence;
  const printedNumber = cardNumberKey(evidence.cardNumber);
  const runs = titles
    .slice(0, MAX_SOLD_TITLES)
    .map((sold) => (typeof sold?.title === "string" ? sold.title.trim() : ""))
    .filter((title) => title && !TITLE_LOT.test(title) && titleNamesPlayer(title, playerName))
    .filter((title) => !printedNumber || cardNumberKey(readRawCardText([title], directory).cardNumber) === printedNumber)
    .map((title) => titleRuns(title));
  if (runs.some((list) => list.includes(read))) return evidence;
  const counts = new Map<number, number>();
  for (const list of runs) {
    for (const run of new Set(list)) if (run !== read && Math.abs(run - read) <= RUN_MISREAD) counts.set(run, (counts.get(run) ?? 0) + 1);
  }
  const agreed = [...counts.entries()].filter(([, count]) => count >= 2);
  if (agreed.length !== 1) return evidence;
  return { ...evidence, serial: { ...evidence.serial, run: String(agreed[0][0]) }, runUnsure: true };
}

/** Facts from matching titles that name no set and no other card #, for the card the scan built. */
function looseTitleFacts(
  evidence: Evidence,
  titles: readonly SoldTitle[],
  directory: readonly IndexedDirectoryPlayer[],
): TitleFacts[] {
  const playerName = bestPlayerName(evidence);
  const printedNumber = cardNumberKey(evidence.cardNumber);
  if (!playerName || !printedNumber) return [];
  const printedRun = evidence.serial ? Number(evidence.serial.run) : null;
  return titles
    .slice(0, MAX_SOLD_TITLES)
    .map((sold) => (typeof sold?.title === "string" ? sold.title.trim() : ""))
    .filter((title) => title && !TITLE_LOT.test(title) && titleNamesPlayer(title, playerName))
    .map((title) => ({ title, read: readRawCardText([title], directory), runs: titleRuns(title) }))
    .filter((item) => cardNumberKey(item.read.cardNumber) === printedNumber && item.read.setNames.length === 0)
    .filter((item) => printedRun == null || item.runs.includes(printedRun))
    .map((item) => ({ runs: item.runs, colors: item.read.parallelWords, insert: item.read.insert, sapphire: SAPPHIRE_WORD.test(item.title), early: EARLY_VERSION_WORDS.test(item.title) }));
}

/** Catalog and sold-listing candidates for the same card become one, keeping the catalog row. */
function mergeTitleCandidates(candidates: Candidate[], fromTitles: Candidate[]): Candidate[] {
  let out = [...candidates];
  // The open-# card from split titles says everything the scan's bare card does, and more.
  for (const open of fromTitles.filter((card) => card.openSplit)) {
    out = out.filter((card) => !(card.catalogId == null && !card.titles?.length && covers(open, card)));
  }
  for (const card of fromTitles) {
    const key = identityKey(card);
    const same = out.find((item) => identityKey(item) === key);
    if (same) same.titles = [...(same.titles ?? []), ...(card.titles ?? [])];
    else out.unshift(card);
  }
  return out;
}

/** How much the cached sold listings back this card: more listings, a matching print run, the printed insert. */
function titleScore(evidence: Evidence, card: Candidate): number {
  const titles = card.titles ?? [];
  if (titles.length === 0) return 0;
  let score = Math.min(TITLE_SUPPORT_MAX, TITLE_SUPPORT * titles.length);
  const run = evidence.serial ? Number(evidence.serial.run) : null;
  if (run != null) {
    if (titles.some((item) => item.runs.includes(run))) score += 12;
    else if (titles.every((item) => item.runs.length > 0)) score -= 6;
  }
  if (evidence.insert) {
    score += titles.some((item) => item.insert === evidence.insert) ? 10 : -6;
  }
  return score;
}

/**
 * A printed name we don't know and the card doesn't back: real only when a catalog row or a sold
 * title carries it. With neither, the name is dropped and the player stays open.
 */
function withVerifiedPlayer(evidence: Evidence, rows: readonly CatalogCard[], titles: readonly SoldTitle[]): Evidence {
  if (!evidence.playerUnverified || !evidence.playerText) return evidence;
  const name = titleCase(evidence.playerText);
  const named =
    rows.some((row) => compactName(row.playerName) === compactName(name)) ||
    titles.slice(0, MAX_SOLD_TITLES).some((item) => titleNamesPlayer(item.title, name));
  if (named) return { ...evidence, playerUnverified: false };
  // The name is dropped, not the card: the set, year, # and run it printed still show, with the player open.
  return { ...evidence, playerText: "", playerLocked: false, playerBothSides: false, playerOpen: true };
}

/**
 * A near match (RONDON for Rodon, one or two letters off a roster name) is a guess until something
 * else on the card backs it: the card's own team line is that player's team, or a sold or active
 * title for this card names the player. A title is for this card when it gives the card # the card
 * printed, or, with no # to compare, the same set (and no other year). With neither, the guess is
 * dropped and the player stays open: never the near player, never the misread as a new player.
 * An exact name (accents aside: Rodón is Rodon) is never a guess.
 */
function withBackedNearPlayer(
  evidence: Evidence,
  read: ScanRead,
  titles: readonly SoldTitle[],
  directory: readonly IndexedDirectoryPlayer[],
): Evidence {
  if (!evidence.players.some((hit) => hit.score < 1)) return evidence;
  const cardTeams = read.kind === "raw" ? [read.front, read.back].map((side) => side?.team?.name ?? "").filter(Boolean) : [];
  const printedNumber = cardNumberKey(evidence.cardNumber);
  const printedSet = evidence.setNames[0] ?? "";
  const parsed = titles
    .slice(0, MAX_SOLD_TITLES)
    .map((sold) => (typeof sold?.title === "string" ? sold.title.trim() : ""))
    .filter((title) => title && !TITLE_LOT.test(title))
    .map((title) => ({ title, read: readRawCardText([title], directory) }));
  const titled = (name: string) =>
    parsed.some((item) => {
      if (!titleNamesPlayer(item.title, name) || otherSportTitle(item.read, evidence.sport)) return false;
      const number = cardNumberKey(item.read.cardNumber);
      if (printedNumber && number) return number === printedNumber;
      const set = item.read.setNames[0] ?? "";
      // A maker's bare name ("Topps") is on every card it makes: it never says this is the card.
      if (!printedSet || !set || BARE_MAKER_SET.has(printedSet) || !sameSet(set, printedSet)) return false;
      return !evidence.yearLabel || !item.read.yearLabel || sameSeason(item.read.yearLabel, evidence.yearLabel);
    });
  // "AARON JONES" is Aaron Jones Sr. when the card prints that name and nothing else to check:
  // no set, no card #. A missing Jr. beside a real card # stays a near match for the checklist.
  const suffixOnly = (hit: RawPlayerHit) => {
    const bare = withoutSuffix(hit.name);
    return bare !== hit.name && normInterest(hit.line) === normInterest(bare);
  };
  const nothingElse = !evidence.setNames[0] && !evidence.setText && !evidence.cardNumber;
  const backed = (hit: RawPlayerHit) => hit.score === 1 || (Boolean(hit.team) && cardTeams.includes(hit.team!)) || titled(hit.name) || (nothingElse && suffixOnly(hit));
  const players = evidence.players.filter(backed);
  if (players.length === evidence.players.length) return evidence;
  if (players.length > 0) return { ...evidence, players };
  // The guess is dropped, not the card: its set, year, # and run still show, with the player open.
  return { ...evidence, players: [], playerText: "", playerLocked: false, playerBothSides: false, playerUnverified: false, playerOpen: true };
}

/** Fewest matching titles before "most of them" means anything. */
const SAPPHIRE_MIN_TITLES = 2;

/**
 * Most sold titles for this exact card say Sapphire: the same player, the same card # (required)
 * and, on a numbered card, the same print run. Fewer than two such titles is no majority.
 */
function mostTitlesSaySapphire(evidence: Evidence, card: Candidate, titles: readonly SoldTitle[]): boolean {
  const number = cardNumberKey(card.cardNumber);
  if (!card.playerName || !number || evidence.slab) return false;
  const run = evidence.serial ? Number(evidence.serial.run) : null;
  const pattern = new RegExp(`(?:^|[^a-z0-9])${number.replace(/[^a-z0-9]/g, "[^a-z0-9]?")}(?:[^a-z0-9]|$)`, "i");
  const same = titles
    .slice(0, MAX_SOLD_TITLES)
    .map((sold) => (typeof sold?.title === "string" ? sold.title.trim() : ""))
    .filter((title) => title && !TITLE_LOT.test(title) && titleNamesPlayer(title, card.playerName) && pattern.test(title))
    .filter((title) => (run == null ? titleRuns(title).length === 0 : titleRuns(title).includes(run)));
  const sapphire = same.filter((title) => SAPPHIRE_WORD.test(title)).length;
  return same.length >= SAPPHIRE_MIN_TITLES && sapphire * 2 > same.length;
}

function scanLines(read: ScanRead): string[] {
  if (read.kind === "slab") return [read.label.setName, read.label.setText, read.label.varietyText].filter(Boolean);
  return [...read.front.lines, ...(read.back?.lines ?? [])];
}

/**
 * Topps Holiday H# and HC# are two cards. A text read that already landed on that set
 * keeps H# when the card shows nothing chrome, moves to HC# when it does, and offers
 * both when the signals don't settle it. Any other set is unchanged.
 */
function withHolidayChrome(matches: ScanMatch[], evidence: Evidence, checklists: readonly ChecklistProduct[], lines: readonly string[]): ScanMatch[] {
  const top = matches[0];
  if (!top || checklists.length === 0) return matches;
  // Only the card the scan already called Topps Holiday. A different set on top is left alone.
  const fromEvidence = holidayProductName(evidence.setNames[0] ?? "") ?? holidayProductName(evidence.setText);
  const setBrand = holidayProductName(top.setBrand) || (top.setBrand.trim() ? null : fromEvidence);
  const cardNumber = top.cardNumber || evidence.cardNumber;
  if (!setBrand || !cardNumber) return matches;
  const serial = evidence.serial ? Number(evidence.serial.run) : null;
  const decision = decideHolidayNumber(
    { playerName: top.playerName, sport: top.sport, yearLabel: top.yearLabel, setBrand, cardNumber },
    {
      setText: [setBrand, evidence.setText, ...evidence.setNames, ...lines].join(" "),
      parallels: evidence.parallelWords,
      serialRun: serial != null && Number.isInteger(serial) && serial > 0 ? serial : null,
    },
    checklists,
  );
  if (decision.kind === "chrome") return [{ ...top, setBrand, cardNumber: decision.cardNumber }, ...matches.slice(1)];
  if (decision.kind === "base") return [{ ...top, setBrand, cardNumber: decision.cardNumber }, ...matches.slice(1)];
  if (decision.kind === "both") {
    return [
      {
        ...top,
        setBrand,
        cardNumber: "",
        sureness: { ...top.sureness, number: "unsure" },
        cardChoices: [
          { cardNumber: decision.base, insertName: "" },
          { cardNumber: decision.chrome, insertName: "Chrome" },
        ],
      },
      ...matches.slice(1),
    ];
  }
  return matches;
}

/** Two spellings of one person: the same last name and first letter ("Alex Ovechkin" and "Alexander Ovechkin"). */
function sameSurname(left: string, right: string): boolean {
  const initials = initialsOf(left);
  const surname = (name: string) => words(withoutSuffix(name)).pop() ?? "";
  return Boolean(initials) && initials === initialsOf(right) && surname(left) === surname(right);
}

/**
 * A letters-only code (CPA-KG) no one backs, taken off the match it is on. With the set's checklist
 * loaded the code stays when it is this player's there, or when no one has it, the set uses that
 * prefix, and it ends in his initials (CPA-KG, RRA-MNA): a list can miss a signed card. Anything else
 * was misread (CPF-KG) or is someone else's. Done last, on the finished match, so nothing else read
 * off the card, a sold title or a catalog row moves into the empty #.
 */
function withoutMisreadCode(match: ScanMatch, evidence: Evidence, checklists: readonly ChecklistProduct[] | null | undefined, soldTitles: readonly SoldTitle[]): ScanMatch {
  const code = match.cardNumber.trim().toUpperCase();
  if (evidence.slab || match.catalogId || !checklists?.length || !match.setBrand || /\d/.test(code) || !LETTERS_CODE.test(code)) return match;
  if (checklistNumberKey(code) !== checklistNumberKey(evidence.cardNumber)) return match;
  const cards = checklists
    .filter((product) => checklistPhrase(product.product) === checklistPhrase(match.setBrand))
    .filter((product) => !match.yearLabel || sameSeason(product.yearLabel, match.yearLabel))
    .filter((product) => !match.sport || product.sport.toLowerCase() === match.sport.toLowerCase())
    .flatMap((product) => product.sections.flatMap((section) => section.cards))
    .filter(([number]) => LETTERS_CODE.test(number));
  if (cards.length === 0) return match;
  const there = cards.filter(([number]) => checklistNumberKey(number) === checklistNumberKey(code));
  const name = match.playerName;
  if (name && there.some(([, player]) => namesAgree(player, name) || sameSurname(player, name))) return match;
  if (there.length === 0) {
    if (soldTitles.some((item) => item.title.toUpperCase().includes(code) && titleNamesPlayer(item.title, name))) return match;
    const [prefix, end] = code.split("-");
    const [first, last] = initialsOf(name);
    const usesPrefix = cards.some(([number]) => number.toUpperCase().startsWith(`${prefix}-`));
    // With no name to check it by, the prefix alone decides.
    if (usesPrefix && (!name || (Boolean(last) && end[0] === first && end.slice(1).includes(last)))) return match;
  } else if (!evidence.players.some((hit) => hit.score === 1)) {
    // The name isn't one we know exactly, so it may be the name that was misread.
    return match;
  }
  const open: ScanMatch = { ...match, cardNumber: "", sureness: { ...match.sureness, number: "unsure" } };
  delete open.cardChoices;
  delete open.insertName;
  const cardChoices = cardChoicesFor(open, checklists);
  return cardChoices.length > 0 ? { ...open, cardChoices } : open;
}

/** The card prints another sport's mark, and nothing on it (a product line, a team, a position) says one of the store's sports. */
function otherSportCard(read: Extract<ScanRead, { kind: "raw" }>): boolean {
  const sides = [read.front, read.back].filter((side): side is RawCardRead => Boolean(side));
  if (!sides.some((side) => side.lines.some(otherSportLine))) return false;
  const own = sides.flatMap((side) => [productLineOf(side.lines)?.sport ?? "", side.team?.sport ?? "", side.sportHint, side.baseballSign ? "baseball" : ""]);
  return !own.some((sport) => STORE_SPORTS.has(sport.toLowerCase()));
}

export function rankScanMatches(
  read: ScanRead,
  rows: readonly CatalogCard[],
  options: RankOptions,
): ScanMatchResult {
  // The card or the label says it is a reprint: never the original card. No card is shown, the
  // same as a read that conflicts with every card we know ("We couldn't pin this one down").
  if (readSaysReprint(read)) return { matches: [], unpinned: true, settled: false };
  // A UFC or a soccer card: the store has baseball, basketball, football and hockey lists, and a
  // Select #12 on one of those is never this card's player.
  if (read.kind === "raw" && options.checklists?.length && otherSportCard(read)) {
    options = { ...options, checklists: options.checklists.filter((product) => !STORE_SPORTS.has(product.sport.toLowerCase())) };
  }
  const read0: Evidence = withVerifiedPlayer(
    withAgreedRun(
      withBackedNearPlayer(
        withLookedUpPlayer(
          withChecklistNumber(
            withPlayerFromToppsNumber(withSportFromParallel(evidenceFrom(read, options.directory), options.products), options.checklists, options.directory),
            options.checklists,
            read.kind === "raw" ? read.front.lines.join(" ") : "",
            read.kind === "raw" ? [...read.front.lines, ...(read.back?.lines ?? [])] : [],
          ),
          options.soldTitles ?? [],
          options.checklists,
          options.directory,
          read.kind === "raw" ? [...read.front.lines, ...(read.back?.lines ?? [])].join(" ") : "",
        ),
        read,
        options.soldTitles ?? [],
        options.directory,
      ),
      options.soldTitles ?? [],
      options.directory,
    ),
    rows,
    options.soldTitles ?? [],
  );
  // A slab's label, with its checklist: a number whose "#" didn't read, and an insert named where the parallel goes.
  const evidence: Evidence = withLabelInsert(withLabelNumber(withSeasonFromChecklists(read0, options.checklists), options.checklists), options.checklists);
  // No name was read, but the year, set and card # were: the card still shows, with the player open.
  // The same when the set was printed in full and a year was printed beside the brand, or, for
  // football and baseball, the © year. The player and the card # stay open. A one-word logo is
  // not enough, and a © year never picks a basketball or hockey season on its own.
  // A big-league stat table on the back ("MAJ. LEA. TOTALS") backs a set printed in full the same way.
  // Lines shaped like a name and none we can call the player ("NIGHT MOVES", a weight class, two that could be him):
  // what else the card printed still shows, with the player open.
  if (!bestPlayerName(evidence) && read.kind === "raw" && (read.front.nameUnclear || read.back?.nameUnclear)) evidence.playerOpen = true;
  const calendarYear =
    (evidence.sport === "Football" || evidence.sport === "Baseball") && /^\d{4}$/.test(evidence.copyrightYear) && !evidence.yearOpen;
  if (!bestPlayerName(evidence) && !evidence.playerOpen && (cardKeyOf(evidence) || (evidence.setInFull && (Boolean(evidence.yearLabel) || calendarYear || (read.kind === "raw" && !BARE_MAKER_SET.has(evidence.setNames[0] ?? "") && printsStatHeader(read.back?.lines ?? [])))))) {
    evidence.playerOpen = true;
  }
  const fromTitles = evidence.slab && !bestPlayerName(evidence) ? [] : titleCandidates(evidence, options.soldTitles ?? [], options.directory, options.checklists);
  const merged = mergeTitleCandidates(candidatesFrom(rows, evidence), fromTitles);
  // The card printed no # we read, and the checklist lists him at more than one in a year and set:
  // sold titles and catalog rows say what exists and what sold, never which of his cards is in
  // hand. A card with the # open leads there (no title's parallel or run on it), his cards are
  // offered to pick from (cardChoices), and the numbered ones stay below as alternatives.
  const unread = (card: Pick<Candidate, "playerName" | "sport" | "yearLabel" | "setBrand" | "cardNumber">) =>
    !evidence.slab && !evidence.cardNumber && Boolean(card.cardNumber) && severalListed(card, options.checklists);
  for (const card of merged.filter(unread)) {
    const open = (item: Candidate) => !item.cardNumber && compactName(item.playerName) === compactName(card.playerName) && sameSeason(item.yearLabel, card.yearLabel) && sameSet(item.setBrand, card.setBrand);
    if (merged.some(open)) continue;
    const sibling: Candidate = { ...card, catalogId: null, cardNumber: "", titles: [], rowsByParallel: new Map(), numberNudge: 0, openSplit: false };
    // It says everything the scan's bare card does (the player, nothing else read), and the year and set.
    for (let index = merged.length - 1; index >= 0; index -= 1) {
      if (merged[index].catalogId == null && !merged[index].cardNumber && !merged[index].titles?.length && covers(sibling, merged[index])) merged.splice(index, 1);
    }
    merged.push(sibling);
  }
  if (fromTitles.length === 0 && !(evidence.slab && !bestPlayerName(evidence))) {
    const loose = looseTitleFacts(evidence, options.soldTitles ?? [], options.directory);
    for (const card of merged) {
      // Never on a card whose # is open among several of his: those titles are for his other cards.
      if (!card.cardNumber && !evidence.slab && severalListed(card, options.checklists)) continue;
      if (!card.titles?.length && compactName(card.playerName) === compactName(bestPlayerName(evidence))) card.titles = loose;
    }
  }
  const printedLines = read.kind === "raw" ? [...read.front.lines, ...(read.back?.lines ?? [])] : [];
  const scored = merged.map((found) => {
    let card = found;
    // Sapphire the card didn't print: named only when most sold titles for this player, card # and run say so.
    const sapphireSet = sapphireOf(card.setBrand);
    const fromSales = sapphireSet && mostTitlesSaySapphire(evidence, card, options.soldTitles ?? []) ? sapphireSet : null;
    if (fromSales) card = { ...card, setBrand: fromSales };
    // In these sets "Sapphire" is the product: titles for the other edition don't vote on the parallel,
    // and the word itself is never a color.
    const titles = inSapphireFamily(card.setBrand)
      ? card.titles
          ?.filter((item) => Boolean(item.sapphire) === isSapphireSet(card.setBrand))
          .map((item) => ({ ...item, colors: item.colors.map((phrase) => phrase.replace(/\bsapphire\b/gi, " ").replace(/\s+/g, " ").trim()).filter(Boolean) }))
      : card.titles;
    const lastYear = yearBefore(card.yearLabel);
    // A raw autograph or patch card has its own versions, never the base card's: the set's list
    // counts only when its rows name this card's own code (Level Up Signatures' LU- rows). With
    // no list of its own nothing is offered, and no read serial or sold title names a base parallel.
    // Only the code read (NAA-DP): signed or a relic when the checklist's one section for it says so. Never a slab.
    const coded = evidence.slab ? null : codeSectionFor(card, options.checklists);
    const signedCard = !evidence.slab && (evidence.isAuto || Boolean(evidence.isRelic) || Boolean(coded) || Boolean(signedSectionFor(card, options.checklists, printedLines)));
    const ownRows = !signedCard || (Boolean(options.products?.length) && productCovers(options.products!, card));
    // Last year's list of the set is the base card's too: never an autograph's or a patch's.
    const yearAgo = ownRows && lastYear && options.products?.length ? parallelsIn(options.products, card.sport, lastYear, card.setBrand, card.cardNumber) : [];
    const setList = ownRows ? tierParallels(checklistFor(options.products, card, options.checklists), printedLines, insertSectionFor(card, options.checklists), card.setBrand) : [];
    // A card known only by its code is never the unnumbered Base: that is the base card's name.
    const tierList = coded ? setList.filter((option) => !(option.serialRun == null && !option.runVaries && parallelMatchKey(option.name) === "base")) : setList;
    const ownList = Boolean(options.products?.length) && parallelsIn(options.products!, card.sport, card.yearLabel, card.setBrand, card.cardNumber).length > 0;
    const vintage = vintageWithoutList(options.products, card);
    // Before parallels existed: a raw card pinned to its card #, in a set that never had a second
    // version (lib/scan/early-parallels.ts), with no insert or autograph section of its own.
    const baseSettles =
      vintage &&
      !evidence.slab &&
      Boolean(card.cardNumber) &&
      Boolean(evidence.cardNumber) &&
      cardNumberKey(evidence.cardNumber) === cardNumberKey(card.cardNumber) &&
      !hadEarlyParallel(card.yearLabel, card.setBrand) &&
      !evidence.insertSection &&
      !insertSectionFor(card, options.checklists) &&
      !signedSectionFor(card, options.checklists, printedLines);
    let parallel = settleSerialFinish(
      evidence,
      tierList,
      withoutSetName(
        pickParallel(evidence, tierList, titles, yearAgo, vintage, ownList, baseSettles, runCanName(card, options.products, options.checklists, printedLines)),
        tierList,
        card.setBrand,
      ),
      printedLines,
      card.setBrand,
      titles ?? [],
    );
    // Base from the era alone needs the card itself known: a player, year or set still unsure, or a
    // run the titles had to correct, and it is asked.
    if (parallel.source === "era") {
      const known = sureness(evidence, found, parallel);
      if (known.player === "unsure" || known.year === "unsure" || known.set === "unsure" || evidence.runUnsure || evidence.yearOpen) {
        parallel = { parallel: "", sureness: "unsure", serialRun: null, options: parallel.options };
      }
    }
    // The picker's full list: the card's own section's versions, else the set's. Never read by the matching above.
    const ownVersions = sectionVersionsFor(card, options.checklists);
    // A raw pre-1993 card with no list of ours: the family's modern list is never its versions.
    const versions = ownVersions.length > 0 ? ownVersions : vintage && !evidence.slab ? [] : tierList;
    const inDirectory = evidence.players.some((item) => compactName(item.name) === compactName(card.playerName));
    // A slab label prints no run: when every sold title for this parallel names the same one, use it.
    if (parallel.serialRun == null && parallel.parallel && card.titles?.length) {
      parallel.serialRun = titleRunFor(card.titles, parallel.parallel);
    }
    // A card in a case whose label didn't read: the label would name the version, and a word read off
    // the case may be half of it ("RED" of "RED STARS"). So it is always asked, as on any slab, with
    // Base first and what the card showed next. Never a version, or Base, on our say-so.
    if (evidence.cased && !evidence.versionPicked) {
      const isBase = (name: string) => parallelMatchKey(name) === "base";
      const shown = parallel.parallel && !isBase(parallel.parallel) ? [{ name: parallel.parallel, serialRun: parallel.serialRun }] : [];
      const run = evidence.serial && !evidence.runUnsure ? Number(evidence.serial.run) : null;
      const offered = [...shown, ...parallel.options.filter((option) => !isBase(option.name) && !shown.some((item) => parallelMatchKey(item.name) === parallelMatchKey(option.name)))];
      parallel = { parallel: "", sureness: "unsure", serialRun: run, options: run == null ? [{ name: "Base", serialRun: null }, ...offered] : offered };
    }
    const parallelBonus = parallel.sureness === "sure" ? 10 : parallel.sureness === "likely" ? 5 : 0;
    const rowId = parallel.parallel ? card.rowsByParallel.get(parallelMatchKey(parallel.parallel)) : undefined;
    // The insert this card # is in: the one the front named, else the checklist's section for it.
    const insertName =
      evidence.insertSection && checklistNumberKey(card.cardNumber) === checklistNumberKey(evidence.cardNumber)
        ? evidence.insertSection
        : // A slab whose player our list knows: its insert is only ever the one its label named (withLabelInsert).
          evidence.slab && !slabCardKey(evidence)
          ? ""
          : insertSectionFor(card, options.checklists);
    // An autograph or relic section never names an insert by the # alone: only when the card prints its name.
    const signed = insertName ? null : signedSectionFor(card, options.checklists, printedLines);
    // The run as the card showed it, for the hit reveal alone: nothing above or below reads it.
    const readSerialRun = evidence.serial && !evidence.runUnsure ? Number(evidence.serial.run) : null;
    const cardRun = readSerialRun != null && Number.isInteger(readSerialRun) && readSerialRun > 0 ? readSerialRun : null;
    const colorRunOpen =
      !parallel.parallel &&
      (Boolean(parallel.ask) || colorRunAmbiguous(versions.length > 0 ? versions : tierList, parallel.serialRun, colorsTheCardShowed(evidence)));
    const match: ScanMatch = {
      catalogId: rowId ?? card.catalogId,
      playerName: card.playerName,
      sport: card.sport,
      yearLabel: card.yearLabel,
      setBrand: card.setBrand,
      cardNumber: card.cardNumber,
      parallel: parallel.parallel,
      serialRun: parallel.serialRun,
      serialNo: evidence.serial?.number ?? "",
      isRookie: card.isRookie || evidence.isRookie,
      isAuto: evidence.isAuto || Boolean(signed?.isAuto) || Boolean(coded?.isAuto),
      ...(evidence.isRelic || signed?.isRelic || coded?.isRelic ? { isRelic: true } : {}),
      grade: evidence.grade,
      // Scored and judged as the set the card printed: Sapphire from sales rides on top of it.
      score: identityScore(evidence, found) + titleScore(evidence, found) + parallelBonus + (found.numberNudge ?? 0),
      sureness: sureness(evidence, found, parallel),
      parallelOptions: parallel.options,
      ...(versions.length > 0 ? { versions } : {}),
      ...(fromSales ? { setSource: "sales" as const } : {}),
      // Asked only on a raw card (a slab's label prints SAPPHIRE when it is one), and only from the
      // year that set first had a Sapphire Edition.
      ...(!evidence.slab && sapphireOptionFor(card.setBrand, card.yearLabel) ? { sapphireOption: sapphireOptionFor(card.setBrand, card.yearLabel)! } : {}),
      ...(evidence.subset ? { subset: evidence.subset } : {}),
      ...(insertName || signed ? { insertName: insertName || signed!.insertName } : {}),
      ...(read.kind === "raw" && [read.front, read.back].some((side) => side?.firstBowman) ? { firstBowman: true } : {}),
      ...(!evidence.slab && !inDirectory && card.playerName && compactName(card.playerName) === compactName(evidence.playerText) ? { playerNew: true } : {}),
      ...(parallel.source ? { parallelSource: parallel.source } : {}),
      ...(colorRunOpen ? { colorRunOpen: true } : {}),
      ...(evidence.runUnsure ? { runUnsure: true } : {}),
      ...(cardRun != null ? { runRead: cardRun } : {}),
      ...(evidence.cased && !evidence.versionPicked ? { versionAsked: true as const } : {}),
      ...(evidence.lookedUp && compactName(card.playerName) === compactName(evidence.lookedUp.name) ? { playerSource: evidence.lookedUp.source } : {}),
    };
    const cardChoices = cardChoicesFor(match, options.checklists);
    // The scan's own card with its set open: the sets it could be ride along, to pick from.
    const setChoices = !evidence.slab && !match.setBrand && evidence.setChoices?.length ? evidence.setChoices : null;
    // A Hoops or Bowman card under a card the Topps checklists placed: kept, last, and labeled.
    const otherBrand = toppsSettled(evidence) && OWN_NAME_BRAND.test(productPhrase(match.setBrand) || match.setBrand.toLowerCase());
    return { ...match, ...(cardChoices.length > 0 ? { cardChoices } : {}), ...(setChoices ? { setChoices } : {}), ...(otherBrand ? { otherBrand: true as const } : {}) };
  });

  // The card printed this player's name: never show anyone else.
  const locked = evidence.playerLocked ? compactName(bestPlayerName(evidence)) : "";
  const ranked = scored
    .filter((match) => !locked || compactName(match.playerName) === locked)
    .sort(
      (a, b) =>
        Number(Boolean(a.otherBrand)) - Number(Boolean(b.otherBrand)) ||
        Number(unread(a)) - Number(unread(b)) ||
        b.score - a.score ||
        Number(b.catalogId != null) - Number(a.catalogId != null),
    );
  // The hard guard: a card by another maker than the back signs, or with another card # than the
  // card printed, is never shown, not even as an alternative. None left: open, never a guess.
  const fitting = ranked.filter((match) => !conflictsWithCard(evidence, match));
  const matches = withHolidayChrome(fitting.slice(0, MAX_MATCHES), evidence, options.checklists ?? [], scanLines(read)).map((match) =>
    withoutMisreadCode(match, evidence, options.checklists, options.soldTitles ?? []),
  );
  const top = matches[0];
  const settled = Boolean(
    top &&
      top.sureness.player !== "unsure" &&
      (evidence.slab || top.sureness.player === "sure") &&
      top.sureness.year !== "unsure" &&
      top.sureness.set !== "unsure" &&
      top.sureness.number === "sure" &&
      top.sureness.parallel === "sure",
  );
  return {
    matches,
    settled,
    ...(ranked.length > 0 && fitting.length === 0 ? { unpinned: true } : {}),
    ...(read.kind === "raw" && read.cased ? { labelUnread: true as const } : {}),
  };
}

/** The match names another card # than the one the card printed, a season after its © year, or a set by another maker than the back signs. */
function conflictsWithCard(evidence: Evidence, match: Pick<ScanMatch, "cardNumber" | "setBrand" | "yearLabel" | "sport">): boolean {
  if (evidence.cardNumber && match.cardNumber && checklistNumberKey(match.cardNumber) !== checklistNumberKey(evidence.cardNumber)) return true;
  // A card is never from a season that starts after the year its back was printed (© 2026 is never 2027-28).
  const start = startYear(match.yearLabel);
  if (/^\d{4}$/.test(evidence.copyrightYear) && start != null && start > Number(evidence.copyrightYear)) return true;
  if (!match.setBrand) return false;
  // The card printed TOPPS as its set: a brand that prints its own name is another card. Hoops and
  // Bowman are Topps-made, so the maker check below lets them through; a Hoops card says Hoops on it.
  // A plain Topps back the checklists settled is different: a Hoops or Bowman back signs Topps too,
  // so those rows are kept, last and labeled (ScanMatch.otherBrand), never dropped.
  if (toppsSetRead(evidence) && !evidence.toppsBack && OWN_NAME_BRAND.test(productPhrase(match.setBrand) || match.setBrand.toLowerCase())) return true;
  // A Topps logo with its © line garbled still says who made the card.
  const cardMaker = evidence.backMaker ?? (evidence.toppsBack ? "Topps" : null);
  if (!cardMaker) return false;
  const maker = setMakerOf(match.setBrand, match.yearLabel, match.sport);
  return Boolean(maker) && maker !== cardMaker;
}

/** Topps-made brands that print their own name on the card. */
const OWN_NAME_BRAND = /^(?:nba )?(?:hoops|bowman)\b/;

/**
 * A raw card whose set is a Topps one and nothing else: every set it printed, or the one the Topps
 * checklists settled for its plain back, is named Topps ("Topps", "Topps Chrome"). A plain Topps
 * back with no set settled says only who made it (a Bowman back signs Topps too), so it is not one.
 */
function toppsSetRead(evidence: Evidence): boolean {
  if (evidence.slab || evidence.setText || evidence.setNames.length === 0) return false;
  return evidence.setNames.every((name) => toppsNamed(name));
}

/** A plain Topps back whose set the Topps checklists settled: the card printed no set name of its own. */
function toppsSettled(evidence: Evidence): boolean {
  return Boolean(evidence.toppsBack) && toppsSetRead(evidence);
}

/**
 * The top card's # came from sold titles or a catalog row, not from the card, and no loaded
 * checklist covers its year and set (the card printed neither, so none was asked for): that set's
 * checklist, to check the # against. A # is only ever shown when the checklist agrees it is his,
 * or the store has no checklist for that year and set. Null when there is nothing to check.
 */
export function unreadNumberChecklistKey(top: ScanMatch | undefined, loaded: readonly ChecklistProduct[] | null | undefined): ScanChecklistKey | null {
  if (!top || top.grade || !top.playerName || !top.yearLabel || !top.setBrand || !top.cardNumber || top.sureness.number === "sure") return null;
  const phrase = productPhrase(top.setBrand);
  if ((loaded ?? []).some((product) => sameSeason(product.yearLabel, top.yearLabel) && productPhrase(product.product) === phrase)) return null;
  return { years: [top.yearLabel], setBrand: top.setBrand, sport: top.sport };
}

export type MatchScanDeps = {
  directory: readonly IndexedDirectoryPlayer[];
  /** search_cards. Null means the search failed; the card's own read still counts. */
  search: (query: string, signal: AbortSignal) => Promise<CatalogCard[] | null>;
  /** Checklists. A failure falls back to the per-set lists. */
  products: () => Promise<readonly ProductRecord[]>;
  /**
   * Cached eBay sold listings (sold_comps_cache) whose titles name this player.
   * A cache read only: never Trawl, never a live eBay search. Null on failure.
   */
  soldTitles?: (playerName: string, signal: AbortSignal) => Promise<SoldTitle[] | null>;
  /** The checklists for the year and set the scan read. A failure is no lookup: the card's own read still counts. */
  checklists?: (card: ScanChecklistKey) => Promise<readonly ChecklistProduct[]>;
  signal: AbortSignal;
};

/**
 * How long a scan waits for the saved sold titles before it names the card without them. The card
 * never waits on prices: the server reads the same titles again for its solds (live-solds.ts), and
 * what they settle lands with them.
 */
export const SOLD_TITLES_WAIT_MS = 1200;

/** The value, or null after `ms`, on a failure, or with nothing to wait for. */
async function withinMs<T>(value: Promise<T | null> | null, ms: number): Promise<T | null> {
  if (!value) return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ms);
  });
  try {
    return await Promise.race([value, late]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Searches the catalog (at most 2 calls) and ranks. Null once aborted, e.g. by a retake. */
export async function matchScan(read: ScanRead, deps: MatchScanDeps): Promise<ScanMatchResult | null> {
  // Asked for together with the catalog, not after it. Neither needs what the catalog finds.
  const player = bestPlayerName(evidenceFrom(read, deps.directory));
  const card = scanChecklistKey(read, deps.directory);
  const asked = Date.now();
  const start = <T>(load: () => Promise<T>): Promise<T | null> => Promise.resolve().then(load).catch(() => null);
  const titles = player && deps.soldTitles && !deps.signal.aborted ? start(() => deps.soldTitles!(player, deps.signal)) : null;
  const productsAsked = deps.signal.aborted ? null : start(deps.products);
  const checklistsAsked = card && deps.checklists && !deps.signal.aborted ? start(() => deps.checklists!(card)) : null;
  const rows = new Map<string, CatalogCard>();
  for (const query of catalogQueriesFor(read, deps.directory)) {
    if (deps.signal.aborted) return null;
    const found = await deps.search(query, deps.signal);
    if (deps.signal.aborted) return null;
    for (const row of found ?? []) rows.set(row.id, row);
  }
  const products: readonly ProductRecord[] | null = await productsAsked;
  const checklists: readonly ChecklistProduct[] | null = await checklistsAsked;
  // Last, so the time the others took counts toward its wait.
  const soldTitles = await withinMs(titles, Math.max(0, SOLD_TITLES_WAIT_MS - (Date.now() - asked)));
  if (deps.signal.aborted) return null;
  const result = rankScanMatches(read, [...rows.values()], { directory: deps.directory, products, soldTitles, checklists });
  // Saved sold titles named a year, set and # the card didn't print: that set's checklist checks the #.
  const more = unreadNumberChecklistKey(result.matches[0], checklists);
  if (!more || !deps.checklists) return result;
  let extra: readonly ChecklistProduct[] = [];
  try {
    extra = await deps.checklists(more);
  } catch {
    extra = [];
  }
  if (deps.signal.aborted) return null;
  if (extra.length === 0) return result;
  return rankScanMatches(read, [...rows.values()], { directory: deps.directory, products, soldTitles, checklists: [...(checklists ?? []), ...extra] });
}
