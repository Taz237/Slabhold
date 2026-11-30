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
