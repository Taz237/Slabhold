import { checklistProductFrom } from "@/lib/cards/checklist-import";
import type { ChecklistProduct } from "@/lib/cards/checklists";
import type { BakeoffCase } from "./bakeoff-fixtures";

/**
 * The back-number set: scans whose checklist is in the store and didn't load, or loaded and
 * couldn't be used, before the matching fix. Each is a miss class from the scan_misses audit: a
 * back read cell by cell (a stat table), a front # that isn't the card's, a shaky name, no name at
 * all, and a product line that names a set we only list part of.
 *
 * Every player, year, set and card # is on the store's own checklist for that year and set
 * (lib/cards/data/checklists/), and bakeoff.test.ts checks that it still is. OCR lines are modeled
 * on how each card prints, not captured: no collector's card is here. The traps stay open.
 */

const PRIZM_25 = "2025 PANINI - PRIZM FOOTBALL";
const PANINI_25 = "© 2025 Panini America, Inc. Printed in the USA.";
const PANINI_24 = "© 2024 Panini America, Inc. Printed in the USA.";

const DART = { sport: "Football", player: "Jaxson Dart", year: "2025", set: "Panini Prizm", number: "332", parallel: "", run: null } as const;
const DANIELS = { sport: "Football", player: "Jayden Daniels", year: "2024", set: "Panini Prizm", number: "347", parallel: "", run: null } as const;
const CASTLE = { sport: "Basketball", player: "Stephon Castle", year: "2024-25", set: "Panini Prizm", number: "234", parallel: "", run: null } as const;
const WILLIAMS = { sport: "Football", player: "Caleb Williams", year: "2024", set: "Donruss Optic", number: "201", parallel: "", run: null } as const;

type Cards = [number: string, player: string, team: string][];

function checklist(sport: string, yearLabel: string, product: string, sections: Record<string, Cards>): ChecklistProduct {
  return checklistProductFrom(
    { sport, yearLabel, product, source: "bake-off fixture", read: "2026-11-29" },
    Object.entries(sections).map(([name, cards]) => ({ name, cards: cards.map(([number, player, team]) => ({ number, player, team })) })),
  );
}

/** 2025 Panini Prizm Football: rows copied from the checklist. #6 is the base card and a few of the inserts that reuse it. */
const PRIZM_FB_25 = checklist("Football", "2025", "Panini Prizm", {
  Base: [
    ["6", "Brock Bowers", "Las Vegas Raiders"],
    ["12", "DK Metcalf", "Pittsburgh Steelers"],
    ["332", "Jaxson Dart", "New York Giants"],
  ],
  Emergent: [["6", "Jaxson Dart", "New York Giants"]],
  "Color Blast": [["6", "Dillon Gabriel", "Cleveland Browns"]],
  "Prizm Break": [["6", "Drake Maye", "New England Patriots"]],
});
const PRIZM_FB_24 = checklist("Football", "2024", "Panini Prizm", {
  "Base Rookies": [["347", "Jayden Daniels", "Washington Commanders"]],
  // His Silver variation is #17, the same as a stat on the back: only the base card's number counts in a stat table.
  "Base Rookie Variations Prizms Silver": [["17", "Jayden Daniels", "Washington Commanders"]],
  "Color Blast": [["3", "Jayden Daniels", "Washington Commanders"]],
});
const PRIZM_BK_24 = checklist("Basketball", "2024-25", "Panini Prizm", { Base: [["234", "Stephon Castle", "San Antonio Spurs"]], Fireworks: [["13", "Stephon Castle", "San Antonio Spurs"]] });
const OPTIC_FB_24 = checklist("Football", "2024", "Donruss Optic", { "Base Rated Rookie": [["201", "Caleb Williams", "Chicago Bears"]], "Downtown!": [["21", "Caleb Williams", "Chicago Bears"]] });
/** 2024 Panini Donruss Football #201, as the checklist has it: another player. Donruss Elite must never read it. */
const DONRUSS_FB_24 = checklist("Football", "2024", "Panini Donruss", { Base: [["201", "Jared Goff", "Detroit Lions"]] });

export const BACK_BAKEOFF_CASES: BakeoffCase[] = [
  {
    name: "Back: 2025 Prizm Dart, a stat table read cell by cell around a bare 332",
    front: ["JAXSON DART", "GIANTS", "QB"],
    back: [PRIZM_25, "332", "JAXSON DART", "NEW YORK GIANTS", "12", "2805", "24", "9", PANINI_25],
    checklist: [PRIZM_FB_25],
    truth: DART,
  },
  {
    name: "Back: 2024 Prizm Daniels, © year only, a stat table and a bare 347",
    front: ["JAYDEN DANIELS", "COMMANDERS", "PRIZM"],
    back: ["347", "JAYDEN DANIELS", "WASHINGTON COMMANDERS", "17", "3568", "25", "9", "891", "6", PANINI_24],
    checklist: [PRIZM_FB_24],
    truth: DANIELS,
  },
  {
    name: "Back: 2024-25 Prizm Castle, a stat table and a bare 234",
    front: ["STEPHON CASTLE", "SPURS"],
    back: ["2024-25 PANINI - PRIZM BASKETBALL", "234", "STEPHON CASTLE", "SAN ANTONIO SPURS", "81", "14.7", "3.7", "4.1", "© 2025 Panini America, Inc. Printed in the USA."],
    checklist: [PRIZM_BK_24],
    truth: CASTLE,
  },
  {
    name: "Back: 2025 Prizm Dart, the front read #12 and the back a bare 332",
    front: ["JAXSON DART", "GIANTS", "#12"],
    back: [PRIZM_25, "332", PANINI_25],
    checklist: [PRIZM_FB_25],
    truth: DART,
  },
  {
    name: "Back: 2025 Prizm Dart, the name read JAXON DAAT, NO. 332",
    front: ["JAXON DAAT", "GIANTS"],
    back: [PRIZM_25, "NO. 332", PANINI_25],
    checklist: [PRIZM_FB_25],
    truth: DART,
  },
  {
    name: "Back: 2025 Prizm Dart, the name read JAXON DAAT, a bare 332",
    front: ["JAXON DAAT", "GIANTS"],
    back: [PRIZM_25, "332", PANINI_25],
    checklist: [PRIZM_FB_25],
    truth: DART,
  },
  {
    name: "Back: 2025 Prizm Dart, no name read, NEW YORK GIANTS and a bare 332",
    front: ["NEW YORK GIANTS"],
    back: [PRIZM_25, "332", "NEW YORK GIANTS", PANINI_25],
    checklist: [PRIZM_FB_25],
    truth: DART,
  },
  {
    name: "Back: 2024 Optic Williams, the line reads PANINI - DONRUSS OPTIC and a bare 201",
    front: ["CALEB WILLIAMS", "BEARS", "RATED ROOKIE"],
    back: ["2024 PANINI - DONRUSS OPTIC FOOTBALL", "201", "CALEB WILLIAMS", "CHICAGO BEARS", PANINI_24],
    checklist: [OPTIC_FB_24],
    truth: WILLIAMS,
  },
  {
    name: "Back trap: 2025 Prizm, no name, DALLAS COWBOYS and a bare 332 (Dart's number)",
    front: ["DALLAS COWBOYS"],
    back: [PRIZM_25, "332", "DALLAS COWBOYS", PANINI_25],
    checklist: [PRIZM_FB_25],
    truth: { sport: "Football", player: "", year: "2025", set: "Panini Prizm", number: "", parallel: "", run: null },
  },
  {
    name: "Back trap: 2025 Prizm NO. 6 (nineteen players share it), the name read BROK BOWRS",
    front: ["BROK BOWRS", "RAIDERS"],
    back: [PRIZM_25, "NO. 6", PANINI_25],
    checklist: [PRIZM_FB_25],
    truth: { sport: "Football", player: "", year: "2025", set: "Panini Prizm", number: "6", parallel: "", run: null },
  },
  {
    name: "Back trap: 2025 Prizm Dart, a stat table with only his Emergent number (6)",
    front: ["JAXSON DART", "GIANTS", "QB"],
    back: [PRIZM_25, "JAXSON DART", "6", "12", "2805", "24", PANINI_25],
    checklist: [PRIZM_FB_25],
    truth: { ...DART, number: "" },
  },
  {
    name: "Back trap: DONRUSS ELITE on the product line is never the Donruss checklist",
    front: ["CALEB WILLIAMS", "BEARS"],
    back: ["2024 PANINI - DONRUSS ELITE FOOTBALL", "NO. 201", "CALEB WILLIAMS", "CHICAGO BEARS", PANINI_24],
    checklist: [DONRUSS_FB_24],
    truth: { sport: "Football", player: "Caleb Williams", year: "2024", set: "Panini Donruss Elite", number: "201", parallel: "", run: null },
  },
];
