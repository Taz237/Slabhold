import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { titleMatchesCard, type MatchCard } from "./match";

const carlson = (cardNumber: string, more: Partial<MatchCard> = {}): MatchCard => ({ playerName: "Daniel Carlson", year: 2022, yearLabel: "2022", setBrand: "Panini Prestige", cardNumber, parallel: "Base", sport: "Football", conditionType: "raw", grade: "Raw", ...more });
const counts = (end: string, card: MatchCard) => titleMatchesCard(`2022 Panini Prestige Daniel Carlson ${end}`, card);

describe("a uniform number is not the card's number", () => {
  it("however it is written", () => {
    for (const end of ["Uniform #10", "Uniform Number 10", "Uniform No. 10", "#10 Uniform", "10 Uniform", "Uniform: 10", "Jersey number: 10", "Jersey (10)", "Jersey - #10", "Jersey (#10)"]) assert.equal(counts(end, carlson("10")), false, end);
  });
  it("the real number still counts beside it", () => {
    for (const end of ["#10 Raiders Uniform", "10 Raiders", "#10 in Raiders Uniform"]) assert.equal(counts(end, carlson("10")), true, end);
    assert.equal(counts("Uniform Patch #10", carlson("10", { isRelic: true })), true);
    assert.equal(counts("Patch Uniform #10", carlson("10", { isRelic: true })), true);
  });
});

describe("a ranking is not the card's number", () => {
  it("\"#1 in the nation\" and its kind", () => {
    for (const end of ["#1 in the nation", "#1 in the league", "#1 in the country", "#1 in the NFL", "#1 in NFL", "#1 in NFL Draft", "#1 in Draft", "#1 in his class", "#1 in the 2022 class", "No. 1 in the nation", "Number 1 in the world", "1 in the nation"]) assert.equal(counts(end, carlson("1")), false, end);
    assert.equal(counts("#3 in the nation", carlson("3")), false);
  });
  it("the real number still counts", () => {
    for (const end of ["#1 in hand", "#1 in toploader", "#1 in one touch case", "#1 #1 in the nation", "#1 Raiders"]) assert.equal(counts(end, carlson("1")), true, end);
    assert.equal(counts("#10 #1 in the nation", carlson("10")), true);
    assert.equal(counts("#145 in the league leaders set", carlson("145")), true);
  });
});

describe("a slab's qualifier, in any spelling", () => {
  const musial: MatchCard = { playerName: "Stan Musial", year: 1953, yearLabel: "1953", setBrand: "Bowman", cardNumber: "32", parallel: "Base", sport: "Baseball", conditionType: "graded", grade: "PSA 8" };
  const title = (end: string) => `1953 Bowman Stan Musial #32 ${end}`;
  it("is never the clean grade", () => {
    for (const end of ["PSA 8 O/F", "PSA 8 O.F.", "PSA 8 (O/F)", "PSA8OF", "PSA 8OF", "PSA 8 O/C", "PSA 8 O.C.", "PSA8OC", "PSA 8 M/K", "PSA 8 M/C", "PSA 8 P/D", "PSA 8 S/T", "PSA 8 off center", "PSA 8 Off-Center", "PSA 8 off centered", "PSA 8 out of focus", "PSA 8 miscut", "PSA 8 print defect"]) assert.equal(titleMatchesCard(title(end), musial), false, end);
  });
  it("is the card's own when the card has it", () => {
    for (const end of ["PSA 8 OC", "PSA 8 O/C", "PSA 8 off center", "PSA8OC"]) assert.equal(titleMatchesCard(title(end), { ...musial, gradeQualifier: "OC" }), true, end);
    assert.equal(titleMatchesCard(title("PSA 8 O/F"), { ...musial, gradeQualifier: "OC" }), false);
  });
  it("a clean slab still counts", () => {
    for (const end of ["PSA 8", "PSA8", "PSA NM-MT 8", "St. Louis Cardinals PSA 8", "Hall of Fame PSA 8", "PSA 8 HOF", "PSA 8 well centered", "PSA 8 no qualifiers"]) assert.equal(titleMatchesCard(title(end), musial), true, end);
  });
  it("a raw card's title may say it is off center", () => {
    assert.equal(titleMatchesCard(title("off center"), { ...musial, conditionType: "raw", grade: "Raw" }), true);
  });
});
