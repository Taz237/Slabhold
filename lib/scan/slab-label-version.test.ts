import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ChecklistProduct } from "@/lib/cards/checklists";
import { SCAN_DIRECTORY } from "@/lib/players/scan-directory";
import { rankScanMatches, type ScanMatch } from "./match";
import { scanReadFrom } from "./session";

/**
 * A graded label's parallel and autograph words map to the checklist version they name.
 * "Red Ice" is not Red or True Red. "Autograph - Blue" is a signed Blue. A signed slab
 * with no card number stays signed, and the number stays blank. Made-up certs.
 */

function scan(lines: string[], checklists: readonly ChecklistProduct[]): ScanMatch {
  const read = scanReadFrom({ lines, backLines: null, image: null, kind: "slab" }, SCAN_DIRECTORY);
  const top = rankScanMatches(read, [], { directory: SCAN_DIRECTORY, products: null, soldTitles: [], checklists }).matches[0];
  assert.ok(top, lines.join(" | "));
  return top;
}

function prizm(versions: [string, number | null][]): ChecklistProduct {
  return {
    sport: "Basketball",
    yearLabel: "2022-23",
    product: "Panini Prizm",
    source: "fixture",
    read: "2026-12-16",
    teams: ["Houston Rockets"],
    sections: [{ name: "Base", cards: [["228", "Jabari Smith Jr.", 0]], versions }],
  };
}

const RED_ICE = prizm([
  ["Base", null],
  ["Red", 299],
  ["True Red", 75],
  ["Red Ice", null],
]);

const NEAR_REDS = prizm([
  ["Base", null],
  ["Red", 299],
  ["True Red", 75],
]);

const HARDEN: ChecklistProduct = {
  sport: "Basketball",
  yearLabel: "2009-10",
  product: "Upper Deck",
  source: "fixture",
  read: "2026-12-16",
  teams: ["Oklahoma City Thunder"],
  sections: [{ name: "Base", cards: [["40", "James Harden", 0]], versions: [["Base", null], ["Blue", null], ["Red", null]] }],
};

const LEMON: ChecklistProduct = {
  sport: "Football",
  yearLabel: "2026",
  product: "Topps Inception",
  source: "fixture",
  read: "2026-12-16",
  teams: ["Philadelphia Eagles"],
  sections: [
    { name: "Base", cards: [["12", "Makai Lemon", 0]] },
    { name: "Rookie Autograph Variations", cards: [["RAV-ML", "Makai Lemon", 0]] },
  ],
};

describe("a slab label's parallel is the longest checklist name it contains", () => {
  it("Red Ice on 2022-23 Prizm is Red Ice, not Red and not True Red", () => {
    const top = scan(["PSA", "2022 PANINI PRIZM", "#228", "JABARI SMITH JR.", "Red Ice", "MINT 9", "12345678"], [RED_ICE]);
    assert.equal(top.playerName, "Jabari Smith Jr.");
    assert.equal(top.yearLabel, "2022-23");
    assert.equal(top.setBrand, "Panini Prizm");
    assert.equal(top.cardNumber, "228");
    assert.equal(top.parallel, "Red Ice");
    assert.equal(top.sureness.parallel, "sure");
    assert.equal(top.serialRun, null);
    assert.notEqual(top.parallel, "Red");
    assert.notEqual(top.parallel, "True Red");
  });

  it("Red/Ice and Red-Ice are the same name as Red Ice", () => {
    for (const variety of ["Red/Ice", "Red-Ice"]) {
      const top = scan(["PSA", "2022 PANINI PRIZM", "#228", "JABARI SMITH JR.", variety, "MINT 9", "12345678"], [RED_ICE]);
      assert.equal(top.parallel, "Red Ice", variety);
      assert.equal(top.sureness.parallel, "sure", variety);
    }
  });

  it("a label parallel the checklist does not have stays open, never a near color", () => {
    const top = scan(["PSA", "2022 PANINI PRIZM", "#228", "JABARI SMITH JR.", "Red Ice", "MINT 9", "12345678"], [NEAR_REDS]);
    assert.equal(top.parallel, "");
    assert.equal(top.sureness.parallel, "unsure");
    assert.notEqual(top.parallel, "Red");
    assert.notEqual(top.parallel, "True Red");
    assert.ok(top.parallelOptions.some((option) => option.name === "Red Ice"));
  });
});

describe("grader auto wording on a label", () => {
  it("Autograph - Blue sets the auto flag and the parallel Blue", () => {
    const top = scan(["PSA", "2009-10 UPPER DECK DRAFT EDITION", "#40", "JAMES HARDEN", "Autograph - Blue", "MINT 9", "22334455"], [HARDEN]);
    assert.equal(top.playerName, "James Harden");
    assert.equal(top.yearLabel, "2009-10");
    assert.equal(top.setBrand, "Upper Deck");
    assert.equal(top.cardNumber, "40");
    assert.equal(top.isAuto, true);
    assert.equal(top.parallel, "Blue");
    assert.equal(top.sureness.parallel, "sure");
    assert.notEqual(top.parallel, "Base");
  });

  it("AU, Auto, Signature and Signed set the auto flag the way Autograph does", () => {
    for (const variety of ["AU", "Auto", "Signature", "Signed"]) {
      const top = scan(["PSA", "2009-10 UPPER DECK DRAFT EDITION", "#40", "JAMES HARDEN", variety, "MINT 9", "22334455"], [HARDEN]);
      assert.equal(top.isAuto, true, variety);
      assert.notEqual(top.parallel, "Base", variety);
    }
  });

  it("a signed 2026 Topps Inception Makai Lemon slab keeps the auto and leaves the card number open", () => {
    for (const variety of ["AU", "SIGNED", "AUTOGRAPH"]) {
      const top = scan(["PSA", "2026 TOPPS INCEPTION", "MAKAI LEMON", variety, "GEM MT 10", "99887766"], [LEMON]);
      assert.equal(top.playerName, "Makai Lemon", variety);
      assert.equal(top.yearLabel, "2026", variety);
      assert.equal(top.setBrand, "Topps Inception", variety);
      assert.equal(top.isAuto, true, variety);
      assert.equal(top.cardNumber, "", variety);
      assert.notEqual(top.cardNumber, "12", variety);
      assert.notEqual(top.cardNumber, "RAV-ML", variety);
      assert.notEqual(top.parallel, "Base", variety);
    }
  });
});
