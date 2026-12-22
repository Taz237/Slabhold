import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { INDEXED_DIRECTORY } from "@/lib/players/directory";
import { rankScanMatches } from "./match";
import { readRawCardText, readsAsWord } from "./raw-text";
import { scanReadFrom } from "./session";

/** The codes a back prints where its card # goes, and the signed-card notice. Whole cards are in bakeoff-fixtures-printed-number.ts. */

const codes = (lines: string[]) => readRawCardText(lines, INDEXED_DIRECTORY, { side: "back" }).printedCodes?.map((item) => `${item.code}${item.placed ? "*" : ""}`) ?? [];
const setOf = (front: string[], back: string[] | null = null) =>
  rankScanMatches(scanReadFrom({ lines: front, backLines: back, image: null, kind: "card" }, INDEXED_DIRECTORY), [], { directory: INDEXED_DIRECTORY, products: null, soldTitles: [], checklists: [] }).matches[0]?.setBrand ?? "";

describe("printed codes", () => {
  it("are whole lines in capitals, placed at an edge of the back or after No.", () => {
    assert.deepEqual(codes(["MALIK", "RRA-MNA", "NABERS", "WR", "GIANTS"]), ["RRA-MNA*"]);
    assert.deepEqual(codes(["A", "B", "No. SS-EW", "C", "D"]), ["SS-EW*"]);
    assert.deepEqual(codes(["A", "B", "SS-EW", "C", "D"]), ["SS-EW"]);
    assert.deepEqual(codes(["He averaged 30-20 for DUKE-UNC", "2025-26", "6-7", "Game-Worn"]), []);
  });

  it("a word with a hyphen, or a position, never stands on its own", () => {
    for (const word of ["DIE-CUT", "TIP-OFF", "ALL-PRO", "SS-2B", "PRE-DRAFT"]) assert.ok(readsAsWord(word), word);
    for (const code of ["FA-DKQ", "SSS-TWN", "RRA-MNA"]) assert.ok(!readsAsWord(code), code);
  });
});

describe("the signed-card notice", () => {
  it("cut off or glued, never makes a Bowman card a Topps card", () => {
    for (const notice of ["TOPPS CERTIFIED AUTOGRAPHISSUE", "TOPPS CERTIFIED AUTOGRAPH /SSU", "TOPPS CERTIFIED AUTO", "TOPPS CERTIFIED"]) {
      assert.doesNotMatch(setOf(["BOWMA", "Chrome", "ARIZONA", notice, "BRAYDEN BURRIES"]), /topps/i, notice);
      assert.equal(setOf(["BOWMA", "ARIZONA", notice, "BRAYDEN BURRIES"]), "Bowman", notice);
    }
  });

  it("the Topps logo beside it still names Topps", () => {
    assert.equal(setOf(["TOPPS", "ARIZONA", "TOPPS CERTIFIED AUTO", "BRAYDEN BURRIES"]), "Topps");
  });
});
