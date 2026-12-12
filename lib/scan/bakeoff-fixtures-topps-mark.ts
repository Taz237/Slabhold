import { checklistProductFrom } from "@/lib/cards/checklist-import";
import type { ChecklistProduct } from "@/lib/cards/checklists";
import type { BakeoffCase } from "./bakeoff-fixtures";
import type { SoldTitle } from "./match";

/**
 * The Topps-mark set: three live 2026-27 Topps basketball scans (Nov 30) whose year and set never
 * read, so the checklist was never asked and sold titles of the player's OTHER cards filled the
 * card #. The lines are the phone's own, as reported; the bio lines are shortened.
 *
 *   1. Philon base #277 Gold /50: the © line garbled, only a Topps mark and a "25-26" stat row.
 *   2. A Philon insert numbered /99: no card # read at all. He has 20 cards in the set.
 *   3. LeBron Gold /2026: a garbled licence line, and "1622" alone on the last line. A run that
 *      is the year is base-only on flagship Topps, so the card is his base #57.
 *
 * Every row below is copied from the store's own 2026-27 Topps checklist, and
 * topps-mark-back.test.ts checks the store still has them.
 */

type Cards = [number: string, player: string, team: string][];

const PHILON = "Labaron Philon Jr.";
const LEBRON = "LeBron James";
const SIXERS = "Philadelphia 76ers";
const LAKERS = "Los Angeles Lakers";

function checklist(sections: Record<string, Cards>): ChecklistProduct {
  return checklistProductFrom(
    { sport: "Basketball", yearLabel: "2026-27", product: "Topps", source: "bake-off fixture", read: "2026-11-30" },
    Object.entries(sections).map(([name, cards]) => ({ name, cards: cards.map(([number, player, team]) => ({ number, player, team })) })),
  );
}

/** 2026-27 Topps Basketball: Philon's and LeBron's rows, and the neighbours a slip could land on. */
export const TOPPS_BK_26 = checklist({
  Base: [
    ["22", "Naji Marshall", "Dallas Mavericks"],
    ["57", LEBRON, LAKERS],
    ["277", PHILON, SIXERS],
  ],
  "1981-82 Topps": [
    ["81BK-LJ", LEBRON, LAKERS],
    ["81BK-LP", PHILON, SIXERS],
  ],
  "All Kings": [
    ["AK-4", LEBRON, LAKERS],
    ["AK-26", LEBRON, LAKERS],
  ],
  "Class of 26": [["C26-19", PHILON, SIXERS]],
  "Crafted Excellence": [["EX-22", PHILON, SIXERS]],
  "Hardwood Stars": [["HS-6", LEBRON, LAKERS]],
  "Limited Stock": [["LL-47", PHILON, SIXERS]],
  "New School": [["NS-22", PHILON, SIXERS]],
  "No Limit": [["NL-22", PHILON, SIXERS]],
  "Rookie Code": [["RC-22", PHILON, SIXERS]],
  "The Flagship Collection": [
    ["27", LEBRON, LAKERS],
    ["82", PHILON, SIXERS],
  ],
  "The Journey": [["TJ-22", PHILON, SIXERS]],
  "Level Up Signatures": [["LU-LP", PHILON, SIXERS]],
});

const sold = (title: string, price: number): SoldTitle => ({ title, price, soldAt: "2026-11-28" });

/** What sold for Philon that week: his inserts (all "-22"), sellers dropping the prefix, and no base #277. */
export const PHILON_OTHER_TITLES: SoldTitle[] = [
  sold("2026-27 Topps Labaron Philon Jr. No Limit #NL-22 Green Rainbow /99 RC 76ers", 24),
  sold("2026-27 Topps Basketball Labaron Philon Jr No Limit #NL-22 Green Rainbow /99 Rookie", 21),
  sold("2026-27 Topps Labaron Philon Jr. New School #NS-22 Rookie RC", 4),
  sold("2026-27 Topps Labaron Philon Jr. Rookie Code #RC-22 76ers", 5),
  sold("2026-27 Topps Labaron Philon Jr. Crafted Excellence #EX-22", 6),
  sold("2026-27 Topps Labaron Philon Jr. The Journey #TJ-22 RC", 3),
  sold("2026-27 Topps Labaron Philon Jr #22 Gold /50 Rookie RC 76ers", 38),
  sold("2026-27 Topps Labaron Philon Jr. #22 Gold /50 SSP", 41),
];

const PHILON_TRUTH = { sport: "Basketball", player: PHILON, year: "2026-27", set: "Topps" } as const;

export const TOPPS_MARK_BAKEOFF_CASES: BakeoffCase[] = [
  {
    name: "Topps mark: Philon base #277 Gold /50, the © line garbled, a 25-26 stat row",
    front: ["LABARON PHILON JR.", "50/50"],
    back: ["Career", "25-26", "277", "50/50", "XM @TOPPS", "OPPS", "the 2025/26 Sweet 16 with a 22-point night against the Big Ten champs.", "22.0", "PTS/G"],
    titles: PHILON_OTHER_TITLES,
    checklist: [TOPPS_BK_26],
    // The store calls the base Gold /50 "Gold Rainbow"; three golds share that run, so the parallel is right or open.
    truth: { ...PHILON_TRUTH, number: "277", parallel: "Gold Rainbow", parallelAlso: ["Gold"], run: 50 },
  },
  {
    name: "Topps mark: Philon insert 16/99, no card # read, sold titles of his other cards",
    front: ["16/99", "20", "Lepps", "IARARON PHILON JR."],
    back: [
      "LABARON PHILON JR.",
      "PHILADELPHIA 76ERS",
      "COLLEGE: ALABAMA",
      "DRAFTED: 76ERS 1ST ROUND 2026",
      "(22ND OVERALL)",
      "Philon gave Alabama a steady hand at the point for two seasons before the 76ers called his name.",
      "®, TM & © 2026 The Topps Company, Inc. All rights reserved.",
    ],
    titles: PHILON_OTHER_TITLES,
    checklist: [TOPPS_BK_26],
    // Which of his cards it is was never read: the # and the parallel must stay open.
    truth: { ...PHILON_TRUTH, number: "", parallel: "", run: 99 },
  },
  {
    name: "Topps mark: LeBron Gold 0295/2026, a garbled licence line and a bare 1622",
    front: ["LepPS →", "LOS ANGELES LAKERS", "LEBRON JAMES"],
    back: [
      "24-25 LAKERS 70 24.4 7.8 8.2",
      "CAREER 1562 27.0 7.5 7.4",
      "Xa @TOPPS",
      "0295/2026",
      "Lopps",
      "James became the first player in league history to reach 50,000 combined points.",
      "OFFICIALLY LICENSEO PROOUCT OF THE NATIONAL BASKETBALL",
      "1622",
    ],
    checklist: [TOPPS_BK_26],
    truth: { sport: "Basketball", player: LEBRON, year: "2026-27", set: "Topps", number: "57", parallel: "Gold", run: 2026 },
  },
];


/**
 * The Dec 11 miss: Philon's base #277 in black, 50/50 (a Target Black Friday exclusive). The back
 * showed 277, the Topps logo and 50/50, and the scan came back "2026-27 #1" with no set, with
 * "2026-27 Hoops" offered under it. The phone's own lines were not kept, so these are modeled
 * reads of that back (as the Topps-hoops and plain-Topps backs are): a rookie's vitals print where
 * he was drafted as "#1, 2026" (round 1), and that "#1" was read as the card # ahead of the bare
 * 277 whenever the word DRAFTED was not on the same line. With a "#" on it the checklist was not
 * allowed to overrule it, so no set was named and the saved Hoops titles were all that had one.
 *
 * Black /50 is not on our 2026-27 Topps list (its /50s are five golds), so the parallel must stay
 * open: asked, never a gold.
 */
const PHILON_FRONT = ["LABARON PHILON JR.", "PHILADELPHIA 76ERS", "RC"];
const PHILON_VITALS = ["LABARON PHILON JR.", "PHILADELPHIA 76ERS | GUARD", "HT: 6'4\" WT: 177"];
const PHILON_STATS = "25-26 ALABAMA 33 22.0 3.5 5.0";
const TOPPS_LEGAL_2026 = "®, TM & © 2026 The Topps Company, Inc. All rights reserved.";

/** What sold for him that week in Hoops (a Topps product since 2025-26), none with a card #, beside his Topps inserts. */
export const PHILON_HOOPS_TITLES: SoldTitle[] = [
  sold("2026-27 Topps Hoops Labaron Philon Jr. Black /50 RC 76ers", 20),
  sold("2026-27 Hoops Labaron Philon Jr Rookie Gold /50", 18),
  sold("2026-27 NBA Hoops Labaron Philon Jr. RC /50 Philadelphia 76ers", 16),
  ...PHILON_OTHER_TITLES,
];

/** The black /50 is very likely "Blackout Flash Drop" (SOURCES.md): not on our list until a listed source gives its print run. */
const BLACK_50_TRUTH = { ...PHILON_TRUTH, number: "277", parallel: "Black", parallelAlso: ["Blackout Flash Drop"], run: 50 };

/**
 * The back of the card itself, as the collector read it off their own blurry photo (not the
 * phone's lines, which were not kept): the 277 on its own, and where he was drafted on ONE line
 * with ACQUIRED after it. The reader breaks that line up, so the split, garbled and cut-off reads
 * above and below stay.
 */
const PHILON_REAL_DRAFTED = "DRAFTED: 76ERS #1, 2026 ACQUIRED: VIA DRAFT";
const philonRealBack = (drafted: string[]): string[] => [
  "277",
  "LABARON PHILON JR.",
  "PHILADELPHIA 76ERS",
  "HT: 6'4\" WT: 177",
  ...drafted,
  "BORN: 11-28-05, MOBILE, AL",
  "COLLEGE RECORD: ALABAMA, 33 games, FG% .501",
  "Labaron turned heads by tying his career-high with 35 points against Michigan in the 2025/26 Sweet 16.",
  "TOPPS",
  "© 2026 The Topps Company, Inc.",
  "50/50",
];

export const DRAFT_PICK_BAKEOFF_CASES: BakeoffCase[] = [
  {
    name: "Draft pick: Philon #277 black 50/50, DRAFTED: on one line and \"76ERS #1, 2026\" on the next",
    front: [...PHILON_FRONT, "50/50"],
    back: ["277", ...PHILON_VITALS, "DRAFTED:", "76ERS #1, 2026", "50/50", PHILON_STATS, TOPPS_LEGAL_2026],
    titles: PHILON_HOOPS_TITLES,
    checklist: [TOPPS_BK_26],
    truth: BLACK_50_TRUTH,
  },
  {
    name: "Draft pick: Philon #277 black 50/50, the word DRAFTED garbled",
    front: [...PHILON_FRONT, "50/50"],
    back: ["277", ...PHILON_VITALS, "ORAFTED: 76ERS #1, 2026", "50/50", PHILON_STATS, TOPPS_LEGAL_2026],
    titles: PHILON_HOOPS_TITLES,
    checklist: [TOPPS_BK_26],
    truth: BLACK_50_TRUTH,
  },
  {
    name: "Draft pick: Philon #277 black 50/50, \"76ERS #1\" with its year cut off, only the Topps logo read",
    front: ["LABARON PHILON JR.", "50/50"],
    back: ["Career", "25-26", "277", "50/50", "76ERS #1", "XM @TOPPS", "OPPS", "22.0", "PTS/G"],
    titles: PHILON_HOOPS_TITLES,
    checklist: [TOPPS_BK_26],
    truth: BLACK_50_TRUTH,
  },
  {
    name: "Draft pick: Philon black 50/50, the 277 not read at all and \"76ERS #1\" with its year cut off",
    front: [...PHILON_FRONT, "50/50"],
    back: [...PHILON_VITALS, "DRAFTED:", "76ERS #1", "50/50", PHILON_STATS, TOPPS_LEGAL_2026],
    titles: PHILON_HOOPS_TITLES,
    checklist: [TOPPS_BK_26],
    // #1 is not his card and 277 never read: the # stays open, his cards to pick from.
    truth: { ...BLACK_50_TRUTH, number: "" },
  },
  {
    name: "Draft pick: Philon #277 black 50/50, the back as printed (DRAFTED: 76ERS #1, 2026 ACQUIRED: VIA DRAFT on one line)",
    front: [...PHILON_FRONT, "50/50"],
    back: philonRealBack([PHILON_REAL_DRAFTED]),
    titles: PHILON_HOOPS_TITLES,
    checklist: [TOPPS_BK_26],
    truth: BLACK_50_TRUTH,
  },
  {
    name: "Draft pick: Philon #277 black 50/50, the printed line split after the team (\"#1, 2026 ACQUIRED: VIA DRAFT\" on its own)",
    front: [...PHILON_FRONT, "50/50"],
    back: philonRealBack(["DRAFTED: 76ERS", "#1, 2026 ACQUIRED: VIA DRAFT"]),
    titles: PHILON_HOOPS_TITLES,
    checklist: [TOPPS_BK_26],
    truth: BLACK_50_TRUTH,
  },
  {
    name: "Draft pick: Philon #277 black 50/50, the printed line with DRAFTED garbled",
    front: [...PHILON_FRONT, "50/50"],
    back: philonRealBack(["ORAFTED: 76ERS #1, 2026 ACQUIRED: VIA DRAFT"]),
    titles: PHILON_HOOPS_TITLES,
    checklist: [TOPPS_BK_26],
    truth: BLACK_50_TRUTH,
  },
  {
    name: "Draft pick: Philon #277 black 50/50, the printed line cut off before DRAFTED (\"76ERS #1, 2026 ACQUIRED: VIA DRAFT\")",
    front: [...PHILON_FRONT, "50/50"],
    back: philonRealBack(["76ERS #1, 2026 ACQUIRED: VIA DRAFT"]),
    titles: PHILON_HOOPS_TITLES,
    checklist: [TOPPS_BK_26],
    truth: BLACK_50_TRUTH,
  },
];

/**
 * What a live sold search returns for the picked 2026-27 Topps No Limit #NL-22 Green Rainbow /99:
 * its two real sales ($24, $21) and the cheap titles of other cards that priced it wrong on the
 * device ($1.50 and $6.49). Only the first two are this card.
 */
export const PHILON_NL22_GREEN_RAINBOW_SALES: SoldTitle[] = PHILON_OTHER_TITLES.slice(0, 2);

export const PHILON_NL22_WRONG_TITLES: SoldTitle[] = [
  // The plain No Limit: no print run, no parallel.
  sold("2026-27 Topps Labaron Philon Jr. No Limit #NL-22 RC 76ers", 1.5),
  // Green /99 is its own parallel, not Green Rainbow.
  sold("2026-27 Topps Labaron Philon Jr. No Limit #NL-22 Green /99 76ers", 6.49),
  // Other greens at the same run.
  sold("2026-27 Topps Labaron Philon Jr. No Limit #NL-22 Lime Green /99", 5.25),
  sold("2026-27 Topps Labaron Philon Jr. No Limit #NL-22 Neon Green /99 RC", 5.75),
  sold("2026-27 Topps Labaron Philon Jr. No Limit #NL-22 Green Rainbow Foil /99", 7.5),
  // His base card and a seller's bare "#22", both naming a green /99.
  sold("2026-27 Topps Labaron Philon Jr. #277 Green Rainbow /99 RC", 9),
  sold("2026-27 Topps Labaron Philon Jr #22 Green Rainbow /99 Rookie", 8),
  // A code with no "#": NL-22 read as a bare 22 is still not #22, and 22 is not NL-22.
  sold("2026-27 Topps Labaron Philon Jr 22 Green Rainbow /99 76ers", 8.5),
  // Other inserts at the same "-22" code, one of them the same color and run.
  sold("2026-27 Topps Labaron Philon Jr. New School #NS-22 Green Rainbow /99", 4.5),
  sold("2026-27 Topps Labaron Philon Jr. New School #NS-22 Rookie RC", 4),
  sold("2026-27 Topps Labaron Philon Jr. Rookie Code #RC-22 76ers", 5),
  sold("2026-27 Topps Labaron Philon Jr #22 Gold /50 Rookie RC 76ers", 38),
  // The same card at another run, and unnumbered.
  sold("2026-27 Topps Labaron Philon Jr. No Limit #NL-22 Green Rainbow /50", 45),
  sold("2026-27 Topps Labaron Philon Jr. No Limit #NL-22 Green Rainbow RC", 2.5),
  // Junk.
  sold("2026-27 Topps Labaron Philon Jr. No Limit #NL-22 Green Rainbow /99 Lot of 3", 12),
  sold("2026-27 Topps No Limit Green Rainbow /99 You Pick Labaron Philon Jr #NL-22", 3),
];

/** The whole live list, wrong titles first so no test passes on order. */
export const PHILON_NL22_LIVE_TITLES: SoldTitle[] = [...PHILON_NL22_WRONG_TITLES, ...PHILON_NL22_GREEN_RAINBOW_SALES];
