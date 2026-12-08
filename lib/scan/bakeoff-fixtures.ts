import type { CatalogCard } from "@/lib/card-catalog";
import { checklistProductFrom } from "@/lib/cards/checklist-import";
import type { ChecklistProduct } from "@/lib/cards/checklists";
import type { SoldTitle } from "./match";

/**
 * Real-world scans for the bake-off (lib/scan/bakeoff.test.ts): the OCR lines
 * as Apple Vision gave them on Donnie's phone (front, and the back from the
 * flip), messy on purpose, and the true card. Catalog rows and sold titles are
 * made up the way the real ones look. No real collector's data.
 *
 * Scoring: right, open (we didn't say) or wrong (we said something else).
 * Open beats wrong. The player must always be right.
 */

export type BakeoffTruth = {
  player: string;
  set: string;
  number: string;
  /** The parallel's words, any order: "Pink/Red" matches "Pink Red". "" or "Base" for a base card. */
  parallel: string;
  /** Other names for the same parallel that also count as right: the checklist's "Fuchsia Border" for the sold titles' "Pink/Red". */
  parallelAlso?: string[];
  /** The card's year or season: "2024", "2025-26". */
  year?: string;
  /** The card's sport, to check the truth against the store's checklist for it (the era set). */
  sport?: string;
  /** The card's print run (/299). Null or missing: the card isn't numbered. */
  run?: number | null;
  /** A slab's grade ("PSA 10"). Checked, not scored. */
  grade?: string;
  /** A slab's cert number. It must never show as the card #. */
  cert?: string;
  /** Checked, not scored: the card is signed, a rookie, a 1st Bowman; the subset its back names. */
  auto?: boolean;
  rookie?: boolean;
  firstBowman?: boolean;
  subset?: string;
  /** The name was read off the card and isn't in our player list. */
  playerNew?: boolean;
  /** The "Is this Sapphire?" quick pick is offered (true) or not (false). */
  sapphirePick?: boolean;
  /** The set was named by most of the card's sold titles, not by its print. */
  setFromSales?: boolean;
  /** Checked, not scored: the player was looked up from the checklist or the card's sold titles. */
  playerSource?: "checklist" | "sales";
};

/** A mocked Trawl answer: eBay sold titles, served only at this rung of the search ladder (0 = the first). */
export type BakeoffLive = {
  atRung: number;
  sold: { title: string; price: number; soldAt: string; graded?: { grader: string; grade: string } }[];
  /** Rungs where Trawl fails (throttled or down) instead of answering. */
  failAt?: number[];
  /**
   * What the sheet should say, when it isn't a price: "none" (searched, no sales) for a card that
   * truly has none; "split" for a card whose version is open, so its sales show by version to pick
   * and nothing is priced as Base.
   */
  solds?: "none" | "split";
  /** The group the price must come from, when the case checks it ("/299, parallel not named"). */
  pricedFrom?: string;
};

export type BakeoffCase = {
  name: string;
  front: string[];
  back: string[] | null;
  /** What the scanner called it from the shape. Null: it couldn't tell. Missing: a raw card. */
  kind?: "card" | "slab" | null;
  rows?: CatalogCard[];
  /** Saved sold listings (sold_comps_cache) for the player. Empty: a cold cache. */
  titles?: SoldTitle[];
  /**
   * The print run as the OCR lines carry it, when they misread it (137/298 on a /299 card). Before
   * any sold title can correct it the scan can only show what it read, so that counts as open.
   */
  misreadRun?: number;
  /** Each front line's next best readings from the phone (Vision's other candidates, re-reads, votes). */
  alternates?: string[][];
  /** The same for the back. */
  backAlternates?: string[][];
  /** A slab's cert number from its barcode. */
  barcodeCert?: string;
  /**
   * What a current app build sends beside the front lines, one entry per line: where the line sat
   * in the crop ([x, y, width, height], 0...1, origin bottom left, so the label strip is y near 1),
   * how sure Vision was, and which pass read it. Missing: an older build, lines only.
   */
  boxes?: number[][];
  confidences?: number[];
  sources?: string[];
  /**
   * The slab-label set: what this scan must leave to the collector with the real product lists
   * loaded. "parallel": asked ("Which version?"), never named. "grade": the grader or grade is
   * asked ("Which grader?"), never priced or saved as a raw card. Missing: both are named.
   */
  asks?: ("parallel" | "grade")[];
  /** Fields the scanner gets wrong on this scan today (the wide set). Empty or missing: none may be wrong. */
  knownWrong?: ("player" | "year" | "set" | "number" | "run" | "parallel")[];
  /** What a live eBay search returns, junk included. None: Trawl finds nothing on any rung. */
  live?: BakeoffLive;
  /** The checklist rows for this card's year and set (lib/cards/checklists.ts). None: no checklist for it. */
  checklist?: ChecklistProduct[];
  /**
   * With live solds, when it differs from the phone's first read: the player the sold titles
   * name (or "" when they must name nobody), where that came from, and the most searches spent.
   */
  liveTruth?: { player: string; playerSource?: "checklist" | "sales"; calls?: number };
  /**
   * A case set up with no checklist, for a card the store's real files do list: the player those
   * files name. Only the "as production loads them" run reads it.
   */
  storeTruth?: { player: string };
  truth: BakeoffTruth;
};

const PETERSON: BakeoffTruth = { player: "Darryn Peterson", year: "2026-27", set: "Topps", number: "257", parallel: "", run: null, sport: "Basketball", rookie: true };
const PETERSON_FRONT_GLUED = ["DARRYN PETERSON UTA", "RC"];
const PETERSON_FRONT_LINES = ["UTA", "DARRYN PETERSON", "UTAH JAZZ", "RC"];
const PETERSON_LEGAL = "©, TM & © 2026 The Topps Company, Inc. All rights reserved.";
const PETERSON_BACK = ["257", "DARRYN PETERSON", "UTAH JAZZ", "GUARD", "DRAFTED: JAZZ #1, 2026", "KANSAS", PETERSON_LEGAL];
const PETERSON_BACK_SIDEWAYS = ["257", PETERSON_LEGAL];

/**
 * The Nov 18 live scan of the same card as a Shimmer (scan_misses row 4): the real Vision lines off
 * the device, the back held sideways, so its stat table reads cell by cell and "257" is one bare
 * number among six. "Shimmer" is what sellers call it; our 2026-27 Topps list doesn't have it, so the
 * parallel is right when open or Shimmer and never anything else.
 */
// No rookie flag here: the device's lines read no RC logo, and nothing invents one.
const PETERSON_SHIMMER: BakeoffTruth = { player: "Darryn Peterson", year: "2026-27", set: "Topps", number: "257", parallel: "", parallelAlso: ["Shimmer"], run: null, sport: "Basketball" };
const PETERSON_DEVICE_FRONT = ["PJU", "UTA", "I TAH", "22", "DARRYN PETERSON", "UTAH JAZZ"];
const PETERSON_DEVICE_BACK = ["670", "Career", "25-26", "YEAR", "L COLLEGE RECORD", "257", "KANSAS", "Team", "24", "24", "Austin Ainge says. \"I appreciated his drive and desire.\"", ".438", "438", "FG%", "BORN: 1-17-07, CANTON, OH HOME: CANTON, OH", "DRAFTED: JAZZ #1, 2026 ACQUIRED: VIA DRAFT", "HT: 6'ỊẠịWT: 205", "UTAH JAZZ", "DARRYN PETERSUN", ".382", "382", "3Р%", "the National Basketball Players Association, and others. For complete licensing legal language, visit www.topps.com/page", "®, TM, & © 2026 The Topps Company, Inc. All rights reserved. Officially licensed products and intellectual property of t", "OPPs", "attention of Utah's decision-makers. \"I appreciated his maturity,' Jazz president", "Darryn is a versatile playmaker with an advanced feel for the game that caught the", "4.2", "4.2", "REB/G", "1.4", "STL/G", "0.6", "0.6", "BLK/G", "1.6", "1.6", "AST/G", "X Li @TOPPS", "20.2"];
/** 2026-27 Topps basketball, the rows a Darryn Peterson scan can land on (the real checklist's numbers, and who else has #17). */
const TOPPS_2026_27_PETERSON = checklistProductFrom(
  { sport: "Basketball", yearLabel: "2026-27", product: "Topps", source: "bake-off fixture", read: "2026-11-18" },
  [
    { name: "Base", cards: [{ number: "17", player: "Giannis Antetokounmpo", team: "Milwaukee Bucks" }, { number: "257", player: "Darryn Peterson", team: "Utah Jazz" }] },
    { name: "Base Break Point", cards: [{ number: "192", player: "Darryn Peterson", team: "Utah Jazz" }] },
    { name: "Base Project Rookie", cards: [{ number: "92", player: "Darryn Peterson", team: "Utah Jazz" }] },
    { name: "The Flagship Collection", cards: [{ number: "17", player: "Cade Cunningham", team: "Detroit Pistons" }, { number: "62", player: "Darryn Peterson", team: "Utah Jazz" }] },
    { name: "All Kings", cards: [{ number: "AK-17", player: "Darryn Peterson", team: "Utah Jazz" }] },
    { name: "Bounce", cards: [{ number: "TB-17", player: "Darryn Peterson", team: "Utah Jazz" }] },
    { name: "Hardwood Stars", cards: [{ number: "HS-17", player: "Darryn Peterson", team: "Utah Jazz" }] },
    { name: "Levitation", cards: [{ number: "LV-12", player: "Darryn Peterson", team: "Utah Jazz" }] },
  ],
);

/** What a search for him returns: the Hardwood Stars insert sellers title "#17" (HS-17 on the checklist), another insert, and the card. Modeled. */
const PETERSON_DEVICE_TITLES: SoldTitle[] = [
  { title: "2026-27 Topps Darryn Peterson Hardwood Stars #17 Rookie RC Jazz", price: 6, soldAt: "2026-11-13" },
  { title: "2026-27 Topps Darryn Peterson Hardwood Stars #17 Rookie RC Jazz", price: 6, soldAt: "2026-11-12" },
  { title: "2026-27 Topps Darryn Peterson Hardwood Stars #17 Rookie RC Jazz", price: 7, soldAt: "2026-11-11" },
  { title: "2026-27 Topps Darryn Peterson Levitation #LV-12 RC", price: 9, soldAt: "2026-11-12" },
  { title: "2026-27 Topps Darryn Peterson #257 Shimmer RC", price: 7, soldAt: "2026-11-13" },
];

const MILLER: BakeoffTruth = { player: "Aidan Miller", year: "2024", set: "Bowman", number: "BP-27", parallel: "Pink/Red", parallelAlso: ["Fuchsia Border"], run: 299 };
const MILLER_FRONT = ["3B", "1ST BOWMAN", "PHILADELPHIA PHILLIES", "137/299", "AIDAN MILLER"];
/** The stylized 1ST BOWMAN logo often doesn't read. */
const MILLER_FRONT_NO_LOGO = ["3B", "PHILADELPHIA PHILLIES", "137/299", "AIDAN MILLER"];

/** What eBay returns for "Aidan Miller BP-27 /299": the card (as eBay's picture search found it), and junk. */
const MILLER_LIVE: BakeoffLive = {
  atRung: 1,
  sold: [
    { title: "Aidan Miller Bowman 1st Paper Pink/Red #'d 232/299 Phillies BP-27", price: 34.99, soldAt: "2026-11-04" },
    { title: "2024 Bowman 1st Aidan Miller Pink Red /299 BP-27 Phillies Prospect", price: 38, soldAt: "2026-10-28" },
    { title: "2024 Bowman Paper Prospects Aidan Miller Pink/Red 101/299 #BP-27", price: 36, soldAt: "2026-10-20" },
    { title: "2024 Bowman Aidan Miller BP-27 LOT of 5 base prospects", price: 9, soldAt: "2026-10-18" },
    { title: "Aidan Miller BP-27 Bowman 1st REPRINT custom /299", price: 3, soldAt: "2026-10-17" },
    { title: "2024 Bowman Justin Crawford Pink/Red /299 BP-28 Phillies", price: 25, soldAt: "2026-10-16" },
    { title: "2024 Bowman Aidan Miller BP-28 Pink/Red /299", price: 30, soldAt: "2026-10-15" },
    { title: "2024 Bowman 1st Aidan Miller Purple /250 BP-27", price: 45, soldAt: "2026-10-14" },
    { title: "2024 Bowman 1st Aidan Miller Pink Red /299 BP-27 PSA 10", price: 210, soldAt: "2026-10-13", graded: { grader: "PSA", grade: "10" } },
  ],
};

const MILLER_TITLES: SoldTitle[] = [
  { title: "Aidan Miller Bowman 1st Paper Pink/Red #'d 232/299 Phillies BP-27", price: 34.99, soldAt: "2026-10-30" },
  { title: "2024 Bowman 1st Aidan Miller Pink Red /299 BP-27 Phillies Prospect", price: 38, soldAt: "2026-10-12" },
];

/** 2026-27 Topps basketball, the rows a Cameron Boozer scan can land on (the real checklist's numbers). */
const TOPPS_2026_27_BOOZER = checklistProductFrom(
  { sport: "Basketball", yearLabel: "2026-27", product: "Topps", source: "bake-off fixture", read: "2026-11-17" },
  [
    { name: "Base", cards: [{ number: "258", player: "Cameron Boozer", team: "Memphis Grizzlies" }] },
    { name: "Bounce", cards: [{ number: "TB-18", player: "Cameron Boozer", team: "Memphis Grizzlies" }] },
    { name: "No Limit", cards: [{ number: "NL-3", player: "Cameron Boozer", team: "Memphis Grizzlies" }] },
    { name: "Rookie Code", cards: [{ number: "RC-1", player: "AJ Dybantsa", team: "Utah Jazz" }, { number: "RC-3", player: "Cameron Boozer", team: "Memphis Grizzlies" }] },
  ],
);

const BOOZER_RC3: BakeoffTruth = { player: "Cameron Boozer", year: "2026-27", set: "Topps", number: "RC-3", parallel: "", run: null, sport: "Basketball" };
const BOOZER_LEGAL = "©, TM & © 2026 The Topps Company, Inc. All rights reserved.";

/**
 * What a search for his Rookie Code returns: the plain insert (~$7), its Refractor and Holo
 * ($15-20, never the plain one's price), and his other 2026-27 Topps cards: base #258, Bounce TB-18.
 */
const BOOZER_RC3_LIVE: BakeoffLive = {
  atRung: 0,
  solds: "split",
  sold: [
    { title: "2026-27 Topps Rookie Code Cameron Boozer #RC-3 Grizzlies RC", price: 7, soldAt: "2026-11-14" },
    { title: "Cameron Boozer 2026-27 Topps Basketball Rookie Code RC-3", price: 6.5, soldAt: "2026-11-12" },
    { title: "2026-27 Topps Cameron Boozer Rookie Code Insert RC-3", price: 7.5, soldAt: "2026-11-10" },
    { title: "2026-27 Topps Cameron Boozer Rookie Code Refractor RC-3", price: 17, soldAt: "2026-11-13" },
    { title: "2026-27 Topps Rookie Code Insert Holo Cameron Boozer RC-3", price: 18, soldAt: "2026-11-11" },
    { title: "2026-27 Topps Cameron Boozer #258 RC Grizzlies", price: 1.79, soldAt: "2026-11-14" },
    { title: "2026-27 Topps Bounce Cameron Boozer TB-18", price: 3, soldAt: "2026-11-09" },
    { title: "2026-27 Topps Cameron Boozer Rookie Code RC-3 PSA 10", price: 60, soldAt: "2026-11-08", graded: { grader: "PSA", grade: "10" } },
  ],
};

export const BAKEOFF_CASES: BakeoffCase[] = [
  {
    name: "Miller, clean front and back",
    front: MILLER_FRONT,
    back: ["AIDAN MILLER", "PHILADELPHIA PHILLIES - 3B", "BP-27", "© 2024 THE TOPPS COMPANY, INC."],
    live: MILLER_LIVE,
    truth: MILLER,
  },
  {
    name: "Miller, 1ST BOWMAN missed, TOPPS.COM on the back",
    front: MILLER_FRONT_NO_LOGO,
    back: ["AIDAN MILLER", "TOPPS.COM", "BP-27"],
    live: MILLER_LIVE,
    truth: MILLER,
  },
  {
    name: "Miller, factory SKU and 2024 TOPPS",
    front: MILLER_FRONT_NO_LOGO,
    back: ["AIDAN MILLER", "#CMPO73107", "BP-27", "2024 TOPPS"],
    live: MILLER_LIVE,
    truth: MILLER,
  },
  {
    name: "Miller, SKU below, © 2024 TOPPS, 1ST BOWMAN read",
    front: MILLER_FRONT,
    back: ["AIDAN MILLER", "BP-27", "#CMPO73107", "© 2024 TOPPS"],
    live: MILLER_LIVE,
    truth: MILLER,
  },
  {
    name: "Miller, bio 'for-4' above BP-27",
    front: MILLER_FRONT,
    back: ["AIDAN MILLER", "hasn't had to sacrifice his average for-4 power", "BP-27", "2024 TOPPS"],
    live: MILLER_LIVE,
    truth: MILLER,
  },
  {
    name: "Miller, MLB TOPPS and a position line",
    front: MILLER_FRONT_NO_LOGO,
    back: ["AIDAN MILLER", "SS - 3B", "MLB TOPPS", "BP-27", "OFFICIALLY LICENSED TOPPS", "WWW.TOPPS.COM"],
    live: MILLER_LIVE,
    truth: MILLER,
  },
  {
    name: "Miller, BOWMAN TOPPS on the back",
    front: MILLER_FRONT_NO_LOGO,
    back: ["AIDAN MILLER", "BOWMAN TOPPS", "BP-27", "TOPPS®"],
    live: MILLER_LIVE,
    truth: MILLER,
  },
  {
    name: "Miller, front only",
    front: MILLER_FRONT,
    back: null,
    live: MILLER_LIVE,
    truth: MILLER,
  },
  {
    name: "Miller, no logo, saved Pink/Red /299 sales",
    front: MILLER_FRONT_NO_LOGO,
    back: ["AIDAN MILLER", "TOPPS.COM", "BP-27"],
    titles: MILLER_TITLES,
    live: MILLER_LIVE,
    truth: MILLER,
  },
  {
    name: "Miller, a Scott Daly catalog row and a Topps SKU row",
    front: MILLER_FRONT,
    back: ["AIDAN MILLER", "BP-27", "2024 TOPPS"],
    rows: [
      { id: "daly", playerName: "Scott Daly", yearLabel: "2024", setBrand: "Topps", cardNumber: "CMPO73107", sport: "Football", parallel: "Base" },
      { id: "CMPO73107", playerName: "Aidan Miller", yearLabel: "2024", setBrand: "Topps", cardNumber: "CMPO73107", sport: "Baseball", parallel: "Base" },
    ],
    live: MILLER_LIVE,
    truth: MILLER,
  },
  {
    name: "Miller, one seller's '2024 Topps … Pink' among Pink/Red titles",
    front: MILLER_FRONT_NO_LOGO,
    back: ["AIDAN MILLER", "BP-27", "TOPPS.COM"],
    live: {
      atRung: 1,
      sold: [
        { title: "Aidan Miller Bowman 1st Paper Pink/Red /299 BP-27", price: 35, soldAt: "2026-11-03" },
        { title: "Aidan Miller Bowman 1st Paper Pink/Red /299 BP-27", price: 36, soldAt: "2026-10-27" },
        { title: "2024 Bowman Aidan Miller Pink/Red /299 BP-27", price: 38, soldAt: "2026-10-21" },
        { title: "2024 Topps Aidan Miller BP-27 Pink /299", price: 30, soldAt: "2026-10-30" },
      ],
    },
    truth: MILLER,
  },
  {
    name: "Miller, OCR read 137/298 (the card is /299)",
    front: ["3B", "1ST BOWMAN", "PHILADELPHIA PHILLIES", "137/298", "AIDAN MILLER"],
    misreadRun: 298,
    back: ["AIDAN MILLER", "TOPPS.COM", "BP-27"],
    live: { ...MILLER_LIVE, atRung: 2 },
    truth: { ...MILLER, run: 299 },
  },
  {
    name: "Miller, rungs a-c empty, Trawl fails on rung d",
    front: MILLER_FRONT,
    back: ["AIDAN MILLER", "TOPPS.COM", "BP-27"],
    live: { atRung: -1, sold: [], failAt: [3], solds: "none" },
    truth: { ...MILLER, parallel: "" },
  },
  {
    name: "Miller, 137/298, only 'Bowman BP-27' answers, 5 unnumbered among 2 /299",
    front: ["3B", "1ST BOWMAN", "PHILADELPHIA PHILLIES", "137/298", "AIDAN MILLER"],
    misreadRun: 298,
    back: ["AIDAN MILLER", "BP-27"],
    live: {
      atRung: 2,
      pricedFrom: "/299, parallel not named",
      sold: [
        { title: "2024 Bowman Aidan Miller BP-27 /299 Phillies", price: 30, soldAt: "2026-11-08" },
        { title: "Aidan Miller Bowman 1st BP-27 #'d 55/299", price: 32, soldAt: "2026-11-03" },
        { title: "2024 Bowman 1st Aidan Miller BP-27 Phillies", price: 3, soldAt: "2026-11-09" },
        { title: "2024 Bowman 1st Aidan Miller BP-27 Phillies", price: 3.5, soldAt: "2026-11-07" },
        { title: "2024 Bowman 1st Aidan Miller BP-27 Phillies", price: 4, soldAt: "2026-11-05" },
        { title: "2024 Bowman 1st Aidan Miller BP-27 Phillies", price: 4.5, soldAt: "2026-11-02" },
        { title: "2024 Bowman 1st Aidan Miller BP-27 Phillies", price: 5, soldAt: "2026-10-30" },
      ],
    },
    truth: { ...MILLER, parallel: "", run: 299 },
  },
  {
    name: "Miller, /299 sales that name no color",
    front: MILLER_FRONT,
    back: ["AIDAN MILLER", "TOPPS.COM", "BP-27"],
    live: {
      atRung: 1,
      pricedFrom: "/299, parallel not named",
      sold: [
        { title: "2024 Bowman Aidan Miller BP-27 /299", price: 28, soldAt: "2026-11-06" },
        { title: "2024 Bowman 1st Aidan Miller BP-27 12/299", price: 31, soldAt: "2026-11-01" },
      ],
    },
    truth: { ...MILLER, parallel: "", run: 299 },
  },
  {
    name: "Miller /299 regression: Pink/Red with a lot, a break spot and a BGS 9.5 mixed in",
    front: MILLER_FRONT,
    back: ["AIDAN MILLER", "TOPPS.COM", "BP-27"],
    live: {
      ...MILLER_LIVE,
      sold: [
        ...MILLER_LIVE.sold,
        { title: "2024 Bowman Aidan Miller Pink/Red /299 BP-27 break spot", price: 4, soldAt: "2026-11-01" },
        { title: "2024 Bowman Aidan Miller Pink/Red /299 BP-27 BGS 9.5", price: 120, soldAt: "2026-10-30" },
        { title: "Aidan Miller Pink/Red /299 BP-27 x2", price: 70, soldAt: "2026-10-29" },
      ],
    },
    truth: MILLER,
  },
  {
    name: "Miller, the Nov 12 Fuchsia /299 sales",
    front: MILLER_FRONT,
    back: ["AIDAN MILLER", "TOPPS.COM", "BP-27"],
    live: {
      atRung: 1,
      sold: [
        { title: "2024 Bowman Aidan Miller Fuchsia /299 BP-27 1st", price: 12.99, soldAt: "2026-11-10" },
        { title: "2024 Bowman 1st Aidan Miller BP-27 Fuchsia 88/299", price: 13, soldAt: "2026-11-06" },
        { title: "Aidan Miller 2024 Bowman Fuchsia #BP-27 /299", price: 10, soldAt: "2026-11-02" },
      ],
    },
    truth: { ...MILLER, parallel: "Fuchsia" },
  },
  {
    name: "Miller, front only, one saved '2024 Topps … /299' title",
    front: MILLER_FRONT_NO_LOGO,
    back: null,
    titles: [{ title: "2024 Topps Aidan Miller BP-27 Pink /299", price: 30, soldAt: "2026-10-30" }],
    truth: MILLER,
  },
  {
    name: "Dart, Prizm #332 base (unnumbered), 10 Silver sales among base ones",
    front: ["PRIZM", "JAXSON DART", "GIANTS", "QB", "RC"],
    back: ["JAXSON DART", "332", "© 2025 PANINI AMERICA, INC."],
    rows: [
      { id: "dart-prizm", playerName: "Jaxson Dart", yearLabel: "2025", setBrand: "Panini Prizm", cardNumber: "332", sport: "Football", parallel: "Base", isRookie: true },
    ],
    live: {
      atRung: 0,
      pricedFrom: "Base",
      sold: [
        ...[65, 49.12, 62.5, 57.5, 67, 58, 61, 55, 63, 59].map((price, index) => ({
          title: `2025 Panini Prizm Jaxson Dart Silver Prizm #332 RC Giants${index % 2 ? " Rookie" : ""}`,
          price,
          soldAt: index < 4 ? "2026-11-12" : "2026-11-11",
        })),
        { title: "2025 Panini Prizm Jaxson Dart #332 RC Rookie Giants", price: 9, soldAt: "2026-11-10" },
        { title: "2025 Prizm Jaxson Dart Rookie #332 base", price: 8, soldAt: "2026-11-08" },
        { title: "Jaxson Dart 2025 Panini Prizm RC #332", price: 10, soldAt: "2026-11-05" },
      ],
    },
    truth: { player: "Jaxson Dart", year: "2025", set: "Panini Prizm", number: "332", parallel: "" },
  },
  {
    name: "Dart, Prizm #332 raw base, a PSA 10 at $140, a lot at $0.60, a Silver",
    front: ["PRIZM", "JAXSON DART", "GIANTS", "QB", "RC"],
    back: ["JAXSON DART", "#332", "© 2025 PANINI AMERICA, INC."],
    rows: [
      { id: "dart-prizm", playerName: "Jaxson Dart", yearLabel: "2025", setBrand: "Panini Prizm", cardNumber: "332", sport: "Football", parallel: "Base", isRookie: true },
    ],
    live: {
      atRung: 0,
      pricedFrom: "Base",
      sold: [
        { title: "2025 Panini Prizm Jaxson Dart #332 RC PSA 10 Gem Mint", price: 140, soldAt: "2026-11-12" },
        { title: "2025 Panini Prizm Jaxson Dart #332 RC lot of 3", price: 0.6, soldAt: "2026-11-12" },
        { title: "2025 Panini Prizm Jaxson Dart Silver Prizm #332 RC", price: 12, soldAt: "2026-11-11" },
        { title: "2025 Panini Prizm Jaxson Dart #332 RC Rookie", price: 2.8, soldAt: "2026-11-12" },
        { title: "2025 Prizm Jaxson Dart Rookie #332 Giants", price: 3.1, soldAt: "2026-11-09" },
        { title: "Jaxson Dart 2025 Panini Prizm RC #332", price: 2.5, soldAt: "2026-11-06" },
      ],
    },
    truth: { player: "Jaxson Dart", year: "2025", set: "Panini Prizm", number: "332", parallel: "" },
  },
  {
    name: "Dart, Mosaic #362 base (unnumbered), a Silver majority",
    front: ["MOSAIC", "JAXSON DART", "GIANTS", "RC"],
    back: ["JAXSON DART", "362"],
    rows: [
      { id: "dart-mosaic", playerName: "Jaxson Dart", yearLabel: "2025", setBrand: "Panini Mosaic", cardNumber: "362", sport: "Football", parallel: "Base", isRookie: true },
    ],
    live: {
      atRung: 0,
      pricedFrom: "Base",
      sold: [
        { title: "2025 Panini Mosaic Jaxson Dart Silver Mosaic #362 RC", price: 30, soldAt: "2026-11-10" },
        { title: "2025 Panini Mosaic Jaxson Dart Silver #362 Rookie", price: 32, soldAt: "2026-11-08" },
        { title: "Jaxson Dart 2025 Mosaic Silver Prizm #362 RC Giants", price: 35, soldAt: "2026-11-06" },
        { title: "2025 Panini Mosaic Jaxson Dart #362 RC Giants", price: 6, soldAt: "2026-11-09" },
        { title: "2025 Mosaic Jaxson Dart Rookie #362", price: 7, soldAt: "2026-11-04" },
      ],
    },
    truth: { player: "Jaxson Dart", year: "2025", set: "Panini Mosaic", number: "362", parallel: "" },
  },
  {
    name: "Dart, logo-only Mosaic, saved sales",
    front: ["JAXSON DART", "GIANTS", "QB", "RC", "121/199"],
    back: null,
    rows: [
      { id: "dart-prizm", playerName: "Jaxson Dart", yearLabel: "2025", setBrand: "Panini Prizm", cardNumber: "332", sport: "Football", parallel: "Base", isRookie: true },
    ],
    titles: [
      { title: "Jaxson Dart /199 Rookie 2025 Panini Mosaic - Orange Prizm #362 RC Giants", price: 45, soldAt: "2026-08-05" },
      { title: "2025 Panini Mosaic Jaxson Dart Orange Prizm 88/199 #362 Rookie", price: 52, soldAt: "2026-08-20" },
    ],
    truth: { player: "Jaxson Dart", year: "2025", set: "Panini Mosaic", number: "362", parallel: "Orange", run: 199 },
  },
  {
    name: "Dart, logo-only Mosaic, cold cache",
    front: ["JAXSON DART", "GIANTS", "QB", "RC", "121/199"],
    back: null,
    live: {
      atRung: 0,
      sold: [
        { title: "Jaxson Dart /199 Rookie 2025 Panini Mosaic - Orange Prizm #362 RC Giants", price: 45, soldAt: "2026-08-05" },
        { title: "2025 Panini Mosaic Jaxson Dart Orange Prizm 88/199 #362 Rookie", price: 52, soldAt: "2026-08-20" },
        { title: "2025 Panini Prizm Jaxson Dart Blue /199 #332 RC", price: 60, soldAt: "2026-08-22" },
        { title: "Jaxson Dart 2025 Panini Mosaic Orange /199 #362 PSA 10", price: 140, soldAt: "2026-08-21", graded: { grader: "PSA", grade: "10" } },
      ],
    },
    truth: { player: "Jaxson Dart", year: "2025", set: "Panini Mosaic", number: "362", parallel: "Orange", run: 199 },
  },
  {
    name: "Edgecombe, Topps Chrome Instinct /99",
    front: ["VJ EDGECOMBE", "ROOKIE", "INSTINCT", "28/99", "TOPPS CHROME"],
    back: null,
    titles: [
      { title: "2025-26 Topps Chrome VJ Edgecombe Instinct Green Refractor /99 #INS-7 RC 76ers", price: 120, soldAt: "2026-10-30" },
      { title: "VJ Edgecombe 2025-26 Topps Chrome Instinct Green 61/99 Rookie #INS-7", price: 110, soldAt: "2026-10-12" },
    ],
    truth: { player: "VJ Edgecombe", year: "2025-26", set: "Topps Chrome", number: "INS-7", parallel: "Instinct Green", run: 99 },
  },
  {
    name: "Brown, Topps Now front",
    front: ["TOPPS NOW", "JAYLEN BROWN", "CELTICS"],
    back: null,
    live: {
      atRung: 0,
      sold: [
        { title: "2024 Topps Now Jaylen Brown #NBA-12 Finals MVP Celtics", price: 14, soldAt: "2026-06-20" },
        { title: "Jaylen Brown 2024 Topps Now NBA-12 Finals MVP", price: 12, soldAt: "2026-06-25" },
        { title: "2024 Topps Now Jayson Tatum #NBA-11 Finals Celtics", price: 9, soldAt: "2026-06-21" },
      ],
    },
    truth: { player: "Jaylen Brown", year: "2024-25", set: "Topps Now", number: "NBA-12", parallel: "" },
  },
  {
    name: "McCarthy, Optic Preview Pink, saved sales",
    front: ["J.J. MCCARTHY", "VIKINGS", "RATED ROOKIE"],
    back: ["#303", "J.J. MCCARTHY", "QUARTERBACK", "© 2024 Panini America, Inc."],
    titles: [
      { title: "2024 Panini Donruss Optic Preview Pink J.J. McCarthy #303 RC Vikings", price: 22, soldAt: "2026-11-02" },
      { title: "J.J. McCarthy 2024 Donruss Optic Preview Pink #303 Rated Rookie", price: 19, soldAt: "2026-10-25" },
    ],
    truth: { player: "J.J. McCarthy", year: "2024", set: "Panini Donruss", number: "303", parallel: "Optic Preview Pink" },
  },
  {
    // TestFlight 1.1.1 (7): the front prints ROOKIE CODE in big letters; the back's RC-3 is lost in
    // the falling binary digits ("0110" is art, never card #110). The scan showed 2026-27 Topps with
    // no #, "#MEM" and "#TB-18", and priced it as Base from 31 sales of his other cards.
    name: "Boozer, Rookie Code RC-3: ROOKIE CODE on the front, RC-3 lost in the binary art",
    front: ["01", "ROOKIE CODE", "10", "o 3", "CAMERON BOOZER"],
    back: ["0110", "0 0", "04", "CAMERON BOOZER", "MEMPHIS", "MEM", "FORWARD", "Cameron, who scores through contact", BOOZER_LEGAL],
    checklist: [TOPPS_2026_27_BOOZER],
    live: BOOZER_RC3_LIVE,
    truth: BOOZER_RC3,
  },
  {
    name: "Boozer, Rookie Code RC-3: ROOKIE and CODE on lines of their own, no code on the back",
    front: ["ROOKIE", "CODE", "CAMERON BOOZER"],
    back: ["CAMERON BOOZER", "MEMPHIS GRIZZLIES", BOOZER_LEGAL],
    checklist: [TOPPS_2026_27_BOOZER],
    live: BOOZER_RC3_LIVE,
    truth: BOOZER_RC3,
  },
  {
    name: "Boozer, Rookie Code RC-3: the code read off the back amid the digits",
    front: ["CODE", "CAMERON BOOZER"],
    back: ["0", "1 RC-3 0", "0110", "CAMERON BOOZER", "MEMPHIS", BOOZER_LEGAL],
    checklist: [TOPPS_2026_27_BOOZER],
    live: BOOZER_RC3_LIVE,
    truth: BOOZER_RC3,
  },
  // The Nov 18 device miss: 2026-27 Topps #257 Darryn Peterson RC (docs: the PR for this fix). The
  // front prints the team code beside the nameplate, so Vision gives one line, "DARRYN PETERSON
  // UTA", and the back's draft line prints "#1". Lines modeled on the collector's photos.
  { name: "Peterson, 2026-27 Topps #257: UTA glued to the nameplate, the whole back", front: PETERSON_FRONT_GLUED, back: PETERSON_BACK, truth: PETERSON },
  { name: "Peterson, 2026-27 Topps #257: UTA glued to the nameplate, a sideways back (only the # and the ©)", front: PETERSON_FRONT_GLUED, back: PETERSON_BACK_SIDEWAYS, truth: PETERSON },
  { name: "Peterson, 2026-27 Topps #257: UTA glued to the nameplate, front only", front: PETERSON_FRONT_GLUED, back: null, truth: PETERSON },
  { name: "Peterson, 2026-27 Topps #257: UTA on a line of its own, the whole back", front: PETERSON_FRONT_LINES, back: PETERSON_BACK, truth: PETERSON },
  { name: "Peterson, 2026-27 Topps #257: UTA on a line of its own, a sideways back (only the # and the ©)", front: PETERSON_FRONT_LINES, back: PETERSON_BACK_SIDEWAYS, truth: PETERSON },
  { name: "Peterson, 2026-27 Topps #257: UTA on a line of its own, front only", front: PETERSON_FRONT_LINES, back: null, truth: PETERSON },
  { name: "Peterson Shimmer, the device's lines: a sideways back read cell by cell (six bare numbers)", front: PETERSON_DEVICE_FRONT, back: PETERSON_DEVICE_BACK, truth: PETERSON_SHIMMER },
  { name: "Peterson Shimmer, the device's lines: the same back without the 670", front: PETERSON_DEVICE_FRONT, back: PETERSON_DEVICE_BACK.filter((line) => line !== "670"), truth: PETERSON_SHIMMER },
  { name: "Peterson Shimmer, the device's lines: saved titles for Hardwood Stars \"#17\", Levitation and the card", front: PETERSON_DEVICE_FRONT, back: PETERSON_DEVICE_BACK, titles: PETERSON_DEVICE_TITLES, checklist: [TOPPS_2026_27_PETERSON], truth: PETERSON_SHIMMER },
];
