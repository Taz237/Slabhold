import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { cleanedToCompListings } from "@/lib/comps/map";
import { sharedCompValue, valueFromShownSales } from "@/lib/comps/shared-value";
import type { SoldCompCard, TrawlSoldResult } from "@/lib/comps/types";
import {
  fallbackSales,
  limitBorrowedBatch,
  mergeExactSales,
  type CachedCompRow,
} from "@/lib/value/price-batch";
import { priceReadSpan, resolvePriceRead } from "@/lib/value/price-fallback";
import {
  saleDatesLabel,
  saleSpan,
  saleSpanLabel,
  salesCountLabel,
} from "@/lib/value/sale-span";
import type { CardValueResult } from "@/lib/value/types";

/**
 * Fix 10: every price says how many sales it stands on and when they sold.
 * Titles and prices are made up; nothing is fetched.
 */

describe("sale span label", () => {
  it("names the count and the oldest to the newest day", () => {
    const span = saleSpan([
      { soldAt: "2026-12-01T10:00:00.000Z" },
      { soldAt: "2026-09-12" },
      { soldAt: "2026-10-03" },
      { soldAt: "2026-11-20T23:00:00.000Z" },
      { soldAt: "2026-10-30" },
    ]);
    assert.deepEqual(span, { count: 5, first: "2026-09-12", last: "2026-12-01" });
    assert.equal(saleSpanLabel(span), "5 sales, Sep 12 to Dec 1");
  });

  it("says one sale and its day", () => {
    assert.equal(saleSpanLabel(saleSpan([{ soldAt: "2026-12-01" }])), "1 sale, Dec 1");
  });

  it("says one day when every sale was that day", () => {
    const span = saleSpan([
      { soldAt: "2026-12-01T01:00:00.000Z" },
      { soldAt: "2026-12-01T09:00:00.000Z" },
      { soldAt: "2026-12-01" },
    ]);
    assert.equal(saleSpanLabel(span), "3 sales, Dec 1");
  });

  it("adds the year when the sales cross into a new year", () => {
    const span = saleSpan([{ soldAt: "2025-11-30" }, { soldAt: "2026-12-01" }]);
    assert.equal(saleSpanLabel(span), "2 sales, Nov 30, 2025 to Dec 1");
  });

  it("counts an undated sale but dates the range from the dated ones only", () => {
    const span = saleSpan([
      { soldAt: "2026-09-12" },
      { soldAt: null },
      { soldAt: "" },
      { soldAt: "not a date" },
      { soldAt: "2026-12-01" },
    ]);
    assert.deepEqual(span, { count: 5, first: "2026-09-12", last: "2026-12-01" });
    assert.equal(saleSpanLabel(span), "5 sales, Sep 12 to Dec 1");
  });

  it("is just the count when no sale is dated", () => {
    const span = saleSpan([{ soldAt: null }, {}, { soldAt: "" }, { soldAt: "2026-02-30" }]);
    assert.deepEqual(span, { count: 4, first: null, last: null });
    assert.equal(saleSpanLabel(span), "4 sales");
  });

  it("is empty with no sales, so the no-sales words stand alone", () => {
    assert.equal(saleSpanLabel(saleSpan([])), "");
    assert.equal(saleSpanLabel(null), "");
    assert.equal(salesCountLabel(0), "");
  });

  it("has a short form for tiles", () => {
    assert.equal(salesCountLabel(1), "1 sale");
    assert.equal(salesCountLabel(5), "5 sales");
    assert.equal(saleDatesLabel({ first: "2026-09-12", last: "2026-12-01" }), "Sep 12 to Dec 1");
  });
});

function value(partial: Partial<CardValueResult>): CardValueResult {
  return { status: "ok", median: null, low: null, high: null, nSales: 0, matchedAt: null, ...partial };
}

describe("priceReadSpan follows the read", () => {
  it("an estimate on the card page dates the sales it priced", () => {
    const exactSales = [
      { price: 40, soldAt: "2026-09-12" },
      { price: 42, soldAt: "2026-10-01" },
      { price: 44, soldAt: "2026-12-01" },
    ];
    const input = { value: value({ median: 42, low: 41, high: 43, nSales: 3 }), exactSales };
    assert.equal(resolvePriceRead(input).kind, "estimate");
    assert.equal(saleSpanLabel(priceReadSpan(input)), "3 sales, Sep 12 to Dec 1");
  });

  it("a stored estimate with no list is the stored count, with no dates", () => {
    const input = { value: value({ median: 42, low: 41, high: 43, nSales: 7 }) };
    assert.deepEqual(priceReadSpan(input), { count: 7, first: null, last: null });
    assert.equal(saleSpanLabel(priceReadSpan(input)), "7 sales");
  });

  it("a last sale is 1 sale and its day", () => {
    const input = { value: value({ median: 38, nSales: 1 }), exactSales: [{ price: 38, soldAt: "2026-12-02" }] };
    assert.equal(resolvePriceRead(input).kind, "last_sale");
    assert.equal(saleSpanLabel(priceReadSpan(input)), "1 sale, Dec 2");
  });

  it("a range from stored sales uses those sales", () => {
    const input = {
      value: value({
        status: "no_sales",
        sales: [
          { price: 31, soldAt: "2026-11-30" },
          { price: 80, soldAt: "2026-12-01" },
        ],
      }),
    };
    assert.equal(resolvePriceRead(input).kind, "range");
    assert.equal(saleSpanLabel(priceReadSpan(input)), "2 sales, Nov 30 to Dec 1");
  });

  it("no sales: no line", () => {
    const input = { value: value({ status: "no_sales" }), exactSales: [] };
    assert.equal(resolvePriceRead(input).kind, "none");
    assert.equal(priceReadSpan(input), null);
  });

  it("a status (value updating, unavailable): no line", () => {
    assert.equal(priceReadSpan({ value: value({ status: "unavailable" }) }), null);
  });
});

const CARD: SoldCompCard = {
  id: "fixture-card-sale-span",
  playerName: "Casey Hold",
  year: 2011,
  yearLabel: "2011",
  setBrand: "Slabhold",
  cardNumber: "12",
  parallel: "Pink",
  conditionType: "raw",
  grade: "Raw",
};
const TITLE = "2011 Slabhold Casey Hold Pink #12";

function trawl(itemId: string, title: string, price: number, soldAt: string): TrawlSoldResult {
  return {
    title,
    sale_price: price,
    shipping_price: 0,
    currency: "USD",
    condition: "used",
    condition_raw: "Pre-Owned",
    date_sold: soldAt,
    buying_format: "Buy It Now",
    item_id: itemId,
    item_link: `https://example.test/${itemId}`,
    image_url: null,
  };
}

describe("the count matches the sales the price was worked out from", () => {
  it("leaves out a title for another parallel and a wild price", () => {
    const comps = [
      trawl("a", TITLE, 100, "2026-09-12T00:00:00.000Z"),
      trawl("b", TITLE, 104, "2026-10-01T00:00:00.000Z"),
      trawl("c", TITLE, 108, "2026-10-20T00:00:00.000Z"),
      trawl("d", TITLE, 112, "2026-11-05T00:00:00.000Z"),
      trawl("e", TITLE, 116, "2026-12-01T00:00:00.000Z"),
      // Another parallel, newest of all: dropped by the title matcher.
      trawl("f", "2011 Slabhold Casey Hold Gold #12", 900, "2026-12-10T00:00:00.000Z"),
      // A wild price, oldest of all: dropped by the outlier pass.
      trawl("g", TITLE, 5000, "2026-08-01T00:00:00.000Z"),
    ];
    const priced = sharedCompValue(CARD, comps);
    assert.equal(priced.count, 5);

    // The card page prices the list it shows, then reads it.
    const listings = cleanedToCompListings(priced.sales);
    const shown = valueFromShownSales(listings);
    const exactSales = listings.map((comp) => ({ price: comp.soldPrice, soldAt: comp.soldDate }));
    const input = { value: shown, exactSales };
    assert.equal(resolvePriceRead(input).kind, "estimate");
    const span = priceReadSpan(input);
    assert.equal(span?.count, priced.count);
    assert.equal(span?.count, shown.nSales);
    assert.equal(saleSpanLabel(span), "5 sales, Sep 12 to Dec 1");
  });

  it("a borrowed sale past 90 days is not counted or dated", () => {
    const now = new Date("2026-12-14T15:30:00.000Z");
    const row = (item: string, price: number, soldAt: string): CachedCompRow => ({
      item_id: item,
      title: TITLE,
      price,
      sold_at: soldAt,
      fetched_at: "2026-12-14T12:00:00.000Z",
    });
    const own = fallbackSales(CARD, [row("own-1", 40, "2026-11-30T00:00:00.000Z")], new Set());
    const borrowed = fallbackSales(
      CARD,
      limitBorrowedBatch(
        [
          row("copy-1", 44, "2026-12-01T00:00:00.000Z"),
          // 200 days old: left out of a borrowed batch.
          row("copy-old", 20, "2026-05-28T00:00:00.000Z"),
          // No sold date: left out of a borrowed batch.
          row("copy-undated", 50, ""),
        ],
        now,
      ),
      new Set(),
    );
    const sales = mergeExactSales(new Set(), [own, borrowed]);
    assert.equal(sales.length, 2);

    const input = { value: value({ status: "no_sales", sales }) };
    const read = resolvePriceRead(input);
    assert.equal(read.kind, "range");
    assert.match(read.text, /from 2 sales$/);
    assert.equal(saleSpanLabel(priceReadSpan(input, read)), "2 sales, Nov 30 to Dec 1");
  });
});
