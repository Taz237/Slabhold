import assert from "node:assert/strict";
import { test } from "node:test";

import { readSlabLabel } from "./slab-label";

/**
 * A slab's card number can read on a line of its own, with no "#". A bare number from 1 to 10 is
 * then shaped like a grade. It is the card number when the grade is printed somewhere else on the
 * label, and it never stands in for a grade the label didn't print. Made-up labels.
 */

const CARD = ["2023 PANINI PRIZM", "JALEN GREEN"];

function label(grader: string, ...rest: string[]) {
  return readSlabLabel([grader, ...CARD, ...rest]);
}

test("PSA: a bare 7 above GEM MT 10 is the card number, and the grade is 10", () => {
  const read = label("PSA", "7", "GEM MT 10", "12345678");
  assert.equal(read.grader, "PSA");
  assert.equal(read.gradeNumber, "10");
  assert.equal(read.cardNumber, "7");
  assert.equal(read.certNumber, "12345678");
});

test("PSA: a bare 7 above MINT 9 is the card number, and the grade is 9", () => {
  const read = label("PSA", "7", "MINT 9", "12345678");
  assert.equal(read.gradeNumber, "9");
  assert.equal(read.cardNumber, "7");
});

test("PSA: a bare 7 above NM-MT 8 is the card number, and the grade is 8", () => {
  const read = label("PSA", "7", "NM-MT 8", "12345678");
  assert.equal(read.gradeNumber, "8");
  assert.equal(read.cardNumber, "7");
});

test("BGS: a bare 7 above a 9.5 and GEM MINT is the card number, and the grade is 9.5", () => {
  const read = label("BGS", "7", "9.5", "GEM MINT", "12345678");
  assert.equal(read.grader, "BGS");
  assert.equal(read.gradeNumber, "9.5");
  assert.equal(read.cardNumber, "7");
});

test("SGC: a bare 3 above a 10 and GEM is the card number, and the grade is 10", () => {
  const read = label("SGC", "3", "10", "GEM", "1234567");
  assert.equal(read.grader, "SGC");
  assert.equal(read.gradeNumber, "10");
  assert.equal(read.cardNumber, "3");
  assert.equal(read.certNumber, "1234567");
});

test("CGC: a bare 7 above a 9.5 and MINT+ is the card number, and the grade is 9.5", () => {
  const read = label("CGC", "7", "9.5", "MINT+", "1234567890");
  assert.equal(read.grader, "CGC");
  assert.equal(read.gradeNumber, "9.5");
  assert.equal(read.cardNumber, "7");
});

test("CGC: a bare 4 above GEM MINT 10 is the card number, and the grade is 10", () => {
  const read = label("CGC", "4", "GEM MINT 10", "1234567890");
  assert.equal(read.gradeNumber, "10");
  assert.equal(read.cardNumber, "4");
});

test("the card number can sit below the grade too", () => {
  const read = label("PSA", "GEM MT 10", "7", "12345678");
  assert.equal(read.gradeNumber, "10");
  assert.equal(read.cardNumber, "7");
});

test("grade words whose number didn't read still give the grade, never the bare number", () => {
  const read = label("PSA", "7", "GEM MT", "12345678");
  assert.equal(read.gradeNumber, "10");
  assert.equal(read.cardNumber, "7");
});

for (const grader of ["PSA", "BGS", "SGC", "CGC"]) {
  test(`${grader}: a bare 7 with no grade anywhere leaves the grade open and the card number empty`, () => {
    const read = label(grader, "7", "12345678");
    assert.equal(read.grader, grader);
    assert.equal(read.gradeNumber, "");
    assert.equal(read.cardNumber, "");
    assert.equal(read.bareNumber, undefined);
    assert.equal(read.certNumber, "12345678");
  });
}

test("two bare numbers and no grade words: neither is guessed as the grade", () => {
  const read = label("PSA", "7", "10", "12345678");
  assert.equal(read.gradeNumber, "");
  assert.equal(read.cardNumber, "");
});

test("a marked card number keeps the grade and the number right: #7", () => {
  const read = label("PSA", "#7", "GEM MT 10", "12345678");
  assert.equal(read.gradeNumber, "10");
  assert.equal(read.cardNumber, "7");
});

test("a marked card number keeps the grade and the number right: NO. 7", () => {
  const read = label("PSA", "NO. 7", "GEM MT 10", "12345678");
  assert.equal(read.gradeNumber, "10");
  assert.equal(read.cardNumber, "7");
});

test("with the card number marked, a bare number is still the grade", () => {
  const read = label("PSA", "#7", "10", "12345678");
  assert.equal(read.gradeNumber, "10");
  assert.equal(read.cardNumber, "7");
});

test("a grade printed with its words is never replaced by a bare number", () => {
  for (const lines of [["10", "MINT 9"], ["MINT 9", "10"], ["9.5", "MINT 9"]]) {
    const read = label("PSA", ...lines, "12345678");
    assert.equal(read.gradeNumber, "9", lines.join(" / "));
  }
});

test("a cert number is never the card number or the grade", () => {
  const read = label("PSA", "7", "GEM MT 10", "12345678");
  assert.notEqual(read.cardNumber, "12345678");
  assert.notEqual(read.gradeNumber, "12345678");
  const bare = label("PSA", "12345678");
  assert.equal(bare.cardNumber, "");
  assert.equal(bare.gradeNumber, "");
  assert.equal(bare.bareNumber, undefined);
  assert.equal(bare.certNumber, "12345678");
});

test("a bare number the same as the grade is not taken as the card number", () => {
  const read = label("PSA", "10", "GEM MT 10", "12345678");
  assert.equal(read.gradeNumber, "10");
  assert.equal(read.cardNumber, "");
});

test("a bare number outside the label's own lines is not taken as the card number", () => {
  // The 7 reads after the cert: most likely a jersey number on the card inside the case.
  const read = label("PSA", "GEM MT 10", "12345678", "7");
  assert.equal(read.gradeNumber, "10");
  assert.equal(read.cardNumber, "");
});

test("a number on the grader's own line is the grade", () => {
  const read = readSlabLabel(["PSA 9", ...CARD, "12345678"]);
  assert.equal(read.gradeNumber, "9");
  assert.equal(read.cardNumber, "");
  const both = readSlabLabel(["PSA 9", ...CARD, "7", "12345678"]);
  assert.equal(both.gradeNumber, "9");
  assert.equal(both.cardNumber, "7");
});

test("a longer bare number already kept aside stays, beside a bare 7", () => {
  const read = label("PSA", "238", "7", "GEM MT 10", "12345678");
  assert.equal(read.gradeNumber, "10");
  assert.equal(read.cardNumber, "");
  assert.equal(read.bareNumber, "238");
  assert.equal(read.bareNumberBaseOnly, undefined);
});
