import { canonicalParallelName, parallelAliasNames } from "@/lib/cards/parallels";
import { parseGrade, RAW_GRADE, SLAB_TITLE_GRADER_PATTERN } from "@/lib/card-options";
import type { CardFacts } from "./checklist-facts";
import { usdListing } from "./currency";
import { asSellersWrite, titleForCard, titleIsPrizmsTwin, titleIsLookAlike, titleMayBePrizmSet, titleMissesUpperDeckSet, titleNamesOtherLevel } from "./seller-names";
import { plainWords, saysPhrase } from "./insert-words";
import { filterPriceOutliers } from "./stats";
import type { CleanedSale, TrawlSoldResult } from "./types";

/** Card fields used for comps query + matching. */
export type MatchCard = {
  playerName: string;
  year: number;
  yearLabel?: string;
  setBrand: string;
  cardNumber?: string;
  noNumber?: boolean;
  parallel?: string;
  serialRun?: number | null;
  isAuto?: boolean;
  isRelic?: boolean;
  conditionType?: "raw" | "graded";
  /** Combined grade text e.g. "PSA 10" or "Raw". */
  grade?: string;
  /**
   * A named parallel whose print run we don't know (Quick Comp's Version pick from a list with
   * no runs): a sale may print a run or not. Never set with a serialRun, and never for Base.
   */
  anyRun?: boolean;
  /**
   * The other parallels on this card's own product list (its year, set and sport), by name: every
   * listed parallel that isn't this card's (lib/comps/known-run.ts). A sold title that names one is
   * that parallel's sale, never this card's: "Sandglitter" and "Rainbow Foilboard" are not on the
   * general parallel word list, but they are on 2026-27 Topps' own. Missing: no list for the card.
   */
  otherParallels?: readonly string[];
  /**
   * serialRun came from the checklist, not from the owner (lib/comps/known-run.ts). Sellers often
   * leave the run out ("Gold Refractor PSA 10"), so a title that prints no run counts; a title
   * that prints a different run never does. An owner-saved run keeps the strict rule.
   */
  runFromChecklist?: boolean;
  /**
   * The checklist has no other parallel of this card with one of its color words and its print run
   * (lib/comps/known-run.ts): a title's color word plus that run names this parallel, even with
   * the rest of the name missing ("Blue /500" for Blue Sandglitter /500).
   */
  colorRunUnique?: boolean;
  /**
   * The checklist prints this parallel in this card's range only (lib/comps/known-run.ts): a title
   * with no card number counts when the whole name, the parallel and the print run all match and
   * no other card number is in it.
   */
  numberOptional?: boolean;
  /**
   * The checklist prints no other parallel of this card at its print run (lib/comps/known-run.ts,
   * pricing fix 8): a title that prints exactly that run is this parallel's sale, whatever color it
   * calls it ("Pink/Red /299" for the Fuchsia Border /299).
   */
  runUnique?: boolean;
  /**
   * The print runs of other parallels on the card's own list that a title could mean once it leaves
   * "Border" out (Blue Pattern /150 beside Blue Border /150; null for a run that varies or none).
   * Empty or missing, once the list was read (borderListChecked): a title may skip "Border" (pricing fix 8). Otherwise only a title that prints
   * the card's run, with no such parallel at that run, may skip it.
   */
  borderRivalRuns?: readonly (number | null)[];
  /**
   * The card's own product list was found and read for borderRivalRuns (pricing fix 11). With no
   * list, an empty borderRivalRuns says nothing, so a title may not skip "Border".
   */
  borderListChecked?: boolean;
  /** What the checklist says this card is (lib/comps/read-card.ts). Missing: not on a list, or not certain. */
  facts?: CardFacts;
  gradeQualifier?: string | null;
  isRookie?: boolean;
  /** Used so a WNBA Prizm card can keep WNBA titles. */
  sport?: string;
};

/** "set" alone is not junk: only "complete set", "team set" and "set of" mean a set or a lot. */
const TITLE_JUNK =
  /\b(?:lot|lots|proxy|reprint|custom|candidate|worthy|you\s+pick|RP|bundle|complete\s+set|team\s+set|set\s+of)\b|\bx[2-9]\b|\b\d+\s*x\b|\b\d+\s*cards?\b/i;

const AUTO_RE = /\b(?:autos?|autographs?|autographed|signed)\b/i;
const RELIC_RE = /\b(?:patch|relic)\b/i;
/** "/99", "#/99", "23/99", "23 / 99". The left number is kept to spot seasons and grades. */
const SERIAL_RE = /(?:(\d+(?:\.\d+)?)\s*)?\/\s*(\d+)\b/g;
/**
 * "#'d to 99", "#d /99", "numbered to 99", "numbered /99". In "#'d 232/299" the number after the
 * words is the copy, not the run: SERIAL_RE reads that run (pricing fix 11).
 */
const SERIAL_WORDS_RE = /(?:#\s*['’]?\s*d\b|\bnumbered)\s*(?:to|out\s+of|of)?\s*\/?\s*#?(\d+)\b(?!\s*\/\s*\d)/gi;
const ONE_OF_ONE_RE = /\b(?:1\s*of\s*1|one\s+of\s+one)\b/i;
/** Graders / slab brands that disqualify a listing from raw comps. */
const GRADER_NAMES = SLAB_TITLE_GRADER_PATTERN;
const TITLE_GRADE_RE = new RegExp(
  `\\b(${GRADER_NAMES})\\s*(\\d+(?:\\.\\d+)?)\\b`,
  "i",
);
/**
 * PSA's own label wording between the grader and the grade: "PSA GEM MT 10", "PSA Gem Mint 10",
 * "PSA GEM-MT 10" (pricing fix 11). PSA only; every other grader reads as TITLE_GRADE_RE does.
 */
const PSA_GEM_MINT_RE = /\b(PSA)\s*gem[\s-]*(?:mt|mint)\s*(10)\b/i;
const GRADED_CUE_RE = new RegExp(
  `\\b(?:${GRADER_NAMES}|graded|slab)\\b|\\bGem\\s*Mint\\b`,
  "i",
);
const TITLE_HASH_NUMBER_RE = /#([A-Za-z0-9]+(?:-[A-Za-z0-9]+)*)/g;

const QUALIFIERS = ["OC", "MK", "ST", "PD", "OF", "MC"] as const;

/** Competing / sibling product lines for family exclusion. */
const SET_FAMILIES: { family: string; members: string[] }[] = [
  {
    family: "topps",
    members: [
      "topps now",
      "topps chrome",
      "topps chrome update",
      "topps cosmic chrome",
      "topps update",
      "topps heritage",
      "topps stadium club",
      "topps finest",
      "topps allen & ginter",
    ],
  },
  {
    family: "prizm",
    members: ["prizm draft picks", "prizm wnba", "fast break", "monopoly prizm"],
  },
  {
    family: "select",
    members: ["select"],
  },
  {
    family: "optic",
    members: ["donruss optic", "optic"],
  },
  {
    family: "bowman",
    members: [
      "bowman chrome",
      "bowman chrome sapphire",
      "bowman draft",
      "bowman sterling",
      "bowman's best",
    ],
  },
];

/**
 * Sets that print the same insert. Sellers title a Color Blast from Prizm
 * Draft Picks as "Prizm" or "Prizm Draft Picks", and people save it under
 * either name. The two sets count as one only when the saved card is that
 * insert and the title names it too. Every other rule still has to pass.
 */
const INSERT_RELATED_SETS: { sets: readonly string[]; inserts: readonly string[] }[] = [
  { sets: ["prizm", "prizm draft picks"], inserts: ["color blast"] },
];

/**
 * Inserts a card with no card number can still be searched by. Same names as
 * POPULAR_INSERTS (lib/cards/data/popular-inserts.ts imports this file, so
 * the list is repeated here and a test keeps the two equal).
 */
export const NAMED_INSERTS = ["kaboom", "downtown", "color blast"] as const;

function insertWords(value: string): string[] {
  return value.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
}

function wordsContainPhrase(words: readonly string[], phrase: string): boolean {
  return ` ${words.join(" ")} `.includes(` ${phrase} `);
}

/** The named insert in this card's parallel field, or null. */
export function namedInsertOf(parallel?: string): string | null {
  const words = insertWords(parallel ?? "");
  return NAMED_INSERTS.find((name) => wordsContainPhrase(words, name)) ?? null;
}

/**
 * Other set names that count as this card's set for this title: the saved
 * parallel is a shared insert and the title names that insert.
 */
function insertRelatedSets(title: string, setBrand?: string, parallel?: string): string[] {
  const cardSet = normalizeSetToken(setBrand ?? "");
  if (!cardSet) return [];
  const cardWords = insertWords(parallel ?? "");
  const titleWords = insertWords(title);
  const out: string[] = [];
  for (const group of INSERT_RELATED_SETS) {
    if (!group.sets.includes(cardSet)) continue;
    const shared = group.inserts.some(
      (insert) => wordsContainPhrase(cardWords, insert) && wordsContainPhrase(titleWords, insert),
    );
    if (!shared) continue;
    for (const name of group.sets) if (name !== cardSet) out.push(name);
  }
  return out;
}

/** The longest related set name a title prints, for telling two lines apart. */
function relatedSetLine(title: string, setBrand?: string): string {
  const cardSet = normalizeSetToken(setBrand ?? "");
  let line = "";
  for (const group of INSERT_RELATED_SETS) {
    if (!group.sets.includes(cardSet)) continue;
    for (const name of group.sets) {
      if (name.length > line.length && tokensInOrder(title, setNameTokens(name))) line = name;
    }
  }
  return line;
}

/**
 * Product names that are not the plain base set.
 * Used only when the saved set is that base (Fleer, not Fleer Ultra).
 */
export const SET_SUB_BRANDS: Record<string, readonly string[]> = {
  fleer: [
    "ultra",
    "tradition",
    "traditions",
    "crystal",
    "metal",
    "metal universe",
    "flair",
    "showcase",
    "e-x",
    "e-x2000",
    "skybox",
    "sky box",
    "focus",
    "mystique",
    "genuine",
    "authentix",
    "platinum",
    "tradition update",
    "greats",
  ],
  topps: [
    "chrome",
    "topps now",
    "update",
    "cosmic",
    "heritage",
    "finest",
    "stadium club",
    "bowman",
    "archives",
    "gallery",
    "gold label",
    "tribute",
    "inception",
    "museum",
    "allen & ginter",
    "gypsy queen",
    "sapphire",
    "ignite",
    "resurgence",
    "bob ross",
  ],
  prizm: ["draft picks", "prizm monopoly", "monopoly", "wnba"],
  donruss: ["optic", "elite", "clearly"],
  contenders: ["optic"],
  bowman: ["chrome", "draft", "bowman's best", "bowmans best", "sterling", "platinum"],
  "upper deck": [
    "spx",
    "sp authentic",
    "exquisite",
    "ultimate",
    "black diamond",
    "mvp",
  ],
};

const SET_KEYWORDS = [
  "select",
  "mosaic",
  "optic",
  "donruss",
  "contenders",
  "national treasures",
  "immaculate",
  "flawless",
  "chronicles",
  "spectra",
  "absolute",
  "phoenix",
  "obsidian",
  "revolution",
  "hoops",
  "court kings",
  "monopoly",
  "prizm",
  "bowman",
  "topps chrome",
  "topps now",
  "topps cosmic",
  "topps heritage",
  "topps update",
  "topps",
  "upper deck",
  "fleer",
  "skybox",
  "score",
  "leaf",
  "panini instant",
  "panini certified",
  "donruss optic",
  "prizm draft picks",
  "bowman's best",
] as const;

const PARALLEL_KEYWORDS = [
  "silver",
  "holo",
  "refractor",
  "gold",
  "green",
  "blue",
  "red",
  "pink",
  "purple",
  "orange",
  "black",
  "white",
  "cracked ice",
  "wave",
  "scope",
  "shimmer",
  "mojo",
  "camo",
  "tie-dye",
  "disco",
  "lazer",
  "laser",
  "hyper",
  "pulsar",
  "neon",
  "snakeskin",
  "ice",
  "sparkle",
  "velocity",
  "ruby",
  "press proof",
  "no huddle",
  "choice",
  "fotl",
  "zebra",
  "tiger",
  "dragon",
  "color blast",
  "kaboom",
  "downtown",
  "ssp",
  "parallel",
  // Chrome family (Topps Chrome, Bowman Chrome, Finest). "xfractor" and "raywave" are how
  // joinParallelSpellings writes "X-Fractor" and "Ray Wave".
  "xfractor",
  "superfractor",
  "logofractor",
  "prism",
  "sepia",
  "aqua",
  "yellow",
  "teal",
  "bronze",
  "magenta",
  "fuchsia",
  "atomic",
  "speckle",
  "raywave",
  "lava",
  "mini diamond",
  "geometric",
  "negative",
  "sapphire",
  // Panini look-alikes that print no color word.
  "fast break",
  "reactive",
  "stained glass",
  "shock",
  "elephant",
  "tri-color",
  "genesis",
] as const;

/**
 * One spelling for parallels sellers write three ways: "X-Fractor", "X Fractor" and "XFractor"
 * are "xfractor" (so "#306 X-Fractor" is not read as a "306 x" lot), "Ray Wave" is "raywave"
 * (so it is not the Wave parallel), "Tri Color" is "tri-color", and "Sand Glitter" and
 * "Sand-Glitter" are "sandglitter".
 */
export function joinParallelSpellings(text: string): string {
  return text
    .replace(/\bx[\s-]*fractor(s?)\b/gi, "xfractor$1")
    .replace(/\bray[\s-]*wave\b/gi, "raywave")
    .replace(/\btri[\s-]*colou?r\b/gi, "tri-color")
    .replace(/\bsand[\s-]+glitter\b/gi, "sandglitter");
}

/** Team names that carry a color word. "Green Bay" and "Red Sox" are not the Green or Red parallel. */
const TEAM_COLOR_NAMES = [
  "green bay",
  "red sox",
  "white sox",
  "blue jays",
  "red wings",
  "blue jackets",
  "blue devils",
  "red raiders",
  "yellow jackets",
  "tulsa shock",
] as const;

function stripTeamNames(text: string): string {
  let out = text;
  for (const name of TEAM_COLOR_NAMES) {
    out = out.replace(new RegExp(`\\b${phrasePattern(name)}\\b`, "gi"), " ");
  }
  return out;
}

/** "O-Pee-Chee", "O Pee Chee", "O.Pee.Chee" and "OPC" are one set name. */
const OPC_SPELLINGS = /\b(?:o[\s.-]*pee[\s.-]*chee|opc)\b/gi;

export function joinVersionSpellings(text: string): string {
  return text.replace(OPC_SPELLINGS, "o-pee-chee");
}

/**
 * Words that make "update" the Update set: a set name, a year or "Series" beside it, or an Update
 * card number ("US44"). "will update with photos" is the seller talking, not the set.
 */
const UPDATE_NEIGHBOR = /^(?:topps|chrome|fleer|bowman|donruss|score|leaf|deck|series|edition|set|traded|rookies?|highlights|\d{4}(?:-\d{2,4})?|us\d+[a-z]?)$/;

/** True when an "update" in the title names the Update set. */
export function titleNamesUpdateSet(title: string): boolean {
  const words = title.toLowerCase().split(/[^a-z0-9-]+/).map((word) => word.replace(/^-+|-+$/g, "")).filter(Boolean);
  return words.some((word, index) => word === "update" && (UPDATE_NEIGHBOR.test(words[index - 1] ?? "") || UPDATE_NEIGHBOR.test(words[index + 1] ?? "")));
}

/** The title with every "update" that is not the Update set taken out. */
function withoutStrayUpdate(title: string): string {
  return titleNamesUpdateSet(title) ? title : title.replace(/\bupdate\b/gi, " ");
}

/**
 * Old cards printed again as their own version: same photo, often the same number, a very
 * different price. A Tiffany can sell for many times the regular card. Each one is its own card.
 */
const VERSION_MARKERS: { name: string; inTitle: (text: string) => boolean }[] = [
  { name: "tiffany", inTitle: (text) => /\btiffany\b/i.test(text) },
  // "Glossy Send-In" and the Glossy tin sets.
  { name: "glossy", inTitle: (text) => /\bglossy\b/i.test(text) },
  { name: "o-pee-chee", inTitle: (text) => /\bo-pee-chee\b/i.test(joinVersionSpellings(text)) },
  // "Traded" and "Rookies & Traded".
  { name: "traded", inTitle: (text) => /\btraded\b/i.test(text) },
  { name: "update", inTitle: titleNamesUpdateSet },
];

/**
 * The title and the card disagree on a version: the title says Tiffany, Glossy, O-Pee-Chee,
 * Traded or Update and the card isn't that, or the card is one and the title doesn't say so.
 * The card's version comes from its set and parallel. The player's and team names come out of
 * the title first, so "Tiffany Hayes" is not the Tiffany.
 */
export function titleNamesOtherVersion(
  title: string,
  card: Pick<MatchCard, "setBrand" | "parallel" | "playerName">,
): boolean {
  const text = stripSetAndPlayer(title.toLowerCase(), { playerName: card.playerName });
  const own = joinVersionSpellings(`${card.setBrand ?? ""} ${card.parallel ?? ""}`.toLowerCase());
  return VERSION_MARKERS.some(({ name, inTitle }) => {
    const cardIs = new RegExp(`\\b${escapeRegExp(name)}\\b`, "i").test(own);
    return inTitle(text) !== cardIs;
  });
}

/** "Gold Refractor" sells as "Gold" and "Gold" as "Gold Refractor". Never the bare Refractor. */
const OPTIONAL_PARALLEL_WORD = "refractor";
/** A paper parallel's last word ("Sky Blue Border") that sold titles often leave out. */
const BORDER_WORD = "border";

/**
 * The finish a product prints every card in, which sellers add to a named parallel's name: an
 * Optic Stars sells as "Stars Prizm" or "Stars Holo". On a named card these words are the finish,
 * not the Prizm set or the Holo parallel. Chrome's "Refractor" is OPTIONAL_PARALLEL_WORD.
 */
const PRODUCT_FINISH_WORDS: {
  sets: readonly string[];
  words: readonly string[];
  /** A word that sits right beside the parallel's one-word name and means the same card: Optic's Holo sells as "Silver Holo". */
  sameCard?: { parallel: string; word: string };
}[] = [
  { sets: ["donruss optic", "optic"], words: ["prizm", "prizms", "holo"], sameCard: { parallel: "holo", word: "silver" } },
];

/**
 * The title with the product's finish words taken out (fix 5), for a named parallel only. A word of
 * the card's own parallel stays (a Holo keeps its "Holo"), and a base card is left as it is, so a
 * bare "Prizm" or "Holo" still names a parallel there. Colors and other parallel names stay too,
 * so "Stars Pink Prizm" is still the Pink. Finish words only with the card's product list loaded:
 * "Stars" or "Ice" is not on the general parallel word list, so without the list another parallel's
 * name could pass. Open beats wrong.
 */
function withoutProductFinish(title: string, card: Pick<MatchCard, "setBrand" | "otherParallels">, parallel?: string): string {
  if (parallelIsBase(parallel)) return title;
  const set = normalizeSetToken(card.setBrand ?? "");
  const groups = PRODUCT_FINISH_WORDS.filter((group) => group.sets.includes(set));
  const ownWords = parallelNameWords(parallel ?? "");
  let text = title;
  // "Silver Holo" and "Holo Silver" are the Holo itself, with or without the list. Only right beside
  // "Holo", and only on the Holo: "Silver" alone, or on any other parallel, is still the Silver.
  for (const { sameCard } of groups) {
    if (!sameCard || ownWords.join(" ") !== sameCard.parallel) continue;
    const [name, word] = [escapeRegExp(sameCard.parallel), escapeRegExp(sameCard.word)];
    text = text.replace(new RegExp(`\\b${word}[\\s-]+(?=${name}\\b)|(?<=\\b${name})[\\s-]+${word}\\b`, "gi"), " ");
  }
  if (!card.otherParallels?.length) return text;
  const own = new Set(ownWords);
  const words = groups.flatMap((group) => group.words).filter((word) => !own.has(word));
  if (words.length === 0) return text;
  return text.replace(new RegExp(`\\b(?:${words.join("|")})\\b`, "gi"), " ");
}

/** Counted only as their own word after the card number, and only if the set name did not already use them. */
const PARALLEL_AFTER_NUMBER = ["sp", "variation"] as const;

export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function normalizeCardNumber(value: string | undefined | null): string {
  return (value ?? "").replace(/^#/, "").trim().toUpperCase();
}

export function yearLabelOf(card: MatchCard): string {
  const label = (card.yearLabel ?? "").trim();
  if (label) return label;
  if (card.year > 0) return String(card.year);
  return "";
}

export function startYearOf(card: MatchCard): string {
  const label = yearLabelOf(card);
  const match = label.match(/^(\d{4})/);
  return match ? match[1] : String(card.year);
}

function parallelIsBase(parallel?: string): boolean {
  const p = (parallel ?? "").trim().toLowerCase();
  return !p || p === "base";
}

export function isRawCard(card: MatchCard): boolean {
  if (card.conditionType === "raw") return true;
  if (card.conditionType === "graded") return false;
  const parsed = parseGrade(card.grade ?? "");
  if (parsed.company === RAW_GRADE) return true;
  if (!parsed.company && !card.grade?.trim()) return true;
  return false;
}

/**
 * Human-readable comps search / preview line.
 * e.g. "2023-24 Panini Prizm #136 Victor Wembanyama RC, Base, PSA 10"
 */
export function buildCompsQuery(card: MatchCard): string {
  const year = yearLabelOf(card);
  const set = card.setBrand.trim();
  const player = card.playerName.trim();
  const num = normalizeCardNumber(card.cardNumber);
  const numberPart =
    !card.noNumber && num ? `#${num}` : "";
  const parallel = (card.parallel ?? "").trim() || "Base";
  const serial =
    card.serialRun != null && card.serialRun > 0 ? `/${card.serialRun}` : "";
  const gradePart = (() => {
    if (isRawCard(card)) return "Raw";
    const g = (card.grade ?? "").trim();
    if (g && !/^raw/i.test(g)) return g;
    return "";
  })();
  const qualifier = (card.gradeQualifier ?? "").trim().toUpperCase();
  const playerPart = [player, card.isRookie ? "RC" : ""].filter(Boolean).join(" ");

  const head = [year, set, numberPart, playerPart].filter(Boolean).join(" ");
  const tail = [
    parallelIsBase(parallel) ? "Base" : parallel,
    serial,
    card.isAuto ? "Auto" : "",
    card.isRelic ? "Patch" : "",
    gradePart,
    qualifier,
  ]
    .filter(Boolean)
    .join(", ");

  return [head, tail].filter(Boolean).join(", ").replace(/\s+/g, " ").trim();
}

/** Plain color words sellers spell one way. A parallel that has one is searched by it alone. */
export const SEARCH_COLOR_WORDS = new Set(["gold", "silver", "black", "red", "blue", "green", "orange", "purple", "pink", "yellow", "white", "bronze"]);

/** "Panini Prizm" sells as "Prizm". Other makers' names are part of the set ("Topps Chrome"). */
function searchSetName(setBrand: string): string {
  const words = setBrand.trim().split(/\s+/).filter((word) => word && word !== "&");
  const kept = words.filter((word) => !(SET_MANUFACTURER_WORDS as readonly string[]).includes(word.toLowerCase()));
  return (kept.length > 0 ? kept : words).join(" ");
}

export type SoldSearchPlan = {
  /** The one search every refresh makes. */
  primary: string;
  /**
   * One wider search, or null when it cannot help: without the card number for a parallel a title
   * can name with no number (numberOptional), else without the parallel's name when that name has
   * no color word and sellers may split or respell it.
   */
  looser: string | null;
  /** The looser search runs when the first found fewer exact sales than this. */
  looserBelow?: number;
  /** The looser search is one with no card number that only the checklist allows. It has a daily cap of its own. */
  capped?: true;
  /** What runs in its place when that cap is used up: the looser search the card had before. */
  uncapped?: { looser: string; looserBelow: number };
};

/**
 * The Trawl searches for a card. eBay only returns titles that carry every search word, so the
 * search uses the few words every seller writes: the first year, the set, the last name, the card
 * number with no "#", and the parallel's plain color word. "Jr.", the first name, "/50" and
 * "Sandglitter" (also sold as "Sand Glitter") are left out. The search finds more than the card;
 * titleMatchesCard still decides what counts as it.
 */
export function buildSoldSearchPlan(saved: MatchCard): SoldSearchPlan {
  const card = asSellersWrite(saved);
  const year = startYearOf(card);
  // "Panini Optic" is matched as Donruss Optic, but plenty of sellers write only "Optic".
  const set = searchSetName(/^(?:panini )?optic$/i.test(saved.setBrand.trim()) ? "Optic" : card.setBrand);
  const num = normalizeCardNumber(card.cardNumber);
  const numbered = !card.noNumber && Boolean(num);
  // With no card number the whole name has to carry the search.
  const player = numbered ? lastNameOf(card.playerName) : nameWithoutSuffix(card.playerName);
  const parallel = (card.parallel ?? "").trim();
  const named = parallel && !parallelIsBase(parallel) ? parallel : "";
  // A saved name with a color word ("Silver Holo", read as Holo) never made a second search, and still doesn't.
  const savedColor = parallelNameWords(saved.parallel ?? "").some((word) => SEARCH_COLOR_WORDS.has(word));
  const colors = numbered ? parallelNameWords(named).filter((word) => SEARCH_COLOR_WORDS.has(word)) : [];
  const parallelPart = colors.length > 0
    ? named.split(/\s+/).filter((word) => SEARCH_COLOR_WORDS.has(word.toLowerCase())).join(" ")
    : named;
  const gradePart = isRawCard(card)
    ? ""
    : (card.grade ?? "").trim().replace(/^raw.*/i, "");
  const join = (...parts: string[]) => parts.filter(Boolean).join(" ").replace(/\s+/g, " ").trim();

  const primary = join(year, set, player, numbered ? num : "", parallelPart, gradePart);
  let looser: { looser: string; looserBelow: number } | null = null;
  // A name with no color word ("Sandglitter") is searched as written. One looser search drops it.
  if (numbered && named && colors.length === 0 && !savedColor) looser = { looser: join(year, set, player, num, gradePart), looserBelow: 1 };
  // Some sellers print only the serial ("#50/50"), never the card number: search without it.
  else if (numbered && named && card.numberOptional) looser = { looser: join(year, set, player, parallelPart, gradePart), looserBelow: 3 };
  // Sellers often leave the number off a card with a name of its own ("Edgecombe YouthQuake Orange /25").
  const open = numbered ? numberlessWords(card) : null;
  if (open != null) return { primary, looser: join(year, set, player, open, parallelPart, gradePart), looserBelow: 3, capped: true, ...(looser ? { uncapped: looser } : {}) };
  if (looser) return { primary, ...looser };
  return { primary, looser: null };
}

/**
 * What takes the card number's place in a search, or null when nothing can. An insert's name, or
 * nothing at all for a player with one card in the product. That one needs a named parallel and a
 * print run too: without them the search is every card of the player's, and most of it would be waste.
 */
function numberlessWords(card: MatchCard): string | null {
  if (!card.facts?.numberless || !card.setBrand.trim() || card.playerName.trim().split(/\s+/).length < 2) return null;
  const numberedParallel = !parallelIsBase(card.parallel) && typeof card.serialRun === "number" && card.serialRun > 0;
  if (card.facts.insert) {
    // The parallel can be the insert itself ("Color Blast"): it is in the search already.
    return saysPhrase(card.parallel ?? "", card.facts.insert) ? "" : card.facts.insert;
  }
  return numberedParallel ? "" : null;
}

/** Words that never say which card it is. */
const TITLE_NOISE = new Set("rc rookie rookies card cards nba nfl mlb nhl wnba ncaa basketball football baseball hockey soccer sp ssp case hit insert refractor refractors prizm prizms foil parallel numbered serial raw ungraded nm near mint pack fresh rare hot invest look wow panini the d".split(" "));
const SIGNED_NOISE = ["auto", "autos", "autograph", "autographs", "autographed", "signed", "signature", "signatures"];
const RELIC_NOISE = ["relic", "relics", "patch", "patches", "jersey", "memorabilia"];

/**
 * Nothing in the title is left over once the card's own details and seller filler are taken out. A
 * word we can't place ("Signatures", "Ink", "Dual", "& Cooper Flagg", "Sonic", "YQ9") could be what
 * makes it another card, and there is no card number to say it isn't. Open beats wrong.
 */
function everyWordIsThisCard(title: string, card: MatchCard): boolean {
  const start = Number(startYearOf(card));
  const own = new Set(
    [
      card.facts?.insert, card.facts?.team, card.setBrand, card.playerName, card.parallel,
      String(start), String(start + 1), String(start).slice(2), String(start + 1).slice(2),
      ...(isRawCard(card) ? [] : [card.grade, "gem mint mt", "graded"]),
      ...(card.isAuto ? SIGNED_NOISE : []),
      ...(card.isRelic ? RELIC_NOISE : []),
    ].flatMap((text) => plainWords(text ?? "").split(" ")),
  );
  const rest = title.replace(SERIAL_WORDS_RE, " ").replace(/#?\s*(?:\d+\s*)?\/\s*\d+\b/g, " ");
  // "+" and "&" join a second player or card.
  if (/[&+]/.test(rest) && !/&/.test(`${card.setBrand} ${card.parallel ?? ""}`)) return false;
  return plainWords(rest).split(" ").every((word) => !word || own.has(word) || TITLE_NOISE.has(word));
}

/** A color that is also his name ("Jalen Green", a Green) has to be said apart from every copy of the name. */
function titleSaysColorBesideName(title: string, card: MatchCard): boolean {
  if (parallelIsBase(card.parallel)) return true;
  // "A.J.", "A. J." and "AJ" are one word.
  const joined = (text: string) => plainWords(text).replace(/\b([a-z]) (?=[a-z]\b)/g, "$1");
  const name = joined(nameWithoutSuffix(card.playerName)).split(" ");
  const shared = plainWords(card.parallel ?? "").split(" ").filter((word) => word && name.includes(word));
  if (shared.length === 0) return true;
  const last = name[name.length - 1];
  const text = ` ${joined(title)} `;
  const first = escapeRegExp(name.slice(0, -1).join(" "));
  const rest = text
    .replace(new RegExp(` (?:${first}|${escapeRegExp((name[0] ?? "").slice(0, 1))}|go|mr) ${escapeRegExp(last)}(?= )`, "g"), " ")
    .replace(new RegExp(` ${escapeRegExp(last)} ${first}(?= )`, "g"), " ");
  // Only the last name in the title ("Optic Green #17"): one of them is the name.
  const left = rest === text ? 1 : 0;
  return shared.every((word) => rest.split(" ").filter((said) => said === word).length > left);
}

/**
 * The parallel's words, said about the card. A word the set or the insert has too has to be there
 * once more for each.
 */
function titleSaysOwnColor(title: string, card: MatchCard): boolean {
  if (parallelIsBase(card.parallel)) return true;
  const words = plainWords(stripTeamNames(title)).split(" ");
  const parallel = card.parallel ?? "";
  const insert = card.facts?.insert ?? "";
  const others = [card.setBrand, saysPhrase(parallel, insert) ? "" : insert].map((text) => plainWords(text).split(" "));
  return plainWords(parallel).split(" ").every((word) => {
    const taken = others.filter((list) => list.includes(word)).length;
    return taken === 0 || words.filter((said) => said === word).length > taken;
  });
}

/** With no card number, the title has to name the card some other way, and nothing else of the player's. */
function titleNamesCardWithoutNumber(title: string, card: MatchCard, printsOwnRun: boolean): boolean {
  const facts = card.facts;
  if (!facts || numberlessWords(card) == null) return false;
  if (facts.insert && !saysPhrase(title, facts.insert)) return false;
  if (facts.others.some((name) => saysPhrase(title, name))) return false;
  if (!everyWordIsThisCard(title, card) || !titleSaysOwnColor(title, card)) return false;
  // A numbered card's title has to print its run, and an unnumbered one's none.
  return typeof card.serialRun === "number" && card.serialRun > 0 ? printsOwnRun : titleSerialRuns(title).length === 0;
}

/** Trawl search string (space-joined, no commas, no "#"). */
export function buildSoldSearchQuery(card: MatchCard): string {
  return buildSoldSearchPlan(card).primary;
}

export function titleHashCardNumbers(title: string): string[] {
  const out: string[] = [];
  TITLE_HASH_NUMBER_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = TITLE_HASH_NUMBER_RE.exec(title)) !== null) {
    out.push(match[1].toUpperCase());
  }
  return out;
}

/** "#" numbers that are not a serial ("#50/50"): the ones that can name a card. "#136 /10" is card 136. */
function titleCardHashNumbers(title: string, relic = false): string[] {
  return titleHashCardNumbers(withoutPicksAndJerseys(title.replace(/#\s*\d+\/\d+/g, " "), relic));
}

/** "First Round Pick", "1st Overall Pick", "Top Prospect": the pick is already said, so a number after it is the card's. */
const NAMED_PICK_RE = /\b(?:first|second|third|top|lottery|\d+(?:st|nd|rd|th))[\s-]+(?:(?:round|rd|rnd|overall|draft|nfl|nba|wnba|mlb|nhl)[\s-]+){0,3}(?:pick|selection|overall|prospect)\b/gi;
const OTHER_NUMBER = "(?:#|\\b(?:no|number)\\.?)?\\s*(?<![\\w/.-])";
const LEAGUE_WORDS = "(?:(?:nfl|nba|wnba|mlb|nhl|ncaa|draft|overall|ranked|rated|fantasy|top|(?:19|20)\\d\\d)\\s+){0,2}";
/** "#1 Overall Pick", "No 1 pick", "#1 in the Draft". "#1 Draft Picks" is the set. Two digits at most: nobody is pick or jersey 301. */
const PICK_AFTER_RE = new RegExp(`${OTHER_NUMBER}\\d{1,2}\\s+${LEAGUE_WORDS}(?:pick|overall|selection|ranked|rank|recruit)\\b|${OTHER_NUMBER}\\d{1,2}\\s+(?:in\\s+the\\s+draft\\b|draft\\b(?!\\s+picks)|(?:career\\s+)?(?:tds?|touchdowns?|hrs?|home\\s+runs?|wins|rings|points|pts)\\b)`, "gi");
const JERSEY_AFTER_RE = new RegExp(`${OTHER_NUMBER}\\d{1,2}\\s+jersey\\b`, "gi");
const PROSPECT_AFTER_RE = new RegExp(`${OTHER_NUMBER}(?:10|[1-9])\\s+${LEAGUE_WORDS}prospect\\b`, "gi");
/** "#1 QB", "The #1 Kicker": a rank. "#4 Guard" is more often the card and what he plays. */
const POSITION_AFTER_RE = new RegExp(`${OTHER_NUMBER}1\\s+(?:rookie\\s+)?${LEAGUE_WORDS}(?:qb|rb|wr|te|quarterback|running\\s+back|receiver|kicker|pitcher|hitter|shortstop|catcher|goalie|guard|center|forward|player)\\b`, "gi");
/** "Pick 10", "Drafted #1", "Jersey No. 10", "Top 10". */
const PICK_BEFORE_RE = /\b(?:pick|drafted|went|selected|ranked|top|wearing|wears|wore|match(?:es|ed)?)\s*(?:at\s+)?(?:(?:number|no)\b\.?\s*)?#?\s*\d{1,2}(?![\w-])/gi;
const JERSEY_BEFORE_RE = /\bjersey\s*(?:(?:number|no)\b\.?\s*)?#?\s*\d{1,2}(?![\w-])/gi;

/** Where he was drafted, how he ranks and what he wears are never the card's number. A patch card's "Jersey #10" is. */
function withoutPicksAndJerseys(title: string, relic: boolean): string {
  const rest = title.replace(NAMED_PICK_RE, " ").replace(PICK_AFTER_RE, " ").replace(PROSPECT_AFTER_RE, " ").replace(POSITION_AFTER_RE, " ").replace(PICK_BEFORE_RE, " ");
  return relic ? rest : rest.replace(JERSEY_AFTER_RE, " ").replace(JERSEY_BEFORE_RE, " ");
}

const SAID_NUMBER = "(?:#\\s*|\\b(?:no|number|num)\\b\\.?\\s*|(?<![\\w/.-]))\\d{1,2}(?![\\w.])\\)?";
const WEARS = "(?:jerseys?|jersey['’]s|uniforms?|uni)\\b";
const POSITIONS = "(?:qb|rb|wr|te|cb|lb|de|dt|k|pg|sg|sf|pf|ss|quarterback|running\\s+back|receiver|kicker|pitcher|hitter|shortstop|catcher|goalie|guard|center|forward|player|prospect|recruit|pick|rookie|freshman|scorer|defender|rusher|passer|tackler|linebacker|cornerback|safety)";
const PLACES =
  "(?:(?:nation|league|country|world|state|conference|class|draft|nfl|nba|wnba|mlb|nhl|ncaa|america|usa?|(?:high\\s+school|college)(?!\\s+(?:foot|basket|base)ball)|(?:high\\s+school|college)\\s+(?:foot|basket|base)ball|football|basketball|baseball|hockey|sports?|game|sec|acc|afc|nfc|(?:ap|espn)\\s+(?:poll|rankings?)|big\\s+(?:ten|10|12)|(?:american|national)\\s+league|position|scoring|fantasy|rankings?)\\b|u\\.s\\.)";
/** What a longer name goes on with: "in World Series", "in NBA Finals", "in Draft Suit", "in game used". */
const PLACE_GOES_ON = "(?!\\s*(?:series|finals|box|pack|case|debut|leaders?|uniform|jersey|shield|suit|picks|farm|cards?|set|used|worn|hat|cap|helmet|pose|action|colors|gear|night|combine|honors|all[\\s-]?star|baseball|basketball|cup|champions?|legends|illustrated|college|rookie\\s+set|a{1,3}\\b))";
/** "#1 in the nation", "No.1 in NFL", "#1 QB in his class", "#1 nationally", "#1 at QB". */
const RANK_RE = new RegExp(
  `${SAID_NUMBER}[\\s,-]*(?:overall\\s+)?(?:(?:hs|high\\s+school|college|point|shooting|edge|${POSITIONS})\\s+){0,3}(?:(?:in|(?<!player\\s+)of|at(?=\\s+(?:his|the)\\s+position))[\\s-]+(?:(?:the|his|this|our|all|of|entire|whole|year['’]s)[\\s-]+)*(?:(?:['’]?\\d\\d|(?:19|20)\\d\\d)\\s+)?(?:(?:recruiting|rookie)\\s+)?${PLACES}${PLACE_GOES_ON}|nationally\\b|nationwide\\b|worldwide\\b|at\\s+${POSITIONS}\\b)`,
  "gi",
);
/** "Uniform #10", "Jersey (10)", "Jersey number is 10". */
const WORN_BEFORE_RE = new RegExp(`\\b${WEARS}[\\s:,=/()\\[\\]–—-]*(?:worn\\s+|is\\s+)?(?:(?:number|num|nbr|no|nº|n°|#)[\\s.:(–—-]*)?(?:is\\s+)?#?\\s*\\d{1,2}(?![\\w-])`, "gi");
/** "#10 Uniform", "#10 on his jersey". In "#23 Uniform #88" the 88 is the one he wears. */
const WORN_AFTER_RE = new RegExp(`${SAID_NUMBER}[\\s(,/–—-]*(?:on\\s+|is\\s+)?(?:his\\s+)?${WEARS}(?![\\s:(–—-]*(?:(?:number|num|no)\\b\\.?\\s*)?#?\\s*\\d{1,2}(?!\\d))`, "gi");

/** The title without a rank or a uniform number. Only ever used to turn a title away: see titleHasCardNumber. */
function withoutRanksAndUniforms(title: string, relic: boolean): string {
  const rest = title.replace(RANK_RE, " ");
  return relic ? rest : rest.replace(WORN_AFTER_RE, " ").replace(WORN_BEFORE_RE, " ");
}

/**
 * A number in the title that could be a card number, with no "#": a bare 3-digit number ("278") or
 * a checklist code ("RC-19", "81BR-19"). Print runs ("12/50", "/500") are taken out first, and a
 * year is 4 digits. Only asked of a title that carries no card number of the card's own.
 */
function titleHasLooseCardNumber(title: string): boolean {
  const rest = title
    // "12/50" is a serial. "140 /50" is not: no copy is numbered past its run.
    .replace(/#?\s*(\d+)\s*\/\s*(\d+)/g, (_all, left: string, right: string) => (Number(left) <= Number(right) ? " " : ` ${left} `))
    .replace(/\/\s*\d+/g, " ")
    .replace(SERIAL_WORDS_RE, " ");
  if (/(?<![\w.-])\d{3}(?![\w.-])/.test(rest)) return true;
  return /(?<![\w-])(?=[a-z0-9]*[a-z])[a-z0-9]+-\d+[a-z]?(?![\w-])/i.test(rest);
}

/**
 * With the card, a number that is only his rank or uniform ("#1 in the nation", "Uniform #10") isn't
 * the card's. The title has to match both with and without those words, so taking them out can
 * never let another number in.
 */
export function titleHasCardNumber(title: string, cardNumber?: string, card?: MatchCard): boolean {
  if (!titlePrintsNumber(title, cardNumber, card)) return false;
  if (!card) return true;
  const rest = withoutRanksAndUniforms(title, card.isRelic === true);
  return rest === title || titlePrintsNumber(rest, cardNumber, card);
}

function titlePrintsNumber(
  title: string,
  cardNumber?: string,
  card?: MatchCard,
): boolean {
  const num = normalizeCardNumber(cardNumber);
  if (!num) return false;

  const hashTokens = titleCardHashNumbers(title, card?.isRelic === true);
  if (hashTokens.length > 0) {
    return hashTokens.some((token) => withoutLetterDash(token) === withoutLetterDash(num));
  }

  // In a slab's title a bare 1 to 10 is nearly always a grade, an auto grade or a subgrade.
  if (card && /^(?:10|[1-9])$/.test(num) && GRADED_CUE_RE.test(title)) return bareNumberIsPlaced(title, num, card);

  // A bare number is never the tail of a longer code: "NL-22" does not name #22.
  return new RegExp(`(?<![\\w#-])${cardNumberPattern(num)}\\b`, "i").test(withoutRunsAndGrades(title, card?.isRelic === true));
}

/** "Carlson 10 PSA 9": straight behind his name, the set or the parallel, and not said to be a grade. */
function bareNumberIsPlaced(title: string, num: string, card: MatchCard): boolean {
  const last = (text: string) => plainWords(text).split(" ").pop() ?? "";
  const before = [last(nameWithoutSuffix(card.playerName)), last(card.setBrand), last(card.parallel ?? ""), "card"].filter((word) => word.length > 1).map(escapeRegExp);
  const grade = `auto|sig|signature|signed|subs?\\b|gem|mint|pristine|perfect|graded?|pick|overall|jersey|of\\b|/|(?:${GRADER_NAMES})\\b(?![a-z\\s.+/-]{0,24}\\d)`;
  return new RegExp(`(?:\\b(?:${before.join("|")})\\.?(?:\\s+(?:jr|sr|ii|iii|iv)\\b\\.?)?\\s+|(?<!\\b(?:autos?|autographs?|grade)\\s)\\bno\\.?\\s*)${num}(?![\\w-]|\\.\\d)(?![\\s,|-]*(?:${grade}))`, "i").test(title);
}

const GRADE_SOURCE = "(?:10|[1-9])(?:\\.5)?(?![\\w.])";
/** "PSA MINT 9", with the auto grade or the subgrades behind it: "PSA 9 Auto 10", "PSA 9 10 Auto", "BGS 9.5 (10, 9.5, 9.5, 9)". */
const GRADE_IN_TITLE = new RegExp(
  `\\b(?:${GRADER_NAMES})\\b[a-z\\s.+/-]{0,24}?${GRADE_SOURCE}(?:[\\s(\\[,/-]*${GRADE_SOURCE}\\s*auto(?:graph)?\\b|[\\s(\\[,/-]*auto(?:graph)?\\s*(?:grade\\s*)?${GRADE_SOURCE}|(?:[\\s(\\[,/-]+${GRADE_SOURCE}){2,})?`,
  "gi",
);
/** The qualifier straight behind the grade, whatever comes next: "PSA 8 OF 1953 Bowman". */
const OF_AFTER_GRADE_RE = new RegExp(`\\b(?:${GRADER_NAMES}|graded)\\b[a-z\\s.+/:#-]{0,24}?(?:10|[1-9])(?:\\.[05])?[^a-z0-9]*of\\b`, "i");

/**
 * The title with its print run and grade taken out: "/10", "3/10", "1 of 10", "PSA MINT 9" and "Pop 5"
 * are not card #10, #1, #9 or #5. In "140 /50" the 140 can still be the card's.
 */
function withoutRunsAndGrades(title: string, relic = false): string {
  return withoutPicksAndJerseys(title.replace(SERIAL_WORDS_RE, " "), relic)
    .replace(/\b\d+\s*of\s*\d+\b/gi, " ")
    .replace(/(?<![\w-])\d+\/\s?\d+\b|(?<![\w-])\d+\s\/\s\d+\b|\/\s?\d+\b/g, " ")
    .replace(GRADE_IN_TITLE, " ")
    .replace(/\bgem\s*(?:mt|mint)\s*10\b/gi, " ")
    .replace(/\b(?:pop|series|week|game|round|class|lot|qty)\.?\s*(?:of\s*)?\d{1,3}\b/gi, " ");
}

/**
 * "BCV-76" and "BCV76" are one number. Only a dash after a letter ("1-23" is never "123"), and only on
 * a code long enough to be nothing else: "R-C" is never "RC", nor "T-1" a "T1".
 */
function withoutLetterDash(num: string): string {
  if (!/^[A-Z]{2,}-\d/.test(num) && !/^[A-Z]{2,}\d/.test(num) && num.replace(/-/g, "").length < 5) return num;
  return num.replace(/(?<=[A-Z])-(?=[A-Z0-9])/g, "");
}

/** The number as a pattern, with or without the dash after its letters. */
function cardNumberPattern(num: string): string {
  return withoutLetterDash(num)
    .split(/(?<=[A-Z])(?=[A-Z0-9])/)
    .map(escapeRegExp)
    .join(num === withoutLetterDash(num) && num.includes("-") ? "" : "-?");
}

/**
 * "J.J.", "J. J.", and "JJ" are the same name. Dots and spaces may sit between
 * letters, and the match has to start and end on a word so "Joe Ng" is not "Joe Ngo".
 */
function lettersAlignWithWords(title: string, name: string): boolean {
  const letters = name.toLowerCase().match(/[a-z0-9]/g);
  if (!letters || letters.length < 4) return false;
  const body = letters.map((letter) => escapeRegExp(letter)).join("[. ]*");
  return new RegExp(`(?<![a-z0-9])${body}(?![a-z0-9])`, "i").test(title);
}

const NAME_SUFFIX = /^(?:jr|sr|ii|iii|iv|v)\.?$/i;

/** "Labaron Philon Jr." → "Philon". Sellers often leave Jr. or III off, so it is never the last name. */
export function lastNameOf(playerName: string): string {
  const parts = playerName.trim().split(/\s+/).filter(Boolean);
  while (parts.length > 1 && NAME_SUFFIX.test(parts[parts.length - 1])) parts.pop();
  return parts[parts.length - 1] ?? "";
}

/** "Labaron Philon Jr." → "Labaron Philon". */
function nameWithoutSuffix(playerName: string): string {
  const parts = playerName.trim().split(/\s+/).filter(Boolean);
  while (parts.length > 1 && NAME_SUFFIX.test(parts[parts.length - 1])) parts.pop();
  return parts.join(" ");
}

export function titleHasPlayer(title: string, playerName: string): boolean {
  const name = playerName.trim();
  if (!name) return true;
  const exact = new RegExp(`(?<![a-z0-9])${escapeRegExp(name)}(?![a-z0-9])`, "i");
  if (exact.test(title)) return true;
  if (lettersAlignWithWords(title, name)) return true;
  const last = lastNameOf(name);
  if (!last || last.length < 2) return false;
  const re = new RegExp(`\\b${escapeRegExp(last)}\\b`, "i");
  return re.test(title);
}

/** The whole name, not just the last name. Used when there is no card number to lean on. */
export function titleHasFullPlayer(title: string, playerName: string): boolean {
  const name = playerName.trim();
  if (!name) return false;
  const pattern = name.split(/\s+/).map((part) => escapeRegExp(part)).join("\\s+");
  if (new RegExp(`(?<![a-z0-9])${pattern}(?![a-z0-9])`, "i").test(title)) return true;
  return lettersAlignWithWords(title, name);
}

export function titleHasYear(title: string, card: MatchCard): boolean {
  const start = startYearOf(card);
  const season = yearLabelOf(card);
  if (season.includes("-") && title.includes(season)) return true;
  const re = new RegExp(`\\b${escapeRegExp(start)}\\b`);
  return re.test(title);
}

/**
 * Manufacturer words dropped from a set name so "Select" and "Panini Select"
 * share one identity. card_identity_key() in SQL must list the same words.
 */
export const SET_MANUFACTURER_WORDS = ["panini"] as const;

function normalizeSetToken(value: string): string {
  let token = value.toLowerCase();
  for (const word of SET_MANUFACTURER_WORDS) {
    token = token.replace(new RegExp(`\\b${word}\\b`, "g"), "");
  }
  return token.replace(/\s+/g, " ").trim();
}

export function setMatchPhrase(setBrand?: string): string {
  const raw = (setBrand ?? "").trim();
  if (!raw) return "";
  const withoutPanini = normalizeSetToken(raw);
  return withoutPanini || raw.toLowerCase();
}

/** Whole words of a set name. Hyphens stay inside a token so "E-X" is not "E" + "X". */
export function setNameTokens(value: string): string[] {
  return normalizeSetToken(value)
    .replace(/&/g, " ")
    .split(/\s+/)
    .map((part) => part.replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, ""))
    .filter(Boolean);
}

/**
 * Tokens as whole words, in order. "Fleer" matches "Fleer" and not "Fleers".
 * Words may sit between the tokens; they still have to appear in this order.
 */
export function tokensInOrder(title: string, tokens: string[]): boolean {
  if (!tokens.length) return false;
  let from = 0;
  const lower = title.toLowerCase();
  for (const token of tokens) {
    const re = new RegExp(`\\b${escapeRegExp(token)}\\b`, "ig");
    re.lastIndex = from;
    const match = re.exec(lower);
    if (!match) return false;
    from = match.index + match[0].length;
  }
  return true;
}

/**
 * "Topps Now" is the product name. Words may sit between other sub-brand
 * tokens ("Topps" … "Chrome"), but a later "now" is not Topps Now.
 */
function titleHasSubBrand(title: string, sub: string): boolean {
  if (normalizeSetToken(sub) === "topps now") return /\btopps\s+now\b/i.test(title);
  return tokensInOrder(title, setNameTokens(sub));
}

export function titleHasSetName(title: string, setBrand?: string): boolean {
  const phrase = setMatchPhrase(joinVersionSpellings(setBrand ?? ""));
  if (!phrase) return true;
  const tokens = setNameTokens(phrase);
  if (!tokens.length) return true;
  return tokensInOrder(joinVersionSpellings(title), tokens);
}

/** A card saved as plain "Panini" (2009-10, 2012-13) is that set. Panini's other products of the time name themselves. */
const PANINI_PRODUCTS = [
  "intrigue", "epix", "kobe anthology", "prestige", "threads", "totally certified", "crown royale", "crusade", "gold standard", "playbook", "timeless treasures",
  "rookies & stars", "rookies and stars", "past & present", "past and present", "brilliance", "excalibur", "luminance", "illusions", "vanguard", "adrenalyn",
] as const;
/** The ones named with an everyday word: "All-Star status" and "limited time offer" are the seller talking. */
const PANINI_PLAIN_WORDS = [
  "family", "certified", "limited", "studio", "season update", "innovation", "titanium", "marquee", "elite", "momentum", "pinnacle", "signatures", "preferred", "status", "ascension", "sticker", "stickers",
] as const;

function namesOtherPaniniProduct(title: string, setBrand?: string): boolean {
  if ((setBrand ?? "").trim().toLowerCase() !== "panini") return false;
  if (PANINI_PRODUCTS.some((name) => new RegExp(`\\b${phrasePattern(name)}\\b`, "i").test(title))) return true;
  // Only right after "Panini" or the season.
  return PANINI_PLAIN_WORDS.some((name) => new RegExp(`(?:\\bpanini|\\b(?:19|20)\\d\\d(?:[-/]\\d\\d)?)\\s+${phrasePattern(name)}\\b`, "i").test(title));
}

/**
 * Products named with everyday words, so only the brand and the words together name them: "Bowman
 * University" is one, "2024 Bowman ... LSU University" isn't.
 */
const PLAIN_WORD_PRODUCTS: { set: RegExp; title: RegExp }[] = [
  { set: /^bowman$/, title: /\bbowman\s+(?:chrome\s+)?(?:university|u)\b/i },
  { set: /^topps(?: series [12])?$/, title: /\btopps\s+(?:baseball\s+)?(?:opening\s+day|big\s+league)\b/i },
  { set: /^(?:panini )?contenders$/, title: /\bcontenders\s+(?:(?:optic|football|basketball|baseball)\s+)*draft\s+picks?\b/i },
  { set: /^(?:panini )?select$/, title: /\bselect\s+(?:(?:football|basketball|baseball)\s+)*draft\s+picks?\b/i },
  { set: /^topps (?:stadium club|heritage|allen & ginter)$/, title: /\b(?:stadium\s+club|tsc|heritage|ginter)\s+chrome\b/i },
  { set: /^topps series 1$/, title: /\bseries\s+(?:2|two)\b/i },
  { set: /^topps series 2$/, title: /\bseries\s+(?:1|one)\b(?!\s*(?:&|and|\/|-)\s*(?:2|two)\b)/i },
];

function namesPlainWordProduct(title: string, setBrand?: string): boolean {
  const set = (setBrand ?? "").trim().toLowerCase();
  return PLAIN_WORD_PRODUCTS.some((product) => product.set.test(set) && product.title.test(title));
}

const TOPPS_FLAGSHIP = /^topps(?: (?:update|series [12]))?$/;

/**
 * Flagship Topps prints a Rainbow Foil and a Gold Foil beside its base card and its Gold: a title that
 * says so isn't the plain one. Only there: an SP or a 1995 Bowman foil is the regular card, and
 * sellers write "Royal Blue Foil" for the Royal Blue.
 */
function namesFlagshipFoil(title: string, card: Pick<MatchCard, "setBrand" | "parallel">): boolean {
  if (!TOPPS_FLAGSHIP.test((card.setBrand ?? "").trim().toLowerCase())) return false;
  if (!parallelIsBase(card.parallel) && !isPlainGold(card.parallel)) return false;
  return /\b(?:rainbow|foil(?:board)?)\b/i.test(title);
}

function isPlainGold(parallel?: string): boolean {
  return /^gold(?: border)?$/i.test((parallel ?? "").trim());
}

/** Brands whose own flagship set shares card numbers with their sub-brands. */
const PARENT_BRANDS = ["topps", "bowman", "donruss", "upper deck"] as const;
/** Short forms and finishes that name the sub-brand without its full name. */
const SUB_BRAND_HINTS: Record<string, readonly string[]> = {
  chrome: ["refractor", "refractors", "xfractor", "superfractor", "raywave", "sepia"],
  stadium: ["tsc"],
  ginter: ["a&g"],
  university: ["u"],
};
/** The sub-brands with numbers of their own. "Topps Basketball", "Upper Deck Young Guns" and "Donruss Rated Rookie" are the parent's set. */
const SUB_BRAND_WORDS = /\b(?:chrome|heritage|stadium|finest|optic|elite|draft|sterling|best|platinum|university|cosmic|ginter|gypsy|archives|gallery|inception|museum|tribute|now|update|resurgence|ignite|sapphire|authentic|spx|mvp|exquisite|ross)\b/;

/**
 * "2025 Topps ... #201" on a Topps Chrome: the title names the parent's own set, so it isn't missing
 * the set, it's another one with the same number. A number with letters ("BDC-10") names its own set.
 */
function titleNamesParentSet(title: string, card: Pick<MatchCard, "setBrand" | "cardNumber">): boolean {
  if (!/^\d+$/.test(normalizeCardNumber(card.cardNumber))) return false;
  const set = (card.setBrand ?? "").trim().toLowerCase();
  if (!SUB_BRAND_WORDS.test(set)) return false;
  const brand = PARENT_BRANDS.find((name) => set.startsWith(`${name} `));
  if (!brand || !new RegExp(`\\b${phrasePattern(brand)}\\b`, "i").test(title)) return false;
  // Any word of the sub-brand's own ("Chrome", "Ginter", "TSC") and the title does name this set.
  const own = set.slice(brand.length).split(/[^a-z0-9]+/).filter((word) => word.length > 1 && !SPORT_WORDS.has(word));
  const text = joinParallelSpellings(title.toLowerCase()).replace(/\ba\s*&\s*g\b/g, "a&g");
  return !own.flatMap((word) => [word, ...(SUB_BRAND_HINTS[word] ?? [])]).some((word) => new RegExp(`(?<![a-z0-9])${escapeRegExp(word)}(?![a-z0-9])`).test(text));
}

function sportIsWnba(sport?: string): boolean {
  return (sport ?? "").trim().toLowerCase() === "wnba";
}

function plainBaseKey(cardSet: string): string | null {
  return Object.prototype.hasOwnProperty.call(SET_SUB_BRANDS, cardSet)
    ? cardSet
    : null;
}

function knownSetNames(): string[] {
  const names = new Set<string>();
  for (const keyword of SET_KEYWORDS) names.add(keyword);
  for (const { members } of SET_FAMILIES) {
    for (const member of members) names.add(member);
  }
  for (const [base, subs] of Object.entries(SET_SUB_BRANDS)) {
    names.add(base);
    for (const sub of subs) {
      names.add(sub);
      names.add(`${base} ${sub}`);
    }
  }
  return [...names];
}

/**
 * Family logic: base "Topps" excludes Now/Chrome/Update/etc.
 * "Topps Now" requires Now. Same idea for Prizm/Select/Optic/Fleer families.
 * Plain base sets also drop sub-brands and any longer known set that starts
 * with that base name ("Fleer Ultra" is not "Fleer").
 */
export function titleNamesWrongSet(
  title: string,
  setBrand?: string,
  sport?: string,
  parallel?: string,
): boolean {
  if (namesOtherPaniniProduct(title, setBrand) || namesPlainWordProduct(title, setBrand)) return true;
  const cardSet = normalizeSetToken(setBrand ?? "");
  // "will update with photos" is the seller talking, not Topps Update.
  const lower = withoutStrayUpdate(title.toLowerCase());
  // "Prizm Draft Picks" on a Prizm Color Blast is the same insert, not another set.
  const related = insertRelatedSets(lower, setBrand, parallel);
  const isRelated = (name: string) => related.includes(normalizeSetToken(name));

  for (const keyword of SET_KEYWORDS) {
    if (cardSet.includes(keyword)) continue;
    if (isRelated(keyword)) continue;
    const re = new RegExp(
      `\\b${escapeRegExp(keyword).replace(/\s+/g, "\\s+")}\\b`,
      "i",
    );
    if (!re.test(lower)) continue;
    // "Upper Deck SP Authentic" is the SP Authentic set, not a different Upper Deck product.
    if (manufacturerBeforeSet(lower, keyword, cardSet)) continue;
    // "Optic Preview" on a Donruss card is a parallel, not Donruss Optic.
    if (
      isPlainDonruss(cardSet) &&
      (keyword === "optic" || keyword === "donruss optic") &&
      opticOnlyInPreview(lower, parallel)
    ) {
      continue;
    }
    // "Pink Prizm" is a parallel color, not the Prizm set.
    if (keyword === "prizm" && prizmOnlyAfterParallelColor(lower)) continue;
    return true;
  }

  for (const { family, members } of SET_FAMILIES) {
    const cardIsBaseFamily =
      cardSet === family ||
      cardSet === `panini ${family}` ||
      (family === "topps" && cardSet === "topps");
    if (!cardIsBaseFamily) continue;
    for (const member of members) {
      if (cardSet.includes(member)) continue;
      if (isRelated(member)) continue;
      if (sportIsWnba(sport) && /\bwnba\b/.test(member)) continue;
      const re = new RegExp(
        `\\b${escapeRegExp(member).replace(/\s+/g, "\\s+")}\\b`,
        "i",
      );
      if (re.test(lower)) return true;
    }
  }

  const base = plainBaseKey(cardSet);
  if (base) {
    for (const sub of SET_SUB_BRANDS[base]) {
      if (sub === "wnba" && sportIsWnba(sport)) continue;
      if (isRelated(`${base} ${sub}`)) continue;
      if (base === "donruss" && sub === "optic" && opticOnlyInPreview(lower, parallel)) continue;
      if (titleHasSubBrand(lower, sub)) return true;
    }
  }

  if (cardSet) {
    for (const name of knownSetNames()) {
      const normalized = normalizeSetToken(name);
      if (!normalized.startsWith(`${cardSet} `)) continue;
      if (isRelated(normalized)) continue;
      if (sportIsWnba(sport) && /\bwnba\b/.test(normalized)) continue;
      if (
        isPlainDonruss(cardSet) &&
        (normalized === "donruss optic" || normalized === "optic") &&
        opticOnlyInPreview(lower, parallel)
      ) {
        continue;
      }
      if (normalized === "prizm" && prizmOnlyAfterParallelColor(lower)) continue;
      if (titleHasSubBrand(lower, normalized)) return true;
    }
  }

  // Topps Now must require "now"
  if (/\btopps\s+now\b/i.test(cardSet) || cardSet === "topps now") {
    if (!/\bnow\b/i.test(lower)) return true;
  }

  return false;
}

function isPlainDonruss(cardSet: string): boolean {
  return cardSet === "donruss" || cardSet === "panini donruss";
}

/** True when every "optic" in the title is Optic Preview or one of its aliases. */
function opticOnlyInPreview(title: string, parallel?: string): boolean {
  let rest = title.replace(/\boptic\s+preview\b/gi, " ");
  const phrases: string[][] = [];
  const own = parallelNameWords(parallel ?? "");
  if (own.includes("optic")) phrases.push(own);
  for (const alias of parallelAliasNames(parallel ?? "")) {
    const words = parallelNameWords(alias);
    if (words.includes("optic")) phrases.push(words);
  }
  for (const words of phrases) {
    const pattern = words.map((word) => escapeRegExp(word)).join("[^a-z0-9]+");
    rest = rest.replace(new RegExp(`\\b${pattern}\\b`, "gi"), " ");
  }
  return !/\boptic\b/i.test(rest);
}

/** True when every "prizm" sits immediately after a parallel color word. */
function prizmOnlyAfterParallelColor(title: string): boolean {
  const lower = title.toLowerCase();
  const re = /\bprizm\b/gi;
  let match: RegExpExecArray | null;
  let found = false;
  while ((match = re.exec(lower)) !== null) {
    found = true;
    if (!parallelKeywordImmediatelyBefore(lower.slice(0, match.index))) return false;
  }
  return found;
}

function phrasePattern(phrase: string): string {
  return phrase
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => escapeRegExp(part))
    .join("\\s+");
}

/** "Upper Deck" printed immediately in front of this card's own set name. */
function manufacturerBeforeSet(
  title: string,
  keyword: string,
  cardSet: string,
): boolean {
  if (keyword !== "upper deck") return false;
  if (!cardSet || cardSet.includes(keyword)) return false;
  const pattern = phrasePattern(keyword);
  const setPattern = phrasePattern(cardSet);
  if (!pattern || !setPattern) return false;
  return new RegExp(`\\b${pattern}\\s+${setPattern}\\b`, "i").test(title);
}

function setNamePhrases(setBrand?: string): string[] {
  const raw = (setBrand ?? "").trim();
  if (!raw) return [];
  const phrases = [raw];
  const shortened = setMatchPhrase(raw);
  if (shortened && shortened !== raw.toLowerCase()) phrases.push(shortened);
  return phrases;
}

/**
 * Drop the card's own set name, and the player name only where the full name
 * matches. A lone "Tiger" beside "Tiger Woods" is still a parallel.
 */
function stripSetAndPlayer(
  title: string,
  identity?: { setBrand?: string; playerName?: string },
): string {
  let text = stripTeamNames(title);
  for (const phrase of setNamePhrases(identity?.setBrand)) {
    const pattern = phrasePattern(phrase);
    if (!pattern) continue;
    text = text.replace(new RegExp(`\\b${pattern}\\b`, "gi"), " ");
  }
  const player = (identity?.playerName ?? "").trim();
  const playerPattern = phrasePattern(player);
  if (playerPattern) {
    text = text.replace(new RegExp(`\\b${playerPattern}\\b`, "gi"), " ");
  }
  return text;
}

function parallelKeywordImmediatelyBefore(before: string): boolean {
  const trimmed = before.replace(/[\s,./|&-]+$/g, "");
  return PARALLEL_KEYWORDS.some((keyword) =>
    new RegExp(`(?:^|[^a-z0-9])${phrasePattern(keyword)}$`, "i").test(trimmed),
  );
}

/**
 * "Prizm" in "Panini Prizm #332" is the set. It is a parallel only when a
 * parallel word sits directly in front of it ("Silver Prizm", "Lazer Prizm"),
 * or the word shows up again after that set name was already matched
 * ("2025 Panini Prizm ... Hyper Prizm").
 */
function titleHasPrizmParallelCue(title: string, setBrand?: string): boolean {
  const lower = title.toLowerCase();
  const re = /\bprizm\b/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(lower)) !== null) {
    if (parallelKeywordImmediatelyBefore(lower.slice(0, match.index))) return true;
  }

  const phrase = setMatchPhrase(setBrand);
  if (!phrase || !/\bprizm\b/i.test(phrase)) return false;
  const setRe = new RegExp(`\\b${phrasePattern(phrase)}\\b`, "i");
  const setMatch = setRe.exec(lower);
  if (!setMatch) return false;
  const after = lower.slice(setMatch.index + setMatch[0].length);
  const again = /\bprizm\b/gi;
  let later: RegExpExecArray | null;
  while ((later = again.exec(after)) !== null) {
    const word = after
      .slice(0, later.index)
      .replace(/[\s,./|&-]+$/g, "")
      .match(/([a-z0-9]+)$/i);
    if (word?.[1] === "base") continue;
    return true;
  }
  return false;
}

/** Panini prints this parallel as Lazer. Sold listings often spell it Laser. */
function canonicalParallelWord(word: string): string {
  return word === "laser" ? "lazer" : word;
}

/** "Red White & Blue" and "Red and White Blue" share the words red, white, blue. */
function parallelNameWords(parallel: string): string[] {
  return parallel
    .toLowerCase()
    .replace(/&/g, " ")
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length > 0 && word !== "and")
    .map(canonicalParallelWord);
}

function phraseInTitle(title: string, words: string[]): boolean {
  if (!words.length) return false;
  const pattern = words.map((word) => escapeRegExp(word)).join("[^a-z0-9]+");
  return new RegExp(`\\b${pattern}\\b`, "i").test(title);
}

function titleHasWord(title: string, word: string): boolean {
  return new RegExp(`\\b${escapeRegExp(word)}\\b`, "i").test(title);
}

/** "sandglitttter" → "sandgliter": a stuck key repeats a letter, it never changes one. */
function collapseRepeats(word: string): string {
  return word.replace(/(.)\1+/g, "$1");
}

function titleHasParallelWord(title: string, word: string): boolean {
  if (word === "lazer") return titleHasWord(title, "lazer") || titleHasWord(title, "laser");
  if (titleHasWord(title, word)) return true;
  // A long name typed with a repeated letter ("Sandglitttter") is still that name. Short words
  // and color words are exact: "Gold" is never "Good".
  if (word.length < 8) return false;
  const target = collapseRepeats(word);
  return (title.toLowerCase().match(/[a-z]+/g) ?? []).some((item) => item.length >= 8 && collapseRepeats(item) === target);
}

function wordAfterCardNumber(
  title: string,
  cardNumber: string | undefined,
  word: string,
): boolean {
  const num = normalizeCardNumber(cardNumber);
  if (!num) return false;
  const hash = new RegExp(`#${cardNumberPattern(num)}\\b`, "i").exec(title);
  const bare = new RegExp(`(?<![\\w#])${cardNumberPattern(num)}\\b`, "i").exec(title);
  const found = hash ?? bare;
  if (!found) return false;
  return titleHasWord(title.slice(found.index + found[0].length), word);
}

export function titleHasDisallowedParallel(
  title: string,
  parallel?: string,
  identity?: { setBrand?: string; playerName?: string; cardNumber?: string; colorWordsOnly?: boolean; borderOptional?: boolean },
): boolean {
  const lower = joinParallelSpellings(title.toLowerCase());
  const scan = stripSetAndPlayer(lower, identity);
  const allowed = joinParallelSpellings((parallel ?? "").trim().toLowerCase());
  const allowedWords = new Set(parallelNameWords(allowed));
  const cardSet = setMatchPhrase(identity?.setBrand);
  const pinkSameAsPinkPrizm =
    !cardSet.includes("prizm") &&
    (parallelNameWords(allowed).join(" ") === "pink" ||
      parallelNameWords(allowed).join(" ") === "pink prizm");
  if (/\boptic\s+preview\b/i.test(lower)) {
    const words = new Set(parallelNameWords(parallel ?? ""));
    if (!words.has("optic") || !words.has("preview")) return true;
  }
  for (const alias of parallelAliasNames(parallel ?? "")) {
    const words = parallelNameWords(alias);
    if (!phraseInTitle(lower, words)) continue;
    for (const word of words) allowedWords.add(canonicalParallelWord(word));
  }
  const base = parallelIsBase(parallel);

  for (const keyword of PARALLEL_KEYWORDS) {
    if (!new RegExp(`\\b${phrasePattern(keyword)}\\b`, "i").test(scan)) continue;
    if (base) return true;
    // "Parallel" names the category. A Silver card can still say "Silver Parallel".
    if (keyword === "parallel") continue;
    // A Kaboom or a Color Blast is short printed: "SSP" describes it, it doesn't name another version.
    if (keyword === "ssp" && namedInsertOf(parallel)) continue;
    if (allowedWords.has(canonicalParallelWord(keyword))) continue;
    // A named parallel may add "Refractor" ("Gold" sells as "Gold Refractor").
    if (keyword === OPTIONAL_PARALLEL_WORD && allowedWords.size > 0) continue;
    const keywordWords = parallelNameWords(keyword);
    if (keywordWords.length > 0 && keywordWords.every((word) => allowedWords.has(word))) {
      continue;
    }
    return true;
  }

  if (base && titleHasPrizmParallelCue(title, identity?.setBrand)) return true;

  if (base) {
    const setKey = normalizeSetToken(identity?.setBrand ?? "");
    for (const word of PARALLEL_AFTER_NUMBER) {
      // Trailing "RC SP" on base Upper Deck is the Young Guns card. SP Authentic and SPX stay sub-brands.
      if (word === "sp" && setKey === "upper deck") continue;
      if (wordAfterCardNumber(scan, identity?.cardNumber, word)) return true;
    }
  }

  if (!base && allowed) {
    let words = parallelNameWords(allowed);
    if (pinkSameAsPinkPrizm) words = words.filter((word) => word !== "prizm");
    if (words.length > 1) words = words.filter((word) => word !== OPTIONAL_PARALLEL_WORD);
    // "Sky Blue /499" is the Sky Blue Border: sellers leave "Border" out (pricing fix 8).
    if (identity?.borderOptional && words.length > 1) words = words.filter((word) => word !== BORDER_WORD);
    // The color word and the print run already name the parallel: the rest of the name may be missing.
    if (identity?.colorWordsOnly) words = words.filter((word) => SEARCH_COLOR_WORDS.has(word));
    // The team name is not the parallel: "Red Sox" alone does not make it the Red.
    const named = stripTeamNames(lower);
    if (words.length > 0 && words.some((word) => !titleHasParallelWord(named, word))) {
      return true;
    }
  }

  return false;
}

/**
 * Print runs a title names: "/99", "#/99", "23/99", "#'d to 99", "numbered to 99",
 * "1 of 1". Season text ("2023/24") and grade text ("9.5/10") are not runs.
 */
export function titleSerialRuns(title: string): number[] {
  const runs: number[] = [];
  for (const match of title.matchAll(SERIAL_RE)) {
    const left = match[1] ?? "";
    const right = match[2];
    if (isSeasonPair(left, right)) continue;
    if (left.includes(".") && Number(right) === 10) continue;
    runs.push(Number(right));
  }
  for (const match of title.matchAll(SERIAL_WORDS_RE)) runs.push(Number(match[1]));
  if (ONE_OF_ONE_RE.test(title)) runs.push(1);
  return runs.filter((run) => Number.isFinite(run) && run > 0);
}

function isSeasonPair(left: string, right: string): boolean {
  if (!/^\d{4}$/.test(left)) return false;
  const start = Number(left);
  if (start < 1900 || start > 2100) return false;
  if (right.length === 2) return Number(right) === (start + 1) % 100;
  if (right.length === 4) return Number(right) === start + 1;
  return false;
}

/** The year a flagship Topps Gold is numbered to, or null for any other card. */
function toppsGoldYear(card: MatchCard): number | null {
  const set = (card.setBrand ?? "").trim().toLowerCase();
  return isPlainGold(card.parallel) && TOPPS_FLAGSHIP.test(set) ? Number(startYearOf(card)) || null : null;
}

export function titleSerialOk(
  title: string,
  serialRun?: number | null,
  /** The run came from the checklist: a title that prints no run is allowed. */
  allowNoRun = false,
  /** Topps numbers its flagship Gold to the year ("Gold /2026"): that run is the Gold itself. */
  goldYear?: number | null,
): boolean {
  const runs = titleSerialRuns(title);
  if (serialRun != null && serialRun > 0) {
    if (runs.length === 0) return allowNoRun;
    return runs.every((run) => run === serialRun);
  }
  // Card has no serial run → exclude any numbered listing
  return runs.length === 0 || (goldYear != null && runs.every((run) => run === goldYear));
}

/**
 * The run comps should expect: the saved serial_run, else the checklist run
 * from `checklistRun` (product data), else none.
 */
export function expectedSerialRun(
  card: MatchCard,
  checklistRun?: (card: MatchCard) => number | null | undefined,
): number | null {
  const saved = card.serialRun;
  if (typeof saved === "number" && Number.isFinite(saved) && saved > 0) return saved;
  const known = checklistRun?.(card);
  if (typeof known === "number" && Number.isFinite(known) && known > 0) return known;
  return null;
}

export function titleLooksExcluded(title: string): boolean {
  return TITLE_JUNK.test(joinParallelSpellings(title));
}

export function parseGradeFromTitle(
  title: string,
): { grader: string; grade: string } | null {
  const match = title.match(TITLE_GRADE_RE) ?? title.match(PSA_GEM_MINT_RE);
  if (!match) return null;
  return { grader: match[1].toUpperCase(), grade: match[2] };
}

function gradingDetailsCueText(result: TrawlSoldResult): string {
  const details = result.details?.grading;
  if (!details) return "";
  return [details.grader, details.grade, details.condition]
    .filter((part) => part != null && String(part).trim() !== "")
    .join(" ");
}

export function listingLooksProfessionallyGraded(
  result: TrawlSoldResult,
): boolean {
  const details = result.details?.grading;
  if (details?.graded === true) return true;
  if (details?.grader?.trim()) return true;
  if (details?.grade != null && String(details.grade).trim() !== "") {
    return true;
  }
  if (GRADED_CUE_RE.test(result.title)) return true;
  if (GRADED_CUE_RE.test(gradingDetailsCueText(result))) return true;
  return false;
}

export function resolveListingGrade(result: TrawlSoldResult): {
  grader: string | null;
  grade: string | null;
} {
  const details = result.details?.grading;
  const grader = details?.grader?.trim() || null;
  const grade =
    details?.grade != null && String(details.grade).trim() !== ""
      ? String(details.grade).trim()
      : null;

  if (grader && grade) {
    return { grader, grade };
  }

  const fromTitle = parseGradeFromTitle(result.title);
  if (fromTitle) return fromTitle;
  return { grader: null, grade: null };
}

const AFTER_GRADE = `\\b(?:${GRADER_NAMES}|graded)[a-z\\s.+/:(#-]{0,24}?(?:10|[1-9])(?:\\.[05])?(?:[\\s,-]*(?:gem|nm|mt|mint|near|nr|ex|vg)\\b)*[\\s,/()\\[\\]-]*`;
const NOT_DENIED = "(?<!\\b(?:no|not|never|without|zero|isn['’]t)\\s+)";
/** A slab's qualifier in any other spelling: "O/F", "O.F.", "PSA8OF", "off center", "miscut". OC is off center, OF is out of focus. */
const SPELLED_QUALIFIER_RES: readonly RegExp[] = [
  // Stuck to the grade or spaced out behind it: "PSA8OC", "PSA NM-MT 8OC", "PSA 8 O C", "PSA 8 marks".
  new RegExp(`${AFTER_GRADE}(?:o[\\s/.-]*[cf]|m[\\s/.-]*[ck]|p[\\s/.-]*d|s[\\s/.-]*t(?!\\.?\\s*[a-z]))(?![a-z0-9])`, "i"),
  new RegExp(`${AFTER_GRADE}(?:with\\s+)?(?:marks|marked(?!\\s+down)|writing)\\b`, "i"),
  // "O.F." away from the grade is an outfielder, so only a slash is read there.
  new RegExp(`(?<![\\w/.])${NOT_DENIED}(?:o/[cf]|m/[ck]|p/d|s/t|o[.-]c|m[.-][ck])(?![\\w/])`, "i"),
  new RegExp(`${NOT_DENIED}\\b(?:off[\\s/-]*(?:cent(?:er|re)(?:ed|ing|d)?|ctr|cntr)|unfocused|out(?:\\s+of)?[\\s-]+focus(?!\\s+background)|miss?[\\s-]*cut|(?:pen|ink|pencil)\\s+marks?|stain(?:s|ed|ing)?(?![\\s-]+(?:glass|free))|print(?:ing)?[\\s-]+defects?)\\b`, "i"),
  new RegExp(`(?:10|[1-9])(?:off[\\s/-]*c|miss?[\\s-]*cut|stain|print(?:ing)?\\s+def)`, "i"),
];

/** The player's name comes out first: "PSA 10 Mark McGwire" has no marks, and "O.C. Brown" is not off center. */
function titleSpellsQualifier(title: string, playerName: string): boolean {
  const name = nameWithoutSuffix(playerName);
  const rest = name ? title.replace(new RegExp(`(?<![a-z0-9])${phrasePattern(name)}(?![a-z0-9])`, "gi"), " | ") : title;
  return SPELLED_QUALIFIER_RES.some((spelled) => spelled.test(rest));
}

function titleHasQualifier(title: string, qualifier: string): boolean {
  const q = qualifier.trim().toUpperCase();
  if (!q) return false;
  return new RegExp(`\\b${escapeRegExp(q)}\\b`, "i").test(title);
}

/** "of" and "St." are also plain words. These say nothing about the grade: "Hall of Fame", "Class of 2025", "1 of 1", "St. Louis". */
const WORD_QUALIFIERS: readonly string[] = ["OF", "ST"];
const PLAIN_OF_AND_ST =
  /\bst\.?\s+(?:louis|johns?|john['’]s|joseph['’]?s?|bonaventure|mary['’]?s|peter['’]?s|paul|thomas|croix)\b|\b\d+\s*of\s*(?!(?:19|20)\d\d\b)\d+\b|\b(?:hall|class|player|rookie|coach|defensive\s+player|best|king|kings|joy|face|lot|set|son|house|team|men|man|city|out|stars?|rookies|legends?|art|court|game|game['’]s|throne|age|month|week|goat)\s+of\b(?=\s+(?:the\s+|all\s+)?[a-z0-9])/gi;

function titleHasAnyQualifier(title: string, card: Pick<MatchCard, "setBrand" | "facts" | "conditionType" | "grade">): boolean {
  return QUALIFIERS.some((q) => (WORD_QUALIFIERS.includes(q) ? titleHasWordQualifier(title, q, card) : titleHasQualifier(title, q)));
}

/** Beside a grade OF and ST are a qualifier (off center, stained) unless the title is plainly using the word. */
function titleHasWordQualifier(title: string, q: string, card: Pick<MatchCard, "setBrand" | "facts" | "conditionType" | "grade">): boolean {
  if (card.conditionType === "raw" && !GRADED_CUE_RE.test(title)) return false;
  if (q === "OF" && OF_AFTER_GRADE_RE.test(title)) return true;
  let rest = title;
  // The set's or the insert's own name can have one ("Stars of MLB").
  for (const name of [card.setBrand, card.facts?.insert ?? ""]) if (new RegExp(`\\b${q}\\b`, "i").test(name)) rest = rest.replace(new RegExp(phrasePattern(plainWords(name)), "gi"), " ");
  return titleHasQualifier(rest.replace(PLAIN_OF_AND_ST, " "), q);
}

export function gradesMatchCard(
  card: MatchCard,
  detailsGrader: string | null | undefined,
  detailsGrade: string | null | undefined,
  title: string,
): boolean {
  if (isRawCard(card)) {
    // Raw cards reject any professional grader+grade in details or title.
    if (detailsGrader?.trim() && detailsGrade != null && String(detailsGrade).trim() !== "") {
      return false;
    }
    if (parseGradeFromTitle(title)) return false;
    return !GRADED_CUE_RE.test(title);
  }

  const parsed = parseGrade(card.grade ?? "");
  if (!parsed.company || parsed.company === RAW_GRADE || !parsed.number) {
    return false;
  }
  if (!detailsGrader || detailsGrade == null || detailsGrade === "") {
    return false;
  }
  return (
    detailsGrader.trim().toLowerCase() === parsed.company.toLowerCase() &&
    detailsGrade.trim().toLowerCase() === parsed.number.toLowerCase()
  );
}

/** Legacy helper used by older tests — prefer gradesMatchCard. */
export function gradesMatch(
  cardGrade: string | undefined,
  detailsGrader: string | null | undefined,
  detailsGrade: string | null | undefined,
): boolean {
  return gradesMatchCard(
    { playerName: "", year: 0, setBrand: "", grade: cardGrade },
    detailsGrader,
    detailsGrade,
    "",
  );
}

/**
 * A card saved with no card number that can still be searched: it has a
 * player, a year, a set and a named insert ("Color Blast"). The search is
 * player + year + brand + insert, and matchComps keeps the titles only when
 * they all point at one card.
 */
export function isWideInsertCard(
  card: Pick<MatchCard, "playerName" | "year" | "yearLabel" | "setBrand" | "cardNumber" | "parallel">,
): boolean {
  if (normalizeCardNumber(card.cardNumber)) return false;
  if ((card.playerName ?? "").trim().length < 2) return false;
  if (!(card.setBrand ?? "").trim()) return false;
  if (!(card.yearLabel ?? "").trim() && !(Number(card.year) > 0)) return false;
  return namedInsertOf(card.parallel) != null;
}

/**
 * Open beats wrong. With no card number to check, the kept titles have to
 * agree: one card number between them, and one product line. Two numbers, or
 * "Prizm" beside "Prizm Draft Picks", is two cards, so nothing is kept.
 */
function agreeOnOneCard(card: MatchCard, sales: CleanedSale[]): CleanedSale[] {
  const numbers = new Set<string>();
  const lines = new Set<string>();
  for (const sale of sales) {
    const tokens = titleHashCardNumbers(sale.title);
    if (tokens.length) numbers.add(tokens.join(" "));
    lines.add(relatedSetLine(sale.title, card.setBrand));
  }
  if (numbers.size > 1 || lines.size > 1) return [];
  return sales;
}

/** The family words sellers add to a named parallel: a Gold is a "Gold Refractor", a Silver a "Silver Prizm". Never a parallel of their own on a named card. */
const SPORT_WORDS = new Set(["basketball", "football", "baseball", "hockey", "soccer"]);
const LISTED_SUFFIX_WORDS = ["refractor", "refractors", "prizm", "prizms", "border", "parallel"];

/** A listed parallel's name as a pattern: hyphens and spaces alike ("Tie-Dye", "Tie Dye", "TieDye"). */
function listedNamePattern(name: string): RegExp {
  const body = name
    .trim()
    .toLowerCase()
    .split(/[\s-]+/)
    .map((part) => escapeRegExp(part))
    .join("[\\s-]*");
  return new RegExp(`\\b${body}\\b`, "i");
}

/**
 * The title names a parallel from the card's own product list that isn't the card's. The set's
 * name, the player's and team names are taken out first, so "Red Sox" is not the Red and "James
 * Wood" is not the Wood. A listed name whose words are all in the card's own parallel ("Gold" for a
 * Gold Refractor) is the card's.
 */
export function titleNamesOtherParallel(title: string, card: Pick<MatchCard, "otherParallels" | "parallel" | "setBrand" | "playerName">): boolean {
  if (!card.otherParallels?.length) return false;
  const text = stripTeamNames(stripSetAndPlayer(joinParallelSpellings(title.toLowerCase()), { setBrand: card.setBrand, playerName: card.playerName }));
  const ownName = joinParallelSpellings((card.parallel ?? "").toLowerCase());
  const own = new Set(parallelNameWords(ownName));
  const named = !parallelIsBase(card.parallel);
  // The card's own parallel as the title writes it comes out first, with the word sellers add to
  // it: a Gold sells as "Gold Refractor", and that "Refractor" is not the plain Refractor.
  const rest = named
    ? text
        .replace(new RegExp(`${listedNamePattern(ownName).source}(?:[\\s-]+(?:${LISTED_SUFFIX_WORDS.join("|")}))?`, "gi"), " ")
        .replace(new RegExp(`\\b(?:${LISTED_SUFFIX_WORDS.join("|")})[\\s-]+${listedNamePattern(ownName).source}`, "gi"), " ")
    : text;
  for (const name of card.otherParallels) {
    const words = parallelNameWords(joinParallelSpellings(name.toLowerCase()));
    if (words.length === 0 || words.every((word) => own.has(word))) continue;
    // A named card may carry the family's own word anywhere in the title ("Gold /50 Refractor").
    if (named && words.every((word) => LISTED_SUFFIX_WORDS.includes(word))) continue;
    // Topps Chrome has a "Basketball" refractor, and sellers write the sport on every card: only "Basketball Refractor" is it.
    if (words.length === 1 && SPORT_WORDS.has(words[0])) {
      if (new RegExp(`\\b${words[0]}[\\s-]+refractors?\\b`, "i").test(rest)) return true;
      continue;
    }
    // A longer name built on the card's own word ("Gold Wave Refractor" for a Gold) is read off the whole title.
    if (listedNamePattern(joinParallelSpellings(name)).test(words.some((word) => own.has(word)) ? text : rest)) return true;
  }
  return false;
}

export function titleMatchesCard(listed: string, saved: MatchCard): boolean {
  if (titleLooksExcluded(listed)) return false;
  const card = asSellersWrite(saved);
  let title = titleForCard(listed, card);
  if (card.facts?.notInsert && saysPhrase(title, card.facts.notInsert)) return false;
  // Saved as Topps Chrome, but its insert is only in Topps Chrome Update: "Update" is this card's own set.
  if (card.facts?.updateIsSame && card.facts.insert && saysPhrase(title, card.facts.insert)) title = title.replace(/\bupdate(?:\s+series)?\b/gi, " ");
  // A level name comes off our own list. With no list to say what else the set prints, stay open.
  if (card.level && !card.otherParallels?.length) return false;
  if (titleMissesUpperDeckSet(title, card.setBrand)) return false;
  if (titleIsPrizmsTwin(listed, card) || titleNamesOtherLevel(title, card.level) || titleMayBePrizmSet(title, card.setBrand)) return false;
  if (card.playerName.trim() && !titleHasPlayer(title, card.playerName)) {
    return false;
  }
  const hasYear = !(card.yearLabel?.trim() || card.year > 0) || titleHasYear(title, card);
  const parallelName =
    canonicalParallelName(card.setBrand, card.parallel ?? "") || card.parallel;
  const hasSet =
    titleHasSetName(title, card.setBrand) ||
    insertRelatedSets(title, card.setBrand, parallelName).some((name) => titleHasSetName(title, name));
  // A title may skip the year or the set, never both, and only on the card's own number (fix 11).
  if (!yearOrSetMaySkip(title, card, hasYear, hasSet)) return false;
  // "Stars Prizm" on an Optic Stars is the Optic finish, not the Prizm set or another parallel (fix 5).
  const finishFree = withoutProductFinish(title, card, parallelName);
  // Optic Preview and a color sitting in front of Prizm are parallels, not other sets.
  if (titleNamesWrongSet(finishFree, card.setBrand, card.sport, parallelName)) {
    return false;
  }
  // Tiffany, Glossy, O-Pee-Chee, Traded and Update are their own cards (fix 4). Open beats wrong.
  if (titleNamesOtherVersion(title, { ...card, parallel: parallelName })) return false;

  if (namesFlagshipFoil(stripSetAndPlayer(title.toLowerCase(), card), { ...card, parallel: parallelName })) return false;

  const num = normalizeCardNumber(card.cardNumber);
  const titleRuns = titleSerialRuns(title);
  const ownRun = card.serialRun;
  const printsOwnRun = typeof ownRun === "number" && ownRun > 0 && titleRuns.length > 0 && titleRuns.every((run) => run === ownRun);
  if (titleIsLookAlike(title, card, printsOwnRun)) return false;
  let numberless = false;
  if (isWideInsertCard(card)) {
    // No number to check: the full name has to be there, and matchComps then
    // keeps the titles only if they agree on one card.
    if (!titleHasFullPlayer(title, card.playerName)) return false;
  } else if (!card.noNumber) {
    if (!num) return false;
    if (!titleHasCardNumber(title, num, card)) {
      // The number is there, but only as his rank or uniform: never read the title as one with no number.
      if (titlePrintsNumber(title, num, card)) return false;
      // No card number: the whole name, the parallel and its print run have to carry it, and no
      // other card number may be in the title.
      if (!(card.numberOptional && printsOwnRun) && !titleNamesCardWithoutNumber(title, card, printsOwnRun)) return false;
      if (titleCardHashNumbers(title, card.isRelic === true).length > 0 || titleHasLooseCardNumber(title)) return false;
      if (!titleHasFullPlayer(title, nameWithoutSuffix(card.playerName))) return false;
      numberless = true;
    } else if (titleCardHashNumbers(title, card.isRelic === true).length === 0 && card.facts?.others.some((name) => saysPhrase(title, name))) {
      // The number is only a loose one in the title, and it names another of the player's inserts: "T-Minus 3, 2, 1" is not card #3.
      return false;
    }
  }

  // The checklist prints only this parallel at the card's run, and the title prints that run: the
  // run names the parallel, whatever color the seller called it (pricing fix 8).
  const runNamesParallel = card.runUnique === true && printsOwnRun && !numberless && !parallelIsBase(card.parallel);
  if (
    !runNamesParallel &&
    titleHasDisallowedParallel(finishFree, parallelName, {
      setBrand: card.setBrand,
      playerName: card.playerName,
      cardNumber: card.cardNumber,
      colorWordsOnly: card.colorRunUnique === true && printsOwnRun && !numberless,
      borderOptional: borderMayBeSkipped(card, printsOwnRun),
    })
  ) {
    return false;
  }
  if (!runNamesParallel && !titleSaysColorBesideName(title, card)) return false;
  // A title naming another parallel on the card's own product list is that parallel's sale.
  if (!runNamesParallel && titleNamesOtherParallel(finishFree, card)) return false;
  const runOpen = card.anyRun === true && !card.serialRun && !parallelIsBase(card.parallel);
  if (!runOpen && !titleSerialOk(title, card.serialRun, card.runFromChecklist === true, toppsGoldYear(card))) return false;

  if (card.isAuto) {
    if (!AUTO_RE.test(title)) return false;
  } else if (AUTO_RE.test(title)) {
    return false;
  }

  if (card.isRelic) {
    if (!RELIC_RE.test(title)) return false;
  } else if (RELIC_RE.test(title)) {
    return false;
  }

  if (isRawCard(card) && GRADED_CUE_RE.test(title)) return false;

  const qualifier = (card.gradeQualifier ?? "").trim().toUpperCase();
  if (qualifier) {
    if (!titleHasQualifier(title, qualifier)) return false;
  } else if (titleHasAnyQualifier(title, card)) {
    return false;
  } else if (!isRawCard(card) && titleSpellsQualifier(title, card.playerName)) {
    return false;
  }

  return true;
}

/**
 * Sellers often leave the year ("Bowman 1st Paper Pink/Red #'d /299") or the set ("2023 Optic …"
 * for Donruss Optic) out of a title (pricing fix 11). Such a title can still be this card's sale
 * when it prints the card's own number; the player, grade, parallel and run checks in
 * titleMatchesCard then run as for any title, and so do the other-set and other-version checks.
 * Never both missing, never on a title with no card number, and a title that prints another year
 * is that year's card, not one missing its year.
 */
function yearOrSetMaySkip(title: string, card: MatchCard, hasYear: boolean, hasSet: boolean): boolean {
  if (hasYear && hasSet) return true;
  if (!hasYear && !hasSet) return false;
  if (card.noNumber || isWideInsertCard(card)) return false;
  const num = normalizeCardNumber(card.cardNumber);
  if (!num || !titleHasCardNumber(title, num, card)) return false;
  if (!hasYear) return !titleNamesOtherYear(title, card);
  if (titleNamesParentSet(title, card)) return false;
  // No set named: every set word in the title is another set's. The product's finish word
  // ("Prizm" on an Optic) only reads as the finish beside the set's own name, so it is not taken
  // out here, and a near spelling of the set ("Fleers") could be any set.
  const parallel = canonicalParallelName(card.setBrand, card.parallel ?? "") || card.parallel;
  return !titleNamesWrongSet(title, card.setBrand, card.sport, parallel) && !titleHasSetNearMiss(title, card.setBrand);
}

/** A title word that starts with one of the set's words but is longer ("Fleers" for Fleer). */
function titleHasSetNearMiss(title: string, setBrand?: string): boolean {
  const tokens = setNameTokens(joinVersionSpellings(setBrand ?? "")).filter((token) => token.length >= 4);
  if (!tokens.length) return false;
  const words = joinVersionSpellings(title).toLowerCase().split(/[^a-z0-9']+/).filter(Boolean);
  return words.some((word) => tokens.some((token) => word !== token && word.startsWith(token)));
}

/** A 4-digit year 1940-2049, never part of a serial ("/2024"), a card number ("#2024") or a longer number. */
const TITLE_YEAR_RE = /(?<![\w#\/.])(19[4-9]\d|20[0-4]\d)(?![\w\/])/g;
/** A season written "2023-24" or "2023-2024": its first year is the one that names the card. */
const TITLE_SEASON_RE = /(?<![\w#\/.])(19[4-9]\d|20[0-4]\d)\s*[-/]\s*(\d{2}|\d{4})(?![\w\/])/g;
/** "'23" or "’23": a year written short. */
const TITLE_SHORT_YEAR_RE = /(?<![\w])['’](\d{2})(?![\w\/])/g;

/**
 * The title prints a year that is not the card's: "2024 Bowman" on a 2023 Bowman card, "'24", or
 * "2023-24" on a 2022-23 card. A season card is named by its first year: "2023" alone on a 2022-23
 * card could be the 2023-24 card, so it counts as another year.
 */
export function titleNamesOtherYear(title: string, card: MatchCard): boolean {
  const start = Number(startYearOf(card));
  if (!Number.isFinite(start) || start <= 0) return false;
  let rest = title;
  for (const match of title.matchAll(TITLE_SEASON_RE)) {
    if (Number(match[1]) !== start) return true;
    rest = rest.replace(match[0], " ");
  }
  for (const match of rest.matchAll(TITLE_YEAR_RE)) {
    if (Number(match[1]) !== start) return true;
  }
  for (const match of rest.matchAll(TITLE_SHORT_YEAR_RE)) {
    if (Number(match[1]) !== start % 100) return true;
  }
  return false;
}

/**
 * A title may leave "Border" out of the card's parallel when its product list was read and no other
 * listed parallel reads the same without it. Then only a title that prints the card's own run, with none of those at that run.
 */
function borderMayBeSkipped(card: Pick<MatchCard, "borderRivalRuns" | "borderListChecked" | "serialRun">, printsOwnRun: boolean): boolean {
  const rivals = card.borderRivalRuns ?? [];
  // No list found: nothing says no other parallel reads the same without "Border" (fix 11).
  if (rivals.length === 0) return card.borderListChecked === true;
  const own = card.serialRun;
  return printsOwnRun && typeof own === "number" && !rivals.some((run) => run == null || run === own);
}

function normalizeSoldAt(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toISOString();
}

/** Expand one Trawl result into cleaned sales after match filters. US dollar sales only. */
export function cleanMatchedResult(
  listing: TrawlSoldResult,
  card: MatchCard,
): CleanedSale[] {
  const result = usdListing(listing);
  if (!result) return [];
  const details = result.details ?? null;
  if (details?.listing_state === "removed") return [];
  if (!titleMatchesCard(result.title, card)) return [];

  if (isRawCard(card) && listingLooksProfessionallyGraded(result)) {
    return [];
  }

  const resolved = resolveListingGrade(result);
  const { grader, grade } = resolved;

  if (!isRawCard(card)) {
    if (!grader || grade == null || grade === "") return [];
  }

  if (!gradesMatchCard(card, grader, grade, result.title)) return [];

  const url = result.item_link || details?.item_link || "";
  const currency = result.currency ?? null;

  const sales = details?.sales;
  if (Array.isArray(sales) && sales.length > 0) {
    const bestOfferPrice =
      details?.best_offer_accepted && typeof details.sale_price === "number"
        ? details.sale_price
        : null;

    return sales.map((sale) => ({
      itemId: result.item_id,
      title: result.title,
      price: bestOfferPrice ?? sale.sale_price,
      currency: sale.currency ?? currency,
      soldAt: normalizeSoldAt(sale.date_sold),
      grader,
      grade,
      url,
    }));
  }

  const price =
    details?.best_offer_accepted && typeof details.sale_price === "number"
      ? details.sale_price
      : result.sale_price;

  return [
    {
      itemId: result.item_id,
      title: result.title,
      price,
      currency,
      soldAt: normalizeSoldAt(result.date_sold),
      grader,
      grade,
      url,
    },
  ];
}

export function dedupeSales(sales: CleanedSale[]): CleanedSale[] {
  const seen = new Set<string>();
  const out: CleanedSale[] = [];
  for (const sale of sales) {
    const title = sale.title.toLowerCase().replace(/\s+/g, " ").trim();
    const day = sale.soldAt.slice(0, 10);
    const key = `${title}|${sale.price}|${day}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(sale);
  }
  return out;
}

/**
 * Player, set, parallel, and grade match, then dedupe.
 * Does not drop price outliers. The card page re-filters through this so a
 * second outlier pass cannot shrink the list the server already priced.
 */
/** A sold search reaches about this far back, so sales further apart than this never came from one search. */
const SALE_WINDOW_MS = 91 * 24 * 60 * 60 * 1000;

/**
 * An older sale steps aside once there is a newer one: a price never mixes last winter's sale with
 * this week's. Counted from the newest sale, so one search's own sales always stay together. A sale
 * with no date stays.
 */
export function recentSales<T extends { soldAt?: string | null }>(sales: readonly T[]): T[] {
  const times = sales.map((sale) => Date.parse(sale.soldAt ?? ""));
  const newest = Math.max(...times.filter(Number.isFinite));
  return sales.filter((_, index) => !Number.isFinite(times[index]) || newest - times[index] <= SALE_WINDOW_MS);
}

/**
 * With a sale from the last 90 days or so, every older one steps aside. Where sales from different
 * searches meet (a card's own saved sales, another copy's, a scan's), one of them can be a last known
 * sale from months back.
 */
export function withoutOldBesideNew<T extends { soldAt?: string | null }>(sales: readonly T[], now: number = Date.now()): T[] {
  const old = (sale: T) => now - Date.parse(sale.soldAt ?? "") > SALE_WINDOW_MS;
  const fresh = sales.some((sale) => Number.isFinite(Date.parse(sale.soldAt ?? "")) && !old(sale));
  return fresh ? sales.filter((sale) => !old(sale)) : [...sales];
}

export function matchComps(
  card: MatchCard,
  comps: TrawlSoldResult[] | CleanedSale[],
): CleanedSale[] {
  if (!comps.length) return [];

  const first = comps[0] as TrawlSoldResult | CleanedSale;
  const isTrawl = "sale_price" in first && "item_id" in first;

  let sales: CleanedSale[];
  if (isTrawl) {
    sales = (comps as TrawlSoldResult[]).flatMap((r) =>
      cleanMatchedResult(r, card),
    );
  } else {
    // Re-filter cached CleanedSale rows against current rules
    sales = (comps as CleanedSale[]).filter((sale) => {
      const synthetic: TrawlSoldResult = {
        title: sale.title,
        sale_price: sale.price,
        shipping_price: null,
        currency: sale.currency ?? "$",
        condition: "",
        condition_raw: null,
        date_sold: sale.soldAt,
        buying_format: "",
        item_id: sale.itemId,
        item_link: sale.url,
        image_url: null,
        details: {
          listing_state: "sold",
          grading: {
            graded: Boolean(sale.grader && sale.grade),
            grader: sale.grader,
            grade: sale.grade,
            condition: null,
          },
          sales: [
            {
              date_sold: sale.soldAt,
              sale_price: sale.price,
              currency: sale.currency,
            },
          ],
        },
      };
      return cleanMatchedResult(synthetic, card).length > 0;
    });
  }

  const kept = recentSales(dedupeSales(sales));
  return isWideInsertCard(card) ? agreeOnOneCard(card, kept) : kept;
}

/**
 * Shared comps filter used by /api/comps/sold and refreshCardValue.
 * Parallel matching runs first. Then the price-outlier pass, on that set only.
 * Accepts raw Trawl results (preferred) or already-cleaned sales (cache re-filter).
 */
export function filterComps(
  card: MatchCard,
  comps: TrawlSoldResult[] | CleanedSale[],
): CleanedSale[] {
  return filterPriceOutliers(matchComps(card, comps));
}

/** @deprecated Use filterComps — kept as alias while callers migrate. */
export function prepareSales(
  results: TrawlSoldResult[],
  card: MatchCard,
): CleanedSale[] {
  return filterComps(card, results);
}

export function isLowConfidence(count: number): boolean {
  return count > 0 && count < 5;
}
