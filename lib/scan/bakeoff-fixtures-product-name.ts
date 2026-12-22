import type { BakeoffCase } from "./bakeoff-fixtures";

/**
 * The product-name set: a short set name must never hide the longer or different product the card's
 * own text names. Typed lines, no photos. The patterns are the shapes real scans came back in; each
 * read a wrong set before lib/scan/printed-product.ts. The look-alikes print the same words and
 * must not change. The pairs are the same problem in the other families of the checklist store.
 *
 * No case carries checklist rows: "with the checklist" reads the store's own files. A field the
 * typed lines can't settle (a year not printed beside the brand, a code only a checklist can place)
 * is right or open.
 */

const NABERS_BACK = ["MALIK", "RRA-MNA", "NABERS", "CHROME ALL-ETCH", "AUTOGRAPH CARD", "ROOKIE RUSH"];
const TRE_TITLE = ["RC", "ROUND 1", "PICK 6", "DRAFT SELECTIONS", "TRE JOHNSON III"];
const TRE_LOGOS = ["PRIZM", "SELECT", "'25", "'26", "TRE JOHNSON III", "WASHINGTON"];
const STATS = ["YEAR CLUB G AB R H", "2023 GUARDIANS 156 611 87 172", "MAJ. LEA. TOTALS 1400 5150 860 1450"];

const TRE = { sport: "Basketball", player: "Tre Johnson III", year: "2025-26", set: "Panini Select", number: "", parallel: "" } as const;
const NABERS = { sport: "Football", player: "Malik Nabers", year: "2024", set: "Topps Chrome", number: "RRA-MNA", parallel: "" } as const;
const RAMIREZ = { sport: "Baseball", player: "Jose Ramirez", year: "2026", set: "Topps Chrome", number: "127", parallel: "", run: 250 } as const;
/** The year is not scored: "2026" on a basketball product doesn't say which season, and the store has no Motif list to ask. It must stay open (printed-product.test.ts). */
const MOTIF = { sport: "Basketball", player: "Dylan Harper", set: "Topps Motif", number: "ADA-DHA", parallel: "" } as const;
const JUDGE = { sport: "Baseball", player: "Aaron Judge", parallel: "" } as const;
const SKENES = { sport: "Baseball", player: "Paul Skenes", parallel: "" } as const;
const MILLER = { sport: "Baseball", player: "Aidan Miller", year: "2024", parallel: "" } as const;
const WILLIAMS = { sport: "Football", player: "Caleb Williams", year: "2024", parallel: "" } as const;
const WARD = { sport: "Football", player: "Cam Ward", year: "2025", parallel: "" } as const;
const BEDARD = { sport: "Hockey", player: "Connor Bedard", parallel: "" } as const;
const TOPPS_26 = "© 2026 THE TOPPS COMPANY, INC. ALL RIGHTS RESERVED.";
const TOPPS_25 = "© 2025 THE TOPPS COMPANY, INC. ALL RIGHTS RESERVED.";
const TOPPS_24 = "© 2024 THE TOPPS COMPANY, INC. ALL RIGHTS RESERVED.";

/** The reported patterns. Every one was a wrong set. */
export const PRODUCT_NAME_PATTERNS: BakeoffCase[] = [
  {
    name: "Pattern: PRIZM over SELECT, McGonigle, the front logo read CELECT",
    front: ["CELECT", "KEVIN MCGONIGLE", "DETROIT"],
    back: ["No. 124", "PRIZM", "SELECT", "2025"],
    truth: { sport: "Baseball", player: "Kevin McGonigle", year: "2025", set: "Panini Select", number: "124", parallel: "" },
  },
  { name: "Pattern: PRIZM over SELECT, Tre Johnson III, DRAFT SELECTIONS on the front", front: TRE_TITLE, back: TRE_LOGOS, truth: TRE },
  { name: "Pattern: PRIZM over SELECT, Tre Johnson III, front and back swapped", front: TRE_LOGOS, back: TRE_TITLE, truth: TRE },
  { name: "Pattern: from 2024 Topps / Chrome Football, Nabers", front: ["TOPPS", "MALIK NABERS", "GIANTS"], back: [...NABERS_BACK, "from 2024 Topps", "Chrome Football"], truth: { ...NABERS, auto: true } },
  { name: "Pattern: TOPPS on the front, CHROME over 127 on the back, Ramirez", front: ["TOPPS", "JOSÉ RAMIREZ", "THIRD BASEMAN", "145/250"], back: [...STATS, "CHROME", "127", "TOPPS"], truth: RAMIREZ },
  { name: "Pattern: TOPPS over CHROME on the front, Ramirez", front: ["TOPPS", "CHROME", "JOSÉ RAMIREZ", "145/250"], back: [...STATS, "127", "TOPPS"], truth: RAMIREZ },
  { name: "Pattern: FROM 2026 TOPPS MOTIF BASKETBALL., Harper", front: ["TOPPS", "DYLAN HARPER", "SPURS"], back: ["ADA-DHA", "DRIP", "FROM 2026 TOPPS MOTIF BASKETBALL.", "AUTOGRAPH CARD"], truth: MOTIF },
  { name: "Pattern: FROM 2026 TOPPS MOTIF BASKETBALL. over the Topps legal line, no front logo", front: ["DYLAN HARPER", "SPURS"], back: ["DYLAN HARPER", "ADA-DHA", "DRIP", "FROM 2026 TOPPS MOTIF BASKETBALL.", "AUTOGRAPH CARD", TOPPS_26], truth: MOTIF },
];

/** The same words on cards that really are the short name, or already read their long one. */
export const PRODUCT_NAME_LOOKALIKES: BakeoffCase[] = [
  {
    name: "Look-alike: a real Panini Prizm, its product line whole",
    front: ["PRIZM", "TRE JOHNSON III", "WIZARDS"],
    back: ["2025-26 PANINI - PRIZM BASKETBALL", "NO. 6", "TRE JOHNSON III", "WASHINGTON WIZARDS", "© 2025 PANINI AMERICA, INC."],
    truth: { ...TRE, set: "Panini Prizm", number: "6" },
  },
  {
    name: "Look-alike: Panini Prizm, the word select in the bio",
    front: ["PRIZM", "TRE JOHNSON III"],
    back: ["PRIZM", "NO. 6", "TRE JOHNSON III", "WASHINGTON", "Johnson joined a select group of freshmen to average 19 points.", "He is one of a", "select few guards", "to do it."],
    truth: { ...TRE, set: "Panini Prizm", number: "6" },
  },
  {
    name: "Look-alike: Panini Prizm, DRAFT SELECTIONS and SIGNATURE SELECTIONS are not the Select logo",
    front: ["PRIZM", "TRE JOHNSON III", "WIZARDS", "DRAFT SELECTIONS"],
    back: ["PRIZM", "SIGNATURE SELECTIONS", "NO. 6", "TRE JOHNSON III", "WASHINGTON WIZARDS"],
    truth: { ...TRE, set: "Panini Prizm", number: "6" },
  },
  {
    name: "Look-alike: Prizm Draft Picks",
    front: ["PRIZM", "CAM WARD", "MIAMI"],
    back: ["2025 PANINI - PRIZM DRAFT PICKS FOOTBALL", "NO. 57", "CAM WARD", "MIAMI HURRICANES"],
    truth: { ...WARD, set: "Prizm Draft Picks", number: "57" },
  },
  {
    name: "Look-alike: flagship Topps, CHROME in the trademark line",
    front: ["TOPPS", "AARON JUDGE", "YANKEES"],
    back: ["300", "AARON JUDGE", TOPPS_25, "TOPPS AND TOPPS CHROME ARE REGISTERED TRADEMARKS OF THE TOPPS COMPANY, INC."],
    truth: { ...JUDGE, year: "2025", set: "Topps", number: "300" },
  },
  {
    name: "Look-alike: Topps Chrome Update",
    front: ["TOPPS CHROME", "PAUL SKENES", "PIRATES"],
    back: ["2024 TOPPS CHROME UPDATE SERIES BASEBALL", "USC88", "PAUL SKENES", TOPPS_24],
    truth: { ...SKENES, year: "2024", set: "Topps Chrome Update", number: "USC88" },
  },
  {
    name: "Look-alike: Bowman Chrome",
    front: ["BOWMAN CHROME", "AIDAN MILLER", "PHILLIES"],
    back: ["AIDAN MILLER", "BCP-213", "BOWMAN CHROME", TOPPS_24],
    truth: { ...MILLER, set: "Bowman Chrome", number: "BCP-213" },
  },
  {
    name: "Look-alike: a flagship Topps insert named STARS OF MLB CHROME",
    front: ["TOPPS", "AARON JUDGE", "STARS OF MLB CHROME"],
    back: ["STARS OF MLB CHROME", "AARON JUDGE", "FROM 2024 TOPPS SERIES 1 BASEBALL", TOPPS_24],
    truth: { ...JUDGE, year: "2024", set: "Topps Series 1", number: "" },
  },
  {
    name: "Look-alike: DONRUSS ELITE SERIES is an insert in Donruss",
    front: ["DONRUSS", "CALEB WILLIAMS", "BEARS"],
    back: ["DONRUSS ELITE SERIES", "2024 PANINI - DONRUSS FOOTBALL", "CALEB WILLIAMS"],
    truth: { ...WILLIAMS, set: "Panini Donruss", number: "" },
  },
];

/** The same problem in other families: the short name was wrong on every one. */
export const PRODUCT_NAME_PAIRS: BakeoffCase[] = [
  { name: "Pair: Donruss over Donruss Optic, the product line whole", front: ["DONRUSS", "CALEB WILLIAMS", "BEARS"], back: ["2024 PANINI - DONRUSS OPTIC FOOTBALL", "201", "CALEB WILLIAMS"], truth: { ...WILLIAMS, set: "Donruss Optic", number: "201" } },
  { name: "Pair: Donruss over Donruss Optic, OPTIC alone on the back", front: ["DONRUSS", "CALEB WILLIAMS", "RATED ROOKIE"], back: ["OPTIC", "NO. 201", "CALEB WILLIAMS"], truth: { ...WILLIAMS, set: "Donruss Optic", number: "201" } },
  { name: "Pair: Donruss over Donruss Elite, the line split", front: ["DONRUSS", "CALEB WILLIAMS", "BEARS"], back: ["2024 PANINI - DONRUSS", "ELITE FOOTBALL", "NO. 201", "CALEB WILLIAMS"], truth: { ...WILLIAMS, set: "Donruss Elite", number: "201" } },
  { name: "Pair: Donruss over Donruss Elite, ELITE alone", front: ["DONRUSS", "ELITE", "CALEB WILLIAMS"], back: ["NO. 201", "CALEB WILLIAMS"], truth: { ...WILLIAMS, set: "Donruss Elite", number: "201" } },
  { name: "Pair: Donruss Optic over Clearly Donruss", front: ["CLEARLY DONRUSS", "CALEB WILLIAMS", "BEARS"], back: ["2024 PANINI - CLEARLY DONRUSS FOOTBALL", "NO. 1", "CALEB WILLIAMS"], truth: { ...WILLIAMS, set: "Clearly Donruss", number: "1" } },
  { name: "Pair: Contenders over Contenders Optic, the line split", front: ["CONTENDERS", "CALEB WILLIAMS", "BEARS"], back: ["2024 PANINI - CONTENDERS", "OPTIC FOOTBALL", "NO. 16", "CALEB WILLIAMS"], truth: { ...WILLIAMS, set: "Panini Contenders Optic", number: "16" } },
  { name: "Pair: Contenders over Contenders Optic, OPTIC alone", front: ["CONTENDERS", "CALEB WILLIAMS", "BEARS"], back: ["OPTIC", "NO. 16", "CALEB WILLIAMS"], truth: { ...WILLIAMS, set: "Panini Contenders Optic", number: "16" } },
  { name: "Pair: Prizm over Mosaic", front: ["PRIZM", "CAM WARD", "TITANS"], back: ["MOSAIC", "NO. 382", "CAM WARD"], truth: { ...WARD, set: "Panini Mosaic", number: "382" } },
  { name: "Pair: Prizm over Select, the line split after the dash", front: ["PRIZM", "KEVIN MCGONIGLE", "TIGERS"], back: ["2025 PANINI -", "SELECT BASEBALL", "NO. 124", "KEVIN MCGONIGLE"], truth: { sport: "Baseball", player: "Kevin McGonigle", year: "2025", set: "Panini Select", number: "124", parallel: "" } },
  { name: "Pair: Prizm Draft Picks over Prizm Deca", front: ["PRIZM", "CALEB WILLIAMS", "BEARS"], back: ["2024 PANINI - PRIZM DECA FOOTBALL", "NO. 54", "CALEB WILLIAMS"], truth: { ...WILLIAMS, set: "Panini Prizm Deca", number: "54" } },
  { name: "Pair: Prizm over Prizm WNBA", front: ["PRIZM", "CAITLIN CLARK", "FEVER"], back: ["PRIZM WNBA", "CAITLIN CLARK"], truth: { sport: "Basketball", player: "Caitlin Clark", set: "Panini Prizm WNBA", number: "", parallel: "" } },
  { name: "Pair: Topps over Topps Update, the from line split", front: ["TOPPS", "PAUL SKENES", "PIRATES"], back: ["PAUL SKENES", "FROM 2024 TOPPS", "UPDATE SERIES BASEBALL"], truth: { ...SKENES, year: "2024", set: "Topps Update", number: "" } },
  { name: "Pair: Topps over Topps Update, UPDATE SERIES alone", front: ["TOPPS", "PAUL SKENES", "PIRATES"], back: ["UPDATE SERIES", "PAUL SKENES", TOPPS_24], truth: { ...SKENES, year: "2024", set: "Topps Update", number: "" } },
  { name: "Pair: Topps over Topps Chrome Update, CHROME UPDATE alone", front: ["TOPPS", "PAUL SKENES", "PIRATES"], back: ["CHROME UPDATE", "USC88", "PAUL SKENES", TOPPS_24], truth: { ...SKENES, year: "2024", set: "Topps Chrome Update", number: "USC88" } },
  { name: "Pair: Topps Chrome over Topps Chrome Update, the from line split", front: ["TOPPS CHROME", "PAUL SKENES", "PIRATES"], back: ["FROM 2024 TOPPS CHROME", "UPDATE SERIES BASEBALL", "PAUL SKENES"], truth: { ...SKENES, year: "2024", set: "Topps Chrome Update", number: "" } },
  { name: "Pair: Topps Chrome over Topps Chrome Black", front: ["TOPPS CHROME", "AARON JUDGE", "YANKEES"], back: ["FROM 2026 TOPPS CHROME BLACK BASEBALL", "8", "AARON JUDGE"], truth: { ...JUDGE, year: "2026", set: "Topps Chrome Black", number: "8" } },
  { name: "Pair: Topps over Topps Heritage, HERITAGE alone", front: ["TOPPS", "AARON JUDGE", "YANKEES"], back: ["HERITAGE", "380", "AARON JUDGE", TOPPS_25], truth: { ...JUDGE, year: "2025", set: "Topps Heritage", number: "380" } },
  { name: "Pair: Topps over Topps Finest, FINEST alone", front: ["TOPPS", "FINEST", "AARON JUDGE", "YANKEES"], back: ["51", "AARON JUDGE", TOPPS_25], truth: { ...JUDGE, year: "2025", set: "Topps Finest", number: "51" } },
  { name: "Pair: Topps over Topps Stadium Club, STADIUM CLUB alone", front: ["TOPPS", "AARON JUDGE", "YANKEES"], back: ["STADIUM CLUB", "139", "AARON JUDGE", TOPPS_25], truth: { ...JUDGE, year: "2025", set: "Topps Stadium Club", number: "139" } },
  { name: "Pair: Topps over Topps Museum Collection", front: ["TOPPS", "AARON JUDGE", "YANKEES"], back: ["FROM 2026 TOPPS MUSEUM COLLECTION BASEBALL", "4", "AARON JUDGE"], truth: { ...JUDGE, year: "2026", set: "Topps Museum Collection", number: "4" } },
  { name: "Pair: Topps over Topps Tribute, the logo whole", front: ["TOPPS TRIBUTE", "AARON JUDGE", "YANKEES"], back: ["25", "AARON JUDGE", TOPPS_26], truth: { ...JUDGE, year: "2026", set: "Topps Tribute", number: "25" } },
  { name: "Pair: Topps over Topps Tribute, TRIBUTE alone", front: ["TOPPS", "TRIBUTE", "AARON JUDGE", "YANKEES"], back: ["25", "AARON JUDGE", TOPPS_26], truth: { ...JUDGE, year: "2026", set: "Topps Tribute", number: "25" } },
  { name: "Pair: Allen & Ginter over Allen & Ginter X", front: ["ALLEN & GINTER", "AARON JUDGE", "YANKEES"], back: ["FROM 2025 TOPPS ALLEN & GINTER X BASEBALL", "122", "AARON JUDGE"], truth: { ...JUDGE, year: "2025", set: "Topps Allen & Ginter X", number: "122" } },
  { name: "Pair: Bowman over Bowman Chrome, CHROME alone", front: ["BOWMAN", "PAUL SKENES", "PIRATES"], back: ["CHROME", "31", "PAUL SKENES", TOPPS_24], truth: { ...SKENES, year: "2024", set: "Bowman Chrome", number: "31" } },
  { name: "Pair: Bowman over Bowman Chrome, the from line split", front: ["BOWMAN", "AIDAN MILLER", "PHILLIES"], back: ["FROM 2024 BOWMAN", "CHROME BASEBALL", "BA-15", "AIDAN MILLER"], truth: { ...MILLER, set: "Bowman Chrome", number: "BA-15" } },
  { name: "Pair: Bowman over Bowman Draft, the from line split", front: ["BOWMAN", "NICK KURTZ"], back: ["FROM 2024 BOWMAN", "DRAFT BASEBALL", "NICK KURTZ"], truth: { sport: "Baseball", player: "Nick Kurtz", year: "2024", set: "Bowman Draft", number: "", parallel: "" } },
  { name: "Pair: Bowman over Bowman Sterling, STERLING alone", front: ["BOWMAN", "STERLING", "PAUL SKENES"], back: ["PAUL SKENES", "PIRATES"], truth: { ...SKENES, set: "Bowman Sterling", number: "" } },
  { name: "Pair: Upper Deck over Upper Deck Ice", front: ["UPPER DECK", "CONNOR BEDARD", "BLACKHAWKS"], back: ["2023-24 UPPER DECK ICE HOCKEY", "251", "CONNOR BEDARD"], truth: { ...BEDARD, year: "2023-24", set: "Upper Deck Ice", number: "251" } },
  { name: "Pair: Upper Deck over Upper Deck MVP, the logo whole", front: ["UPPER DECK MVP", "CONNOR BEDARD", "BLACKHAWKS"], back: ["98", "CONNOR BEDARD"], truth: { ...BEDARD, set: "Upper Deck MVP", number: "98" } },
  { name: "Pair: Upper Deck over SP Authentic", front: ["UPPER DECK", "CONNOR BEDARD", "BLACKHAWKS"], back: ["SP AUTHENTIC", "10", "CONNOR BEDARD"], truth: { ...BEDARD, set: "Upper Deck SP Authentic", number: "10" } },
  { name: "Pair: O-Pee-Chee over O-Pee-Chee Platinum", front: ["O-PEE-CHEE", "CONNOR BEDARD", "BLACKHAWKS"], back: ["O-PEE-CHEE PLATINUM", "201", "CONNOR BEDARD"], truth: { ...BEDARD, set: "O-Pee-Chee Platinum", number: "201" } },
];

export const PRODUCT_NAME_BAKEOFF_CASES: BakeoffCase[] = [...PRODUCT_NAME_PATTERNS, ...PRODUCT_NAME_LOOKALIKES, ...PRODUCT_NAME_PAIRS];
