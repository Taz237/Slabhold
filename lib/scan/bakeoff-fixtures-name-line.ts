import type { BakeoffCase } from "./bakeoff-fixtures";
import type { SoldTitle } from "./match";

/**
 * The name-line set: a phrase the card prints above, below or instead of the player's name must
 * never become the player. A weight class, an insert's name, a code after "No.". Typed lines, no
 * photos, in the layouts real cards use. In the traps the name itself didn't read: the player stays open.
 */

const SELECT_UFC = "2022 PANINI - SELECT UFC";
const JONES = { player: "Jon Jones", year: "2022", set: "Panini Select", number: "", parallel: "", playerNew: true } as const;
const sold = (title: string): SoldTitle => ({ title, price: 5, soldAt: "2026-11-01" });
const NOBODY = { player: "", number: "", parallel: "" } as const;

export const NAME_LINE_CASES: BakeoffCase[] = [
  { name: "Name line: LIGHT HEAVYWEIGHT right above JON JONES, both sides", front: ["SELECT", "UFC", "LIGHT HEAVYWEIGHT", "JON JONES"], back: [SELECT_UFC, "LIGHT HEAVYWEIGHT", "JON JONES"], truth: JONES },
  { name: "Name line: LIGHT HEAVYWEIGHT above JON JONES, front only", front: ["SELECT", "UFC", "LIGHT HEAVYWEIGHT", "JON JONES"], back: null, truth: { ...JONES, year: undefined } },
  { name: "Name line: the weight class under the name", front: ["SELECT", "UFC", "JON JONES", "LIGHT HEAVYWEIGHT"], back: [SELECT_UFC, "JON JONES", "LIGHT HEAVYWEIGHT CHAMPION"], truth: JONES },
  { name: "Name line: WOMEN'S BANTAMWEIGHT above the name", front: ["PRIZM", "UFC", "WOMEN'S BANTAMWEIGHT", "AMANDA NUNES"], back: ["2022 PANINI - PRIZM UFC", "WOMEN'S BANTAMWEIGHT", "AMANDA NUNES"], truth: { player: "Amanda Nunes", year: "2022", set: "Panini Prizm", number: "", parallel: "", playerNew: true } },
  { name: "Name line: NIGHT MOVES between the team and the name", front: ["DONRUSS", "KANSAS CITY CHIEFS", "NIGHT MOVES", "PATRICK MAHOMES II"], back: null, truth: { player: "Patrick Mahomes II", set: "Panini Donruss", number: "", parallel: "" } },
  { name: "Name line: COLOR BLAST between the team and the name", front: ["PRIZM", "SEATTLE SEAHAWKS", "COLOR BLAST", "RUSSELL WILSON"], back: null, truth: { player: "Russell Wilson", set: "Panini Prizm", number: "", parallel: "Color Blast" } },
  { name: "Name line: CUT SIGNATURES between the team and a retired player", front: ["TOPPS UPDATE", "CLEVELAND INDIANS", "CUT SIGNATURES", "CY YOUNG"], back: null, truth: { player: "Cy Young", set: "Topps Update", number: "", parallel: "", auto: true } },
  { name: "Name line: an insert no list has, beside the team, above a new player", front: ["TOPPS CHROME", "CHICAGO CUBS", "VELVET QUAZAR", "COLE TESTERWICK"], back: ["COLE TESTERWICK", "CHICAGO CUBS", "2026 TOPPS CHROME BASEBALL"], truth: { player: "Cole Testerwick", year: "2026", set: "Topps Chrome", number: "", parallel: "", playerNew: true } },
  { name: "Name line: an insert that starts like a name (ROCK OUT) never beats the line beside the team", front: ["PRIZM", "ROCK OUT", "KAWAAN BAKER", "CHICAGO BEARS"], back: ["KAWAAN BAKER", "CHICAGO BEARS", "ROCK OUT", "2024 PANINI - PRIZM FOOTBALL"], truth: { player: "Kawaan Baker", year: "2024", set: "Panini Prizm", number: "", parallel: "", playerNew: true } },
  { name: "Name line: sold titles that name the insert too (PICTURE PERFECT)", front: ["PRIZM"], back: ["No. 912", "2024 PANINI - PRIZM FOOTBALL"], titles: ["Bears", "Rookie", "RC", "NFL", "Chicago"].map((end) => sold(`2024 Panini Prizm Caleb Williams Picture Perfect #912 ${end}`)), truth: { player: "Caleb Williams", year: "2024", set: "Panini Prizm", number: "912", parallel: "" } },
  { name: "Name line: sold titles for a new player, an insert after his name", front: ["TOPPS CHROME"], back: ["No. 912", "2026 TOPPS CHROME BASEBALL"], titles: ["Cubs", "Rookie", "RC", "MLB", "Chicago"].map((end) => sold(`2026 Topps Chrome Cole Testerwick Color Blast #912 ${end}`)), truth: { player: "Cole Testerwick", year: "2026", set: "Topps Chrome", number: "912", parallel: "" } },
  { name: "Name line: HOCKEY HEROES is the insert, the name under it is his", front: ["UPPER DECK", "HOCKEY HEROES", "WAYNE GRETZKY"], back: ["HOCKEY HEROES", "WAYNE GRETZKY", "1991-92 UPPER DECK HOCKEY"], truth: { player: "Wayne Gretzky", year: "1991-92", set: "Upper Deck", number: "", parallel: "" } },
  { name: "Name line: ROLE MODELS is the insert, the name under it is his", front: ["PRIZM", "ROLE MODELS", "LEBRON JAMES"], back: ["ROLE MODELS", "LEBRON JAMES", "2020-21 PANINI - PRIZM BASKETBALL"], truth: { player: "LeBron James", year: "2020-21", set: "Panini Prizm", number: "", parallel: "" } },
  { name: "Name line: several players share #33, and the bio names one of them (Embiid)", front: ["PRIZM", "PANINI"], back: ["No. 33", "PRIZM", "They called on a big man early in the draft,", "reeling in Embiid a year after another center.", "2014-15 PANINI - PRIZM BASKETBALL"], truth: { player: "", year: "2014-15", set: "Panini Prizm", number: "33", parallel: "" }, storeTruth: { player: "Joel Embiid" } },
  { name: "Name line: MVP AWARD on the back is his bio, not an insert", front: ["PRIZM", "CHICAGO BEARS"], back: ["2024 PANINI - PRIZM FOOTBALL", "CHICAGO BEARS", "No. 301", "MVP AWARD", "COMPLETE CAREER RECORD"], truth: { player: "", year: "2024", set: "Panini Prizm", number: "301", parallel: "" }, storeTruth: { player: "Caleb Williams" } },
  { name: "Name line: SELECT BASEBALL with NEW YORK GIANTS is not a football card", front: ["SELECT", "NEW YORK GIANTS", "SELECT THROWBACK"], back: ["2024 PANINI - SELECT BASEBALL", "SELECT THROWBACK", "No. 2"], truth: { player: "", year: "2024", set: "Panini Select", number: "2", parallel: "" }, storeTruth: { player: "Willie Mays" } },
  { name: "Name line: JACKIE ROBINSON DAY is the insert, the checklist knows whose card it is", front: ["TOPPS", "BALTIMORE ORIOLES", "JACKIE ROBINSON DAY"], back: ["2017 TOPPS BASEBALL", "JACKIE ROBINSON DAY", "No. JRD-1"], truth: { player: "", year: "2017", set: "Topps", number: "JRD-1", parallel: "" }, storeTruth: { player: "Manny Machado" } },
  { name: "Name line: the back says he plays golf, no name read", front: ["PRIZM", "CHICAGO BEARS"], back: ["2024 PANINI - PRIZM FOOTBALL", "CHICAGO BEARS", "No. 301", "ENJOYS GOLF AND SOCCER"], truth: { player: "", year: "2024", set: "Panini Prizm", number: "301", parallel: "" }, storeTruth: { player: "Caleb Williams" } },
];

export const NAME_LINE_TRAPS: BakeoffCase[] = [
  { name: "Name trap: a UFC card's No. 12 is nobody on a baseball checklist", front: ["SELECT", "UFC", "LIGHT HEAVYWEIGHT"], back: [SELECT_UFC, "LIGHT HEAVYWEIGHT", "No. 12"], truth: { ...NOBODY, year: "2022", set: "Panini Select", number: "12" } },
  { name: "Name trap: NIGHT MOVES No. 12 is never the base set's #12", front: ["TOPPS CHROME", "CHICAGO CUBS", "NIGHT MOVES"], back: ["2024 TOPPS CHROME BASEBALL", "NIGHT MOVES", "No. 12"], truth: { ...NOBODY, year: "2024", set: "Topps Chrome", number: "12" } },
  { name: "Name trap: YOUTH EXPLOSION on the back alone, an insert our list doesn't have", front: ["PRIZM", "CHICAGO BEARS"], back: ["2024 PANINI - PRIZM FOOTBALL", "YOUTH EXPLOSION", "No. 12"], truth: { ...NOBODY, year: "2024", set: "Panini Prizm", number: "12" } },
  { name: "Name trap: an old team that starts like a name (DALLAS CHAPARRALS)", front: ["TOPPS", "DALLAS CHAPARRALS"], back: ["DALLAS CHAPARRALS", "1971-72 TOPPS BASKETBALL"], truth: { ...NOBODY, year: "1971-72", set: "Topps" } },
  { name: "Name trap: REAL MADRID on both sides is a team", front: ["CROWN ROYALE", "HAND CRAFTED", "REAL MADRID"], back: ["HAND CRAFTED", "REAL MADRID", "2023-24 PANINI - CROWN ROYALE BASKETBALL"], truth: { ...NOBODY, year: "2023-24", set: "Panini Crown Royale" } },
  { name: "Name trap: two lines that could each be him, front only: the set still shows", front: ["PRIZM", "XZAVIER HENDERSON", "STARGAZER ECHO"], back: null, truth: { ...NOBODY, set: "Panini Prizm" } },
  { name: "Name trap: his favorite player is not him", front: ["BOWMAN CHROME", "1ST"], back: ["2025 BOWMAN CHROME BASEBALL", "BCP-77", "FAVORITE PLAYER:", "DARRYL STRAWBERRY"], truth: { ...NOBODY, year: "2025", set: "Bowman Chrome", number: "BCP-77", firstBowman: true } },
  { name: "Name trap: Walter Payton in the bio is not Ja'Kobe Walter, who shares #1", front: ["COURT KINGS"], back: ["2024-25 PANINI - COURT KINGS BASKETBALL", "No. 1", "He wore 34 for Walter Payton, his father's favorite."], truth: { ...NOBODY, year: "2024-25", set: "Court Kings", number: "1" }, storeTruth: { player: "Klay Thompson" } },
  { name: "Name trap: nor is his boyhood idol", front: ["BOWMAN CHROME", "1ST"], back: ["2025 BOWMAN CHROME BASEBALL", "BCP-77", "BOYHOOD IDOL", "WALTER PAYTON"], truth: { ...NOBODY, year: "2025", set: "Bowman Chrome", number: "BCP-77", firstBowman: true } },
  { name: "Name trap: sold titles that can't say where the name ends (RISE UP)", front: ["PRIZM"], back: ["No. 913", "2024 PANINI - PRIZM FOOTBALL"], titles: ["Bears", "Rookie", "RC", "NFL", "Chicago"].map((end) => sold(`2024 Panini Prizm Kawaan Baker Zorble Quint #913 ${end}`)), truth: { ...NOBODY, year: "2024", set: "Panini Prizm", number: "913" } },
  { name: "Name trap: LIGHT HEAVYWEIGHT read, the name didn't", front: ["SELECT", "UFC", "LIGHT HEAVYWEIGHT"], back: [SELECT_UFC, "LIGHT HEAVYWEIGHT"], truth: { ...NOBODY, year: "2022", set: "Panini Select" } },
  { name: "Name trap: YOUTH EXPLOSION beside the team, the name didn't read", front: ["SELECT", "ATLANTA HAWKS", "YOUTH EXPLOSION"], back: ["YOUTH EXPLOSION", "ATLANTA HAWKS", "2020-21 PANINI - SELECT BASKETBALL"], truth: { ...NOBODY, year: "2020-21", set: "Panini Select" } },
  { name: "Name trap: an insert no list has, beside the team, the name didn't read", front: ["TOPPS CHROME", "CHICAGO CUBS", "VELVET QUAZAR"], back: ["2026 TOPPS CHROME BASEBALL"], truth: { ...NOBODY, year: "2026", set: "Topps Chrome" } },
  { name: "Name trap: YOUNG GUNS beside the team, the name didn't read", front: ["UPPER DECK", "CHICAGO BLACKHAWKS", "YOUNG GUNS"], back: ["YOUNG GUNS", "2023-24 UPPER DECK HOCKEY"], truth: { ...NOBODY, year: "2023-24", set: "Upper Deck" } },
  { name: "Name trap: CLEVELAND INDIANS is a team", front: ["TOPPS", "CLEVELAND INDIANS"], back: ["CLEVELAND INDIANS", "2018 TOPPS BASEBALL"], truth: { ...NOBODY, year: "2018", set: "Topps" } },
  { name: "Name trap: No. GJ-CW is a code, not a person", front: ["UPPER DECK", "OTTAWA SENATORS"], back: ["No. GJ-CW", "OTTAWA SENATORS", "2020-21 UPPER DECK HOCKEY"], truth: { ...NOBODY, year: "2020-21", set: "Upper Deck", number: "GJ-CW" }, storeTruth: { player: "Colin White" } },
];

export const NAME_LINE_BAKEOFF_CASES: BakeoffCase[] = [...NAME_LINE_CASES, ...NAME_LINE_TRAPS];
