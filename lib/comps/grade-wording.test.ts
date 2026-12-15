import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SCAN_DIRECTORY } from "@/lib/players/scan-directory";
import { scanSalesFor } from "@/lib/scan/scan-sales";
import { cardSales } from "./card-sales";
import { gradesMatchCard, parseGradeFromTitle, resolveListingGrade, titleMatchesCard, type MatchCard } from "./match";
import type { TrawlSoldResult } from "./types";

/**
 * Pricing fix 11: the grade reader reads PSA's own label wording ("PSA GEM MT 10") as PSA 10.
 * Every other grader reads as before, and graded and raw never mix. Titles are made up.
 */

const CARD: MatchCard = {
  playerName: "Jane Example",
  year: 2022,
  yearLabel: "2022",
  setBrand: "Panini Prizm",
  cardNumber: "77",
  conditionType: "graded",
  grade: "PSA 10",
};
const RAW: MatchCard = { ...CARD, conditionType: "raw", grade: "Raw" };
const T = "2022 Panini Prizm Jane Example #77";

/** A listing with no grading details: the grade comes from the title alone. */
function bare(title: string, price = 50): TrawlSoldResult {
  return {
    title,
    sale_price: price,
    shipping_price: null,
    currency: "USD",
    condition: "",
    condition_raw: null,
    date_sold: "2026-11-10T18:00:00.000Z",
    buying_format: "Auction",
    item_id: `grade-${price}-${title.length}`,
    item_link: "",
    image_url: null,
    details: null,
  };
}

const PSA_WORDINGS = [`${T} PSA GEM MT 10`, `${T} PSA Gem Mint 10`, `${T} PSA GEM-MT 10`, `${T} psa gem mint 10 rookie`];

describe("PSA's label wording reads as PSA 10", () => {
  for (const title of PSA_WORDINGS) {
    it(`"${title}"`, () => {
      assert.deepEqual(parseGradeFromTitle(title), { grader: "PSA", grade: "10" });
      assert.deepEqual(resolveListingGrade(bare(title)), { grader: "PSA", grade: "10" });
    });
  }
});

describe("every other wording reads as before", () => {
  it("BGS 9.5, SGC 10, CGC 9, PSA 9 and PSA10", () => {
    assert.deepEqual(parseGradeFromTitle(`${T} BGS 9.5`), { grader: "BGS", grade: "9.5" });
    assert.deepEqual(parseGradeFromTitle(`${T} SGC 10`), { grader: "SGC", grade: "10" });
    assert.deepEqual(parseGradeFromTitle(`${T} CGC 9`), { grader: "CGC", grade: "9" });
    assert.deepEqual(parseGradeFromTitle(`${T} PSA 9`), { grader: "PSA", grade: "9" });
    assert.deepEqual(parseGradeFromTitle(`${T} PSA10`), { grader: "PSA", grade: "10" });
  });

  it("no new grader rules: BGS Gem Mint 9.5 still reads as no grade from the title", () => {
    assert.equal(parseGradeFromTitle(`${T} BGS Gem Mint 9.5`), null);
  });

  it("a title with no grade reads as none", () => {
    assert.equal(parseGradeFromTitle(`${T} Rookie RC`), null);
    assert.equal(parseGradeFromTitle(`${T} Gem Mint`), null);
  });
});

describe("graded and raw never mix", () => {
  it("PSA 9 does not match a PSA 10 card", () => {
    const { grader, grade } = resolveListingGrade(bare(`${T} PSA 9`));
    assert.equal(gradesMatchCard(CARD, grader, grade, `${T} PSA 9`), false);
  });

  it("a raw card rejects every PSA wording, on the card page and in the scanner's filter", () => {
    for (const title of PSA_WORDINGS) {
      assert.equal(gradesMatchCard(RAW, null, null, title), false, title);
      assert.equal(titleMatchesCard(title, RAW), false, title);
      assert.equal(cardSales(RAW, [bare(title)]).count, 0, title);
    }
    const scanned = scanSalesFor({ playerName: "Jane Example", cardNumber: "77", serialRun: null, yearLabel: "2022" }, { grade: "Raw", setBrand: "Panini Prizm" }, PSA_WORDINGS.map((title, index) => bare(title, 50 + index)), SCAN_DIRECTORY);
    assert.equal(scanned.kept.length, 0);
  });

  it("a PSA GEM MT 10 title with no grading details counts for a PSA 10 card", () => {
    const priced = cardSales(CARD, [bare(`${T} PSA GEM MT 10`, 50), bare(`${T} PSA 10`, 52)]);
    assert.equal(priced.count, 2);
    const scanned = scanSalesFor({ playerName: "Jane Example", cardNumber: "77", serialRun: null, yearLabel: "2022" }, { grade: "PSA 10", setBrand: "Panini Prizm" }, [bare(`${T} PSA GEM MT 10`, 50)], SCAN_DIRECTORY);
    assert.equal(scanned.kept.length, 1);
  });
});
