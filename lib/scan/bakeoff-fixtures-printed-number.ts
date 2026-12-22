import type { BakeoffCase } from "./bakeoff-fixtures";

/**
 * The printed-number set: a card # the back prints, in a shape the scanner used to leave open. Typed
 * lines, no photos, in the shapes real scans came back in. "With the checklist" reads the store's own
 * files. The traps print the same kinds of lines and must keep the number open.
 */

const PRIZM_26 = "2026 PANINI - PRIZM BASEBALL";
const SELECT_26 = "2025-26 PANINI - SELECT BASKETBALL";
const TOPPS_26 = "®, TM, & © 2026 The Topps Company, Inc. All rights reserved.";

const WILLITS = { sport: "Baseball", player: "Eli Willits", year: "2026", set: "Panini Prizm", parallel: "" } as const;
const NABERS = { sport: "Football", player: "Malik Nabers", year: "2024", set: "Topps Chrome", parallel: "" } as const;
const WARREN = { sport: "Football", player: "Tyler Warren", year: "2025", set: "Prizm Draft Picks", parallel: "" } as const;
const OKPARA = { sport: "Basketball", player: "Felix Okpara", year: "2026-27", set: "Topps", parallel: "" } as const;
const BRAZILE = { sport: "Basketball", player: "Trevon Brazile", year: "2026-27", set: "Topps", parallel: "" } as const;
const PETTIFORD = { sport: "Basketball", player: "Tahaad Pettiford", year: "2025-26", set: "Panini Select", parallel: "" } as const;
const QUEEN = { sport: "Basketball", player: "Derik Queen", year: "2025-26", set: "Panini Flawless", parallel: "" } as const;

const BRAZILE_TABLE = ["Career", "25-26", "COLLEGE RECORD", "290", "ARKANSAS", "Team", "36", "FG%", ".528", "TREVON BRAZILE", "DENVER NUGGETS"];

export const PRINTED_NUMBER_CASES: BakeoffCase[] = [
  { name: "Printed #: No. SS-EW, a code that starts like shortstop", front: ["ELI WILLITS"], back: ["No. SS-EW", "PRIZM", "PANINI", "ELI WILLITS", "WASHINGTON", "110/199", PRIZM_26], truth: { ...WILLITS, number: "SS-EW", run: 199 } },
  { name: "Printed #: RRA-MNA, two letters for his last name", front: ["ROOKIE", "TOPPS CERTIFIED AUTOGI", "chrome", "MALIK NABERS"], back: ["MALIK", "RRA-MNA", "NABERS", "CHROME ALL-ETCH", "AUTOGRAPH CARD", "ROOKIE RUSH", "from 2024 Topps", "Chrome Football"], truth: { ...NABERS, number: "RRA-MNA", auto: true } },
  { name: "Printed #: SSS-TWN, a code the checklist files under a plain number", front: ["SATURDAY", "STAR"], back: ["SSS-TWN", "SATURDAY", "STAR", "TYLER WARREN", "TIGHT END", "PRIZM", "08/50", "2025 PANINI - PRIZM DRAFT PICKS"], truth: { ...WARREN, number: "SSS-TWN", run: 50 } },
  { name: "Printed #: 81BK-F0, the letter O read as a zero", front: ["washington", "dc", "FELIX", "OKPARA", "WIZARDS", "09/25"], back: ["81BK-F0", "YEAR School", "COLLEGE RECORD", "FELIX OKPARA", "143", ".597", TOPPS_26], truth: { ...OKPARA, number: "81BK-FO", run: 25 } },
  { name: "Printed #: 290, the whole back read twice over", front: ["DEN", "DENVER", "TREVON BRAZILE", "NUGGETS"], back: [...BRAZILE_TABLE, ...BRAZILE_TABLE, TOPPS_26], truth: { ...BRAZILE, number: "290" } },
  { name: "Printed level: COURTSIDE, its first letters unread", front: ["SELECT", "TAHAAD PETTIFORD"], back: ["PRIZM", "RTSIDE", "SELECT", "TAHAAD PETTIFORD", SELECT_26], truth: { ...PETTIFORD, number: "266" } },
  { name: "Printed level: PREMIER LEVEL", front: ["SELECT", "TAHAAD PETTIFORD"], back: ["PRIZM", "PREMIER LEVEL", "SELECT", "TAHAAD PETTIFORD", SELECT_26], truth: { ...PETTIFORD, number: "172" } },
];

/** Nothing here proves a card #: it stays open, and the player, the year and the set don't move. */
export const PRINTED_NUMBER_TRAPS: BakeoffCase[] = [
  { name: "Number trap: a code the checklist gives to someone else", front: ["MALIK NABERS", "GIANTS"], back: ["RRA-BB", "MALIK NABERS", "2024 TOPPS CHROME FOOTBALL"], truth: { ...NABERS, number: "" } },
  { name: "Number trap: FA-DKQ, a set with no checklist to say it was read right", front: ["02/25", "DERIK QUEEN", "NEW ORLEANS"], back: ["FA-DKQ", "DERIK QUEEN", "NEW ORLEANS", "PANINI", "2025-26 PANINI - FLAWLESS BASKETBALL"], truth: { ...QUEEN, number: "", run: 25 } },
  { name: "Number trap: DIE-CUT is not a code for Cedric Tillman", front: ["CEDRIC TILLMAN", "BROWNS"], back: ["DIE-CUT", "CEDRIC TILLMAN", "2025 PANINI - FLAWLESS FOOTBALL"], truth: { sport: "Football", player: "Cedric Tillman", year: "2025", set: "Panini Flawless", number: "", parallel: "" } },
  { name: "Number trap: a letter code with someone else's initials", front: ["DERIK QUEEN", "PELICANS"], back: ["FA-VWB", "DERIK QUEEN", "2025-26 PANINI - FLAWLESS BASKETBALL"], truth: { ...QUEEN, number: "" } },
  { name: "Number trap: a letter code in the middle of the back", front: ["DERIK QUEEN", "PELICANS"], back: ["DERIK QUEEN", "NEW ORLEANS", "PANINI", "NCAA-DKQ", "CERTIFICATE", "OF", "2025-26 PANINI - FLAWLESS BASKETBALL"], truth: { ...QUEEN, number: "" } },
  { name: "Number trap: RBA-MNA, his RRA-MNA with a letter misread", front: ["MALIK NABERS", "GIANTS", "12/50"], back: ["RBA-MNA", "MALIK NABERS", "2024 TOPPS CHROME FOOTBALL"], truth: { ...NABERS, number: "", run: 50 } },
  { name: "Number trap: MRA-AJX, his MRA-AJ2 misread, a set only the product line names", front: ["AARON JUDGE", "YANKEES", "12/50"], back: ["MRA-AJX", "AARON JUDGE", "2026 TOPPS TRIBUTE BASEBALL"], truth: { sport: "Baseball", player: "Aaron Judge", year: "2026", set: "Topps Tribute", number: "", parallel: "", run: 50 } },
  { name: "Number trap: PAC-TEN is where Tari Eason played", front: ["TARI EASON", "ROCKETS", "12/50"], back: ["PAC-TEN", "TARI EASON", "2025-26 PANINI - FLAWLESS BASKETBALL"], truth: { sport: "Basketball", player: "Tari Eason", year: "2025-26", set: "Panini Flawless", number: "", parallel: "", run: 50 } },
  { name: "Number trap: two stat tables on one back", front: ["JAMES HARDEN", "ROCKETS"], back: ["REGULAR SEASON", "257", "332", "10", "TEAM TOTALS", "345", "REGULAR SEASON", "257", "183", "12", "TEAM TOTALS", "345", "JAMES HARDEN", "2019-20 PANINI - CHRONICLES BASKETBALL"], truth: { sport: "Basketball", player: "James Harden", year: "2019-20", set: "Panini Chronicles", number: "", parallel: "" } },
  { name: "Level trap: DIAMOND ACTION SIGNATURES split over three lines", front: ["SELECT", "CHARLIE CONDON"], back: ["DIAMOND", "ACTION", "SIGNATURES", "CHARLIE CONDON", "2025 PANINI - SELECT BASEBALL"], truth: { sport: "Baseball", player: "Charlie Condon", year: "2025", set: "Panini Select", number: "", parallel: "" } },
  { name: "Number trap: SS-2B is where he plays", front: ["ELI WILLITS"], back: ["SS-2B", "PRIZM", "ELI WILLITS", PRIZM_26], truth: { ...WILLITS, number: "" } },
  { name: "Number trap: a stat printed twice in a table read once", front: ["DENVER", "TREVON BRAZILE", "NUGGETS"], back: ["Career", "25-26", "COLLEGE RECORD", "290", "290", "ARKANSAS", "130", "130", "36", "36", "12", "TREVON BRAZILE", TOPPS_26], truth: { ...BRAZILE, number: "" } },
  { name: "Level trap: two levels printed", front: ["SELECT", "TAHAAD PETTIFORD"], back: ["COURTSIDE", "CONCOURSE", "SELECT", "TAHAAD PETTIFORD", SELECT_26], truth: { ...PETTIFORD, number: "" } },
  { name: "Level trap: courtside in the bio", front: ["SELECT", "TAHAAD PETTIFORD"], back: ["SELECT", "TAHAAD PETTIFORD", "fans sitting courtside saw", SELECT_26], truth: { ...PETTIFORD, number: "" } },
  { name: "Level trap: SIDE is too little of COURTSIDE", front: ["SELECT", "TAHAAD PETTIFORD"], back: ["SIDE", "SELECT", "TAHAAD PETTIFORD", SELECT_26], truth: { ...PETTIFORD, number: "" } },
];

export const PRINTED_NUMBER_BAKEOFF_CASES: BakeoffCase[] = [...PRINTED_NUMBER_CASES, ...PRINTED_NUMBER_TRAPS];
