import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { messagePreviewPriceLabel } from "@/lib/offers/open-to-offers";
import { cardPagePrice, feedChipPrice, NO_SALES_FOUND_LABEL, resolvePriceRead, tilePriceText } from "@/lib/value/price-fallback";
import type { CardValueResult, CardValueSimilar } from "@/lib/value/types";

/** The same card in another grade: the closest thing to a real comp, and still not this card's price. */
const GRADE_OFFER: CardValueSimilar = {
  href: "/u/maya/cards/psa10",
  detail: "Sandglitter Gold · PSA 10",
  priceText: "$90.00–$120.00 from 3 sales",
  reason: "grade",
};

/** The same parallel a year away. */
const YEAR_OFFER: CardValueSimilar = {
  href: "/u/maya/cards/older",
  detail: "2025-26 · Sandglitter Gold · Raw",
  priceText: "$12.00–$18.00 from 2 sales",
  reason: "year",
};

function noSales(similar: CardValueSimilar | null): CardValueResult {
  return { status: "no_sales", median: null, low: null, high: null, nSales: 0, matchedAt: null, sales: [], similar };
}

function source(path: string): string {
  return readFileSync(join(process.cwd(), path), "utf8");
}

describe("tiles, chips and previews never put a similar card in the price slot", () => {
  it("says no sales yet, with no dollar figure, for a card that only has a similar card", () => {
    assert.equal(NO_SALES_FOUND_LABEL, "No sales yet");
    for (const offer of [GRADE_OFFER, YEAR_OFFER]) {
      const read = resolvePriceRead({ value: noSales(offer) });
      assert.equal(read.kind, "none");
      assert.equal(read.text, "No sales yet");
      for (const text of [feedChipPrice(read).text, tilePriceText(read), tilePriceText(read, true)]) {
        assert.equal(text, "No sales yet");
        assert.doesNotMatch(text, /\$|Similar|PSA|2025/);
      }
    }
  });

  it("message previews say the same", () => {
    assert.equal(messagePreviewPriceLabel(noSales(GRADE_OFFER), "2026-01-01T00:00:00.000Z"), "No sales yet");
  });

  it("no price read is ever a similar card", () => {
    const fallback = source("lib/value/price-fallback.ts");
    assert.doesNotMatch(fallback, /kind: "similar"/);
    for (const path of [
      "components/collection-grid.tsx",
      "components/profile-card-grid.tsx",
      "components/profile/spotlight-carousel.tsx",
      "lib/social/use-attachment-label.ts",
      "lib/offers/open-to-offers.ts",
    ]) {
      assert.doesNotMatch(source(path), /similar/i, path);
    }
  });

  it("keeps a card's own sales unchanged", () => {
    const estimate = resolvePriceRead({ value: { status: "ok", median: 120, low: 90, high: 150, nSales: 5, matchedAt: null, similar: GRADE_OFFER } });
    assert.equal(tilePriceText(estimate, true), "Est. $120.00");
    const range = resolvePriceRead({ value: { ...noSales(GRADE_OFFER), sales: [{ price: 40 }, { price: 60 }] } });
    assert.equal(feedChipPrice(range).text, "$40.00–$60.00 from 2 sales");
  });
});

describe("the card page still shows a similar card beside the value, labelled", () => {
  it("a year-away card keeps its year in the label and is never the value", () => {
    const { read, aside } = cardPagePrice({ value: noSales(YEAR_OFFER), exactSales: [], similar: YEAR_OFFER });
    assert.equal(read.kind, "none");
    assert.equal(read.text, "No sales yet");
    assert.deepEqual(aside, YEAR_OFFER);
    assert.match(aside?.detail ?? "", /^2025-26 · /);
  });
});
