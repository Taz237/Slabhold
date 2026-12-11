import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loadProductData } from "@/lib/cards/product-data";
import { SCAN_DIRECTORY } from "@/lib/players/scan-directory";
import { settleCapture } from "./alternates";
import { compIdentityFromMatch, gradeOpen, scanCompGrade } from "./comp";
import { GRADE_NUMBER_CHOICES, gradeNumberChoices } from "./confirm";
import { awaitsGrade } from "./live-solds";
import { rankScanMatches, type ScanMatch } from "./match";
import { scanReadFrom, withGradeLine, type ScanCapture } from "./session";

/**
 * A slab whose grade number wasn't read, only its grade words. When those words fit two grades on
 * that grader's scale (the small "+" is easy to miss: PSA "NM-MT" is 8, "NM-MT+" is 8.5), the
 * grade stays open and "Which grade?" offers only those two. Words that fit one grade fill it in.
 * Every line is typed: a made-up cert, no photo, no sales.
 */

const lines = (grader: string, grade: string, variety = "STARS") => [grader, "2023 DONRUSS OPTIC", "#238", "PUKA NACUA", variety, grade, "87654321"];

function capture(text: string[]): ScanCapture {
  return { backLines: null, image: null, kind: "slab", lines: text };
}

async function top(cap: ScanCapture): Promise<ScanMatch> {
  const settled = settleCapture(cap, SCAN_DIRECTORY);
  const match = rankScanMatches(scanReadFrom(settled, SCAN_DIRECTORY), [], { directory: SCAN_DIRECTORY, products: await loadProductData(), soldTitles: [], checklists: [] }).matches[0];
  assert.ok(match);
  return match;
}

const scan = (grader: string, grade: string) => top(capture(lines(grader, grade)));

/** Open, asked with only these grades, and nothing to price. */
async function asks(grader: string, words: string, choices: string[]) {
  const match = await scan(grader, words);
  const company = grader === "BECKETT" ? "BGS" : grader;
  assert.equal(match.grade?.company, company, `${grader} ${words}`);
  assert.equal(match.grade?.number, "", `${grader} ${words} is left open`);
  assert.equal(gradeOpen(match), true);
  assert.equal(awaitsGrade(match), true);
  assert.equal(scanCompGrade(match), null);
  assert.equal(compIdentityFromMatch(match, scanCompGrade(match)), null, "nothing is priced before the pick");
  assert.deepEqual(gradeNumberChoices(match), choices, `${grader} ${words} choices`);
}

async function fills(grader: string, words: string, grade: string) {
  const match = await scan(grader, words);
  assert.equal(scanCompGrade(match), grade, `${grader} ${words}`);
  assert.equal(match.grade?.choices, undefined);
}

describe("grade words with no number: asked when they fit two grades", () => {
  it("PSA NM-MT with no number asks, offering 8.5 and 8", async () => {
    await asks("PSA", "NM-MT", ["8.5", "8"]);
    await asks("PSA", "NM/MT", ["8.5", "8"]);
  });

  it("PSA's lower grade words ask the same way: the whole grade or the half above it", async () => {
    await asks("PSA", "NM", ["7.5", "7"]);
    await asks("PSA", "EX-MT", ["6.5", "6"]);
    await asks("PSA", "EX", ["5.5", "5"]);
    await asks("PSA", "VG-EX", ["4.5", "4"]);
    await asks("PSA", "VG", ["3.5", "3"]);
    await asks("PSA", "GOOD", ["2.5", "2"]);
  });

  it("Beckett NM-MT asks; SGC and CGC NM-MT ask", async () => {
    await asks("BGS", "NM-MT", ["8.5", "8"]);
    await asks("BECKETT", "NM-MT", ["8.5", "8"]);
    await asks("SGC", "NM-MT", ["8.5", "8"]);
    await asks("CGC", "NM-MT", ["8.5", "8"]);
  });

  it("SGC and CGC grade a 9.5 as Mint+: MINT with no number asks, offering 9.5 and 9", async () => {
    await asks("SGC", "MINT", ["9.5", "9"]);
    await asks("SGC", "MT", ["9.5", "9"]);
    await asks("CGC", "MINT", ["9.5", "9"]);
  });

  it("CGC GEM MINT is a 10 on today's labels and a 9.5 on its older ones: asked", async () => {
    await asks("CGC", "GEM MINT", ["10", "9.5"]);
  });

  it("the pick fills the grade, and the card, year and version stay as read", async () => {
    const cap = capture(lines("PSA", "NM-MT"));
    const before = await top(cap);
    for (const number of ["8", "8.5"]) {
      const after = await top(withGradeLine(cap, `PSA ${number}`));
      assert.equal(scanCompGrade(after), `PSA ${number}`);
      assert.equal(after.grade?.choices, undefined);
      assert.deepEqual(
        [after.playerName, after.yearLabel, after.setBrand, after.cardNumber, after.parallel, after.isAuto],
        [before.playerName, before.yearLabel, before.setBrand, before.cardNumber, before.parallel, before.isAuto],
      );
    }
    const sgc = capture(lines("SGC", "MINT"));
    assert.equal(scanCompGrade(await top(withGradeLine(sgc, "SGC 9.5"))), "SGC 9.5");
    const cgc = capture(lines("CGC", "GEM MINT"));
    assert.equal(scanCompGrade(await top(withGradeLine(cgc, "CGC 9.5"))), "CGC 9.5");
    assert.equal(scanCompGrade(await top(withGradeLine(cgc, "CGC 10"))), "CGC 10");
  });

  it("the version read off the label is the same with the grade open as with its number read", async () => {
    const open = await scan("PSA", "NM-MT");
    const read = await scan("PSA", "NM-MT 8");
    assert.deepEqual(
      [open.playerName, open.yearLabel, open.setBrand, open.cardNumber, open.parallel, open.sureness],
      [read.playerName, read.yearLabel, read.setBrand, read.cardNumber, read.parallel, read.sureness],
    );
  });
});

describe("grade words with no number: unchanged when they fit one grade", () => {
  it("PSA MINT is 9 and GEM MT is 10: PSA grades no 9.5", async () => {
    await fills("PSA", "MINT", "PSA 9");
    await fills("PSA", "GEM MT", "PSA 10");
  });

  it("a read plus sign names the half grade", async () => {
    await fills("PSA", "NM-MT+", "PSA 8.5");
    await fills("BGS", "NM-MT+", "BGS 8.5");
    await fills("SGC", "MINT+", "SGC 9.5");
    await fills("CGC", "MINT+", "CGC 9.5");
  });

  it("Beckett GEM MINT is 9.5, MINT is 9 and PRISTINE is 10", async () => {
    await fills("BGS", "GEM MINT", "BGS 9.5");
    await fills("BECKETT", "GEM MINT", "BGS 9.5");
    await fills("BGS", "MINT", "BGS 9");
    await fills("BGS", "PRISTINE", "BGS 10");
  });

  it("SGC GEM MINT is 10; PSA PR is 1", async () => {
    await fills("SGC", "GEM MINT", "SGC 10");
    await fills("CGC", "PRISTINE", "CGC 10");
    await fills("PSA", "PR", "PSA 1");
  });

  it("PSA MINT or GEM MT with a stray .5 still asks, with the full list (#412, #415)", async () => {
    for (const words of ["MINT .5", "GEM MT .5"]) {
      const match = await scan("PSA", words);
      assert.equal(scanCompGrade(match), null);
      assert.deepEqual(gradeNumberChoices(match), [...GRADE_NUMBER_CHOICES]);
    }
  });
});

describe("a slab whose grade number is read: unchanged", () => {
  it("the number read is the grade, for every grader", async () => {
    for (const grader of ["PSA", "BGS", "SGC", "CGC"]) {
      await fills(grader, "NM-MT 8", `${grader} 8`);
      await fills(grader, "NM-MT 8.5", `${grader} 8.5`);
      await fills(grader, "NM-MT+ 8.5", `${grader} 8.5`);
      await fills(grader, "GEM MT 10", `${grader} 10`);
      await fills(grader, "MINT 9", `${grader} 9`);
      await fills(grader, "GEM MINT 9.5", `${grader} 9.5`);
      await fills(grader, "GEM MINT 10", `${grader} 10`);
    }
  });

  it("the number on the row under the words, or at the end of another row, is still read", async () => {
    assert.equal(scanCompGrade(await top(capture(["PSA", "2023 DONRUSS OPTIC", "#238", "PUKA NACUA", "STARS", "NM-MT", "8", "87654321"]))), "PSA 8");
    assert.equal(scanCompGrade(await top(capture(["PSA", "2023 DONRUSS OPTIC", "#238", "PUKA NACUA NM-MT", "STARS 8", "87654321"]))), "PSA 8");
    assert.equal(scanCompGrade(await top(capture(["PSA", "2023 DONRUSS OPTIC", "#238", "PUKA NACUA", "STARS", "NM-MT", "8.5", "87654321"]))), "PSA 8.5");
  });

  it("a slab with no grader read is still asked the grader first, with the full grade list after", async () => {
    const match = await top(capture(["2023 DONRUSS OPTIC", "#238", "PUKA NACUA", "STARS", "87654321"]));
    assert.equal(scanCompGrade(match), null);
    assert.equal(match.grade?.company, "");
    assert.deepEqual(gradeNumberChoices(match), [...GRADE_NUMBER_CHOICES]);
  });
});
