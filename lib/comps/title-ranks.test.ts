import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { titleMatchesCard, type MatchCard } from "./match";

const carlson = (cardNumber: string, more: Partial<MatchCard> = {}): MatchCard => ({ playerName: "Daniel Carlson", year: 2022, yearLabel: "2022", setBrand: "Panini Prestige", cardNumber, parallel: "Base", sport: "Football", conditionType: "raw", grade: "Raw", ...more });
const counts = (end: string, card: MatchCard) => titleMatchesCard(`2022 Panini Prestige Daniel Carlson ${end}`, card);

describe("a uniform number is not the card's number", () => {
  it("however it is written", () => {
    for (const end of ["Uniform #10", "Uniform Number 10", "Uniform No. 10", "#10 Uniform", "10 Uniform", "Uniform: 10", "Jersey number: 10", "Jersey (10)", "Jersey - #10", "Jersey (#10)", "Uniforms #10", "Uni #10", "Jersey [10]", "Jersey, #10", "Jersey – #10", "Jersey number is 10", "Jersey # is 10", "Jersey No.: 10", "Jersey Num 10", "Jerseys #10", "#10 Uniforms", "#10 (Uniform)", "#10 - Jersey", "#10 on his jersey", "#10 (jersey)", "#10 uniform number"]) assert.equal(counts(end, carlson("10")), false, end);
  });
  it("before the year too", () => {
    for (const end of ["#10 Uniform", "#10 Uniforms", "#10 - Jersey", "#10 on his jersey"]) assert.equal(titleMatchesCard(`Daniel Carlson ${end} 2022 Panini Prestige`, carlson("10")), false, end);
  });
  it("the real number still counts beside it", () => {
    for (const end of ["#10 Raiders Uniform", "10 Raiders", "#10 in Raiders Uniform"]) assert.equal(counts(end, carlson("10")), true, end);
    for (const end of ["#23 Uniform #88", "#23 Uniform Number 88", "Card #23 Uniform #88", "#23 Uniform: #88", "#23 Uniform (88)", "#23 Uniform - 88", "#23 Home Uniform", "#23 Away Uniform", "#23, Home Jersey"]) assert.equal(counts(end, carlson("23")), true, end);
    assert.equal(counts("Uniform Patch #10", carlson("10", { isRelic: true })), true);
    assert.equal(counts("Patch Uniform #10", carlson("10", { isRelic: true })), true);
  });
});

describe("a ranking is not the card's number", () => {
  it("\"#1 in the nation\" and its kind", () => {
    for (const end of ["#1 in the nation", "#1 in the league", "#1 in the country", "#1 in the NFL", "#1 in NFL", "#1 in NFL Draft", "#1 in Draft", "#1 in his class", "#1 in the 2022 class", "No. 1 in the nation", "Number 1 in the world", "1 in the nation", "No.1 in the nation", "No.1 in NFL", "#1 in the entire nation", "#1 of the league", "#1, in the nation", "#1 K in the NFL", "#1 in the '22 class", "#1 in recruiting class", "#1 nationally", "#1 worldwide", "#1 in America", "#1 in the US", "#1 in high school", "#1 in college football", "#1 in the SEC", "#1 at QB", "#1 in the rankings", "(#1) in the nation", "#1 rookie in the NBA", "#1 freshman in the nation", "#1 HS QB in the nation", "#1 high school recruit in the nation", "#1 edge rusher in the NFL", "#1 point guard in the NBA", "#1 in this year's class", "#1 at his position", "#1 in the U.S.", "#1 in the ACC", "#1 in the AP Poll", "#1 in ESPN rankings"]) assert.equal(counts(end, carlson("1")), false, end);
    assert.equal(counts("#3 in the nation", carlson("3")), false);
  });
  it("the real number still counts", () => {
    for (const end of ["#1 in hand", "#1 in toploader", "#1 in one touch case", "#1 #1 in the nation", "#1 Raiders"]) assert.equal(counts(end, carlson("1")), true, end);
    assert.equal(counts("#10 #1 in the nation", carlson("10")), true);
    for (const end of ["#23 in Hobby Box", "#23 in hobby", "#23 in World Series", "#23 in NBA Finals", "#23 in MLB Debut", "#23 in League Leaders", "#23 in NFL Uniform", "#23 in NFL Shield", "#23 in Draft Suit", "#23 in Draft Picks", "#23 in Class A", "#23 in State Farm", "#23 in Draft Hat", "#23 in Draft Night Suit", "#23 in NFL Combine", "#23 in World Baseball Classic", "#23 in World Cup", "#23 in College Football Uniform", "#23 in college gear", "#23 in football pose", "#23 of NFL Legends", "#23 at NFL Draft", "#23 at the Draft", "#23 Player of the Game"]) assert.equal(counts(end, carlson("23")), true, end);
    assert.equal(counts("#145 in the league leaders set", carlson("145")), true);
  });
});

describe("taking those words out never lets another number in", () => {
  it("a second number is not promoted to the card's", () => {
    for (const end of ["Uniform #2 10 FGs", "#2 Uniform 10 FGs", "#1 in the NFL 10 Sacks", "#1 in the league 10 FGs", "#1 in the nation Age 10", "Raiders Uniform #45 10 FGs", "#45 in Hobby Box 10 Years"]) assert.equal(counts(end, carlson("10")), false, end);
    for (const end of ["#1 in the nation Season 3", "Uniform #2 Year 3"]) assert.equal(counts(end, carlson("3")), false, end);
  });
  it("a rank or uniform number is never read as no number at all", () => {
    const witt: MatchCard = { playerName: "Bobby Witt Jr.", year: 2022, yearLabel: "2022", setBrand: "Topps Chrome", cardNumber: "10", parallel: "Gold Refractor", serialRun: 50, numberOptional: true, facts: { insert: null, others: ["youthquake"], team: "kansas city royals", numberless: false }, sport: "Baseball", conditionType: "raw", grade: "Raw" };
    for (const end of ["Uniform 10", "10 Uniform", "Jersey (10)", "Jersey number: 10", "10 in the nation", "No. 10 in the league"]) assert.equal(titleMatchesCard(`2022 Topps Chrome Bobby Witt Jr. Youthquake ${end} Gold Refractor /50`, witt), false, end);
  });
  it("another card's number still turns the title away when the card's own may be left out", () => {
    const witt: MatchCard = { playerName: "Bobby Witt Jr.", year: 2022, yearLabel: "2022", setBrand: "Topps Chrome", cardNumber: "12", parallel: "Gold Refractor", serialRun: 50, numberOptional: true, sport: "Baseball", conditionType: "raw", grade: "Raw" };
    const title = (end: string) => `2022 Topps Chrome Bobby Witt Jr. ${end}`;
    assert.equal(titleMatchesCard(title("Gold Refractor /50"), witt), true);
    for (const end of ["#45 in Hobby Box Gold Refractor /50", "Royals Uniform #45 Gold Refractor /50", "Uniform #7 Gold Refractor /50", "#45 in the league Gold Refractor /50"]) assert.equal(titleMatchesCard(title(end), witt), false, end);
  });
});

describe("a slab's qualifier, in any spelling", () => {
  const musial: MatchCard = { playerName: "Stan Musial", year: 1953, yearLabel: "1953", setBrand: "Bowman", cardNumber: "32", parallel: "Base", sport: "Baseball", conditionType: "graded", grade: "PSA 8" };
  const title = (end: string) => `1953 Bowman Stan Musial #32 ${end}`;
  it("is never the clean grade", () => {
    for (const end of ["PSA 8 O/F", "PSA 8 O.F.", "PSA 8 (O/F)", "PSA8OF", "PSA 8OF", "PSA 8 O/C", "PSA 8 O.C.", "PSA8OC", "PSA 8 M/K", "PSA 8 M/C", "PSA 8 P/D", "PSA 8 S/T", "PSA 8 off center", "PSA 8 Off-Center", "PSA 8 off centered", "PSA 8 out of focus", "PSA 8 miscut", "PSA 8 print defect", "PSA8 O/F", "PSA8 O.F.", "PSA8 off center", "PSA8 miscut", "PSA NM-MT 8OC", "PSA-8OC", "PSA (8OC)", "PSA (8OF)", "PSA 8O/C", "PSA 8off center", "PSA 8 O-C", "PSA 8 O C", "PSA 8 off ctr", "PSA 8 mis cut", "PSA 8 marks", "PSA 8 stained", "PSA 8 print defects", "O/C PSA 8", "PSA 8miscut", "PSA 8stained", "PSA 8print defect", "PSA 8off ctr", "PSA 8 NM-MT O.F.", "PSA 8, O.F.", "PSA 8 NM-MT marks"]) assert.equal(titleMatchesCard(title(end), musial), false, end);
  });
  it("a card saved with a qualifier still needs its own two letters", () => {
    const oc: MatchCard = { ...musial, gradeQualifier: "OC" };
    assert.equal(titleMatchesCard(title("PSA 8 OC"), oc), true);
    for (const end of ["PSA 8 MC off center", "PSA 8 slightly off center", "PSA 8 not off center", "PSA 8 no O/C", "PSA 8 O/F"]) assert.equal(titleMatchesCard(title(end), oc), false, end);
  });
  it("a clean slab still counts", () => {
    for (const end of ["PSA 8", "PSA8", "PSA NM-MT 8", "St. Louis Cardinals PSA 8", "Hall of Fame PSA 8", "PSA 8 HOF", "PSA 8 well centered", "PSA 8 no qualifiers", "PSA 8 not off center", "PSA 8 no O/C", "PSA 8 not miscut", "PSA 8 no print defect", "O.F. PSA 8", "PSA 8 stain free", "PSA 8 without print defects", "PSA 8 marked down", "PSA 8 St. Louis Cardinals", "PSA 8 Stan the Man"]) assert.equal(titleMatchesCard(title(end), musial), true, end);
  });
  it("a player's name is not a qualifier", () => {
    const of = (playerName: string, more: Partial<MatchCard> = {}): MatchCard => ({ ...musial, playerName, year: 1987, yearLabel: "1987", setBrand: "Topps", cardNumber: "366", grade: "PSA 10", ...more });
    for (const name of ["Mark McGwire", "Marks Stone", "O.C. Brown", "P.D. Smith"]) for (const end of ["PSA 10", "PSA 10 GEM MINT"]) assert.equal(titleMatchesCard(`${end} ${name} 1987 Topps #366`, of(name)), true, `${end} ${name}`);
    assert.equal(titleMatchesCard("(PSA 8) Mark McGwire 1987 Topps #366", of("Mark McGwire", { grade: "PSA 8" })), true);
    assert.equal(titleMatchesCard("PSA 8 Mark McGwire 1987 Topps #366 off center", of("Mark McGwire", { grade: "PSA 8" })), false);
  });
  it("a raw card's title may say it is off center", () => {
    assert.equal(titleMatchesCard(title("off center"), { ...musial, conditionType: "raw", grade: "Raw" }), true);
  });
});
