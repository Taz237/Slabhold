import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SimilarAside } from "@/components/card-page/value-head";
import {
  cardPagePrice,
  feedChipPrice,
  NO_SALES_FOUND_LABEL,
  pickSimilarOffer,
  resolvePriceRead,
  similarRelation,
  type SimilarCandidate,
} from "@/lib/value/price-fallback";
import type { CardValueResult, CardValueSimilar } from "@/lib/value/types";

/** The card from the report: a raw 2026-27 Topps Labaron Philon Jr. #277 Gold Sandglitter. */
const PHILON = {
  id: "philon-gold-sandglitter",
  playerName: "Labaron Philon Jr.",
  year: 2026,
  yearLabel: "2026-27",
  setBrand: "Topps",
  cardNumber: "277",
  parallel: "Sandglitter Gold",
  grade: null,
};

function cousin(partial: Partial<SimilarCandidate> & Pick<SimilarCandidate, "id">): SimilarCandidate {
  return {
    username: "maya",
    playerName: "Labaron Philon Jr.",
    year: 2026,
    yearLabel: "2026-27",
    setBrand: "Topps",
    cardNumber: "277",
    parallel: "Sandglitter Gold",
    grade: null,
    sales: [
      { price: 16.36, soldAt: "2026-12-01T00:00:00.000Z" },
      { price: 18, soldAt: "2026-12-02T00:00:00.000Z" },
      { price: 20, soldAt: "2026-12-03T00:00:00.000Z" },
    ],
    ...partial,
  };
}

/** What the page got before the fix: another collector's Black copy, offered as "Similar cards". */
const BLACK_OFFER: CardValueSimilar = {
  href: "/u/maya/cards/black",
  detail: "Black · Raw",
  priceText: "$16.36–$20.00 from 3 sales",
  reason: "parallel",
};

const GRADE_OFFER: CardValueSimilar = {
  href: "/u/maya/cards/psa10",
  detail: "Sandglitter Gold · PSA 10",
  priceText: "$90.00–$120.00 from 3 sales",
  reason: "grade",
};

function noSales(similar: CardValueSimilar | null): CardValueResult {
  return { status: "no_sales", median: null, low: null, high: null, nSales: 0, matchedAt: null, sales: [], similar };
}

describe("a parallel never borrows another color's sales", () => {
  it("does not treat a Black copy as similar to a Gold Sandglitter", () => {
    assert.equal(similarRelation(PHILON, cousin({ id: "black", parallel: "Black" })), null);
    assert.equal(similarRelation(PHILON, cousin({ id: "plain", parallel: "Sandglitter" })), null);
    assert.equal(similarRelation(PHILON, cousin({ id: "sgblack", parallel: "Sandglitter Black" })), null);
    assert.equal(similarRelation(PHILON, cousin({ id: "base", parallel: "Base" })), null);
  });

  it("offers nothing when the only public copies are other parallels", () => {
    const offer = pickSimilarOffer(PHILON, [
      cousin({ id: "black", parallel: "Black" }),
      cousin({ id: "base", parallel: "Base", grade: "PSA 10" }),
    ]);
    assert.equal(offer, null);
  });

  it("does not borrow last year's card in another parallel either", () => {
    const offer = pickSimilarOffer(PHILON, [
      cousin({ id: "older-black", year: 2025, yearLabel: "2025-26", parallel: "Black" }),
    ]);
    assert.equal(offer, null);
  });

  it("still finds the same parallel in another grade, past a busier Black copy", () => {
    const offer = pickSimilarOffer(PHILON, [
      cousin({ id: "black", parallel: "Black" }),
      cousin({ id: "psa10", grade: "PSA 10", sales: [{ price: 90 }, { price: 120 }] }),
    ]);
    assert.equal(offer?.reason, "grade");
    assert.equal(offer?.href, "/u/maya/cards/psa10");
    assert.match(offer?.detail ?? "", /PSA 10/);
    assert.doesNotMatch(offer?.detail ?? "", /Black/);
  });

  it("ignores an older saved Black offer on tiles and chips", () => {
    const read = resolvePriceRead({ value: noSales(BLACK_OFFER), exactSales: [] });
    assert.equal(read.kind, "none");
    assert.equal(read.text, NO_SALES_FOUND_LABEL);
    assert.doesNotMatch(feedChipPrice(read).text, /Black|\$/);

    const grade = resolvePriceRead({ value: noSales(GRADE_OFFER), exactSales: [] });
    assert.equal(grade.kind, "none");
    assert.doesNotMatch(feedChipPrice(grade).text, /PSA 10|\$/);
  });
});

describe("the card page: one set of sales for the value box and Recent sales", () => {
  it("says no sales for the Philon Gold Sandglitter, in both places, with no dollar figure", () => {
    const { read, aside } = cardPagePrice({ value: noSales(BLACK_OFFER), exactSales: [], similar: BLACK_OFFER });
    assert.equal(read.kind, "none");
    assert.equal(read.text, NO_SALES_FOUND_LABEL);
    assert.doesNotMatch(read.text, /\$/);
    assert.equal(aside, null);
  });

  it("never makes a similar card the value, even one in the same parallel", () => {
    const { read, aside } = cardPagePrice({ value: noSales(GRADE_OFFER), exactSales: [], similar: GRADE_OFFER });
    assert.equal(read.kind, "none");
    assert.equal(read.text, NO_SALES_FOUND_LABEL);
    assert.deepEqual(aside, GRADE_OFFER);
  });

  it("reads the value from the sales on screen, and drops the aside once the card has its own", () => {
    const sales = [
      { price: 40, soldAt: "2026-12-01T00:00:00.000Z" },
      { price: 60, soldAt: "2026-12-02T00:00:00.000Z" },
    ];
    const { read, aside } = cardPagePrice({ value: noSales(GRADE_OFFER), exactSales: sales, similar: GRADE_OFFER });
    assert.equal(read.kind, "range");
    assert.equal(read.text, "$40.00–$60.00 from 2 sales");
    assert.equal(aside, null);
  });

  it("keeps the estimate unchanged for a card with enough sales", () => {
    const value: CardValueResult = { status: "ok", median: 120, low: 90, high: 150, nSales: 5, matchedAt: null };
    const { read, aside } = cardPagePrice({ value, similar: GRADE_OFFER });
    assert.equal(read.kind, "estimate");
    assert.equal(read.text, "$120.00");
    assert.equal(aside, null);
  });

  it("holds the aside back while the sales are still loading", () => {
    const { read, aside } = cardPagePrice({ value: noSales(GRADE_OFFER), similar: GRADE_OFFER });
    assert.notEqual(read.kind, "similar");
    assert.equal(aside, null);
  });
});

describe("the similar cards line", () => {
  it("is labelled, links to that card, and sits outside the value", () => {
    const html = renderToStaticMarkup(createElement(SimilarAside, { offer: GRADE_OFFER }));
    assert.match(html, /data-similar-aside/);
    assert.match(html, /Similar cards/);
    assert.match(html, /href="\/u\/maya\/cards\/psa10"/);
    assert.match(html, /Sandglitter Gold · PSA 10/);
    assert.match(html, /from 3 sales/);
    assert.match(html, /min-h-11/);
  });
});
