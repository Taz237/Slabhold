import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { cardSales, listingsFromTitles, poolListings } from "./card-sales";
import type { MatchCard } from "./match";
import type { TrawlSoldResult } from "./types";

/**
 * Pricing fix 8: one function prices a card's sold listings for the scanner sheet and the card
 * page. Every card and sale here is made up; nothing is fetched.
 */

const CARD: MatchCard = {
  playerName: "Victor Wembanyama",
  year: 2023,
  yearLabel: "2023-24",
  setBrand: "Panini Prizm",
  cardNumber: "136",
  parallel: "Base",
  conditionType: "raw",
  grade: "Raw",
};

const TITLE = "2023-24 Panini Prizm Victor Wembanyama #136 RC";

function listing(id: string, title: string, price: number, day: string): TrawlSoldResult {
  return {
    title,
    sale_price: price,
    shipping_price: null,
    currency: "USD",
    condition: "Ungraded",
    condition_raw: null,
    date_sold: `${day}T18:00:00.000Z`,
    buying_format: "Auction",
    item_id: id,
    item_link: "",
    image_url: null,
    details: { grading: { graded: false, grader: null, grade: null, condition: null } },
  };
}

describe("poolListings: every source as one list, each sale once", () => {
  it("drops a second copy by its real listing id", () => {
    const a = listing("ebay-1", TITLE, 40, "2026-11-01");
    const again = { ...a, title: `${TITLE} Spurs` };
    const pool = poolListings([a], [again, listing("ebay-2", TITLE, 42, "2026-11-02")]);
    assert.deepEqual(pool.map((item) => item.item_id), ["ebay-1", "ebay-2"]);
  });

  it("drops a saved title that is the same sale by title, day and price", () => {
    const live = [listing("ebay-1", TITLE, 40, "2026-11-01")];
    // Quick Comp's cache and the saved titles keep no id: the same sale, typed the same.
    const quick = listingsFromTitles([{ title: TITLE, price: 40, soldAt: "2026-11-01T02:00:00.000Z" }]);
    const saved = listingsFromTitles([{ title: `  ${TITLE.toUpperCase()} `, price: 40, soldAt: "2026-11-01" }]);
    assert.equal(poolListings(live, quick, saved).length, 1);
  });

  it("keeps two sales with the same title on different days or at different prices", () => {
    const saved = listingsFromTitles([
      { title: TITLE, price: 40, soldAt: "2026-11-01" },
      { title: TITLE, price: 40, soldAt: "2026-11-02" },
      { title: TITLE, price: 41, soldAt: "2026-11-02" },
    ]);
    assert.equal(poolListings(saved).length, 3);
  });

  it("never treats a made-up id as a real one", () => {
    const quick = listingsFromTitles([{ title: TITLE, price: 40, soldAt: "2026-11-01" }]);
    const saved = listingsFromTitles([{ title: `${TITLE} Spurs`, price: 44, soldAt: "2026-11-03" }]);
    // Both read "pool-0-…" style ids from their own index: different sales, both kept.
    assert.equal(poolListings(quick, saved).length, 2);
  });

  it("is empty for no sources, or empty ones", () => {
    assert.deepEqual(poolListings(), []);
    assert.deepEqual(poolListings([], null, undefined), []);
  });
});

describe("cardSales: the card page's matcher, then one outlier pass", () => {
  it("prices the sales that are this card, with the first and last sale dates", () => {
    const priced = cardSales(CARD, [
      listing("a", TITLE, 40, "2026-10-01"),
      listing("b", TITLE, 42, "2026-10-15"),
      listing("c", TITLE, 44, "2026-11-01"),
      listing("d", "2023-24 Panini Prizm Victor Wembanyama #136 Silver RC", 400, "2026-11-02"),
    ]);
    assert.equal(priced.count, 3);
    assert.equal(priced.median, 42);
    assert.equal(priced.firstSoldAt, "2026-10-01");
    assert.equal(priced.lastSoldAt, "2026-11-01");
    assert.equal(priced.unclean, false);
  });

  it("runs the outlier pass once: a wild price is out of the value, the count and the dates", () => {
    const priced = cardSales(CARD, [
      listing("a", TITLE, 40, "2026-10-01"),
      listing("b", TITLE, 42, "2026-10-15"),
      listing("c", TITLE, 44, "2026-11-01"),
      listing("d", TITLE, 46, "2026-11-20"),
      listing("e", TITLE, 900, "2026-12-10"),
    ]);
    assert.equal(priced.count, 4);
    assert.deepEqual(priced.sales.map((sale) => sale.price), [40, 42, 44, 46]);
    assert.equal(priced.lastSoldAt, "2026-11-20");
  });

  it("says nothing for no listings", () => {
    const priced = cardSales(CARD, []);
    assert.equal(priced.count, 0);
    assert.equal(priced.median, null);
    assert.equal(priced.firstSoldAt, null);
    assert.equal(priced.lastSoldAt, null);
    assert.equal(priced.unclean, false);
  });

  it("says nothing when every listing is dropped", () => {
    const priced = cardSales(CARD, [
      listing("a", "2023-24 Panini Prizm Victor Wembanyama #136 Silver RC", 400, "2026-11-02"),
      listing("b", "Lot of 2 2023-24 Panini Prizm Victor Wembanyama #136", 80, "2026-11-03"),
    ]);
    assert.equal(priced.count, 0);
    assert.equal(priced.median, null);
  });

  it("marks 2 sales more than 10x apart unclean, and 2 close ones clean", () => {
    assert.equal(cardSales(CARD, [listing("a", TITLE, 3, "2026-11-01"), listing("b", TITLE, 45, "2026-11-02")]).unclean, true);
    assert.equal(cardSales(CARD, [listing("a", TITLE, 30, "2026-11-01"), listing("b", TITLE, 45, "2026-11-02")]).unclean, false);
  });
});
