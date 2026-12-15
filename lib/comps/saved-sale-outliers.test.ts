import "@/lib/test/server-only-stub";
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { installFakeCompsBackend, trawlRow, type FakeCompsBackend } from "@/lib/test/fake-comps-backend";
import { buildQueryKey } from "./query-key";
import { sharedCompValue } from "./shared-value";
import { filterPriceOutliers, middleFifty } from "./stats";
import type { SoldCompCard } from "./types";

/**
 * Fix 7: saved sales get the same price-outlier pass as a fresh answer.
 * The batch is put straight into the fake cache, so it never had a pass.
 * Titles are made up; nothing is fetched.
 */

const TITLE = "2023-24 Panini Prizm Victor Wembanyama #136";

const card: SoldCompCard = {
  id: "fixture-card-saved-outliers",
  playerName: "Victor Wembanyama",
  year: 2023,
  yearLabel: "2023-24",
  setBrand: "Panini Prizm",
  cardNumber: "136",
  parallel: "Base",
  conditionType: "raw",
  grade: "Raw",
};

const CLEAN = [100, 104, 108, 112, 116, 120];
const WILD_LOW = 9;
const WILD_HIGH = 950;

let backend: FakeCompsBackend;

function savedRow(itemId: string, price: number, day: number, fetchedAt: string) {
  return {
    card_id: card.id,
    query_key: buildQueryKey(card),
    item_id: itemId,
    title: TITLE,
    price,
    currency: "USD",
    sold_at: `2026-10-${String(day).padStart(2, "0")}T00:00:00.000Z`,
    grader: null,
    grade: null,
    url: null,
    fetched_at: fetchedAt,
  };
}

function seed(prices: readonly number[], fetchedAt: string) {
  backend.cache = prices.map((price, index) => savedRow(`saved-${index}`, price, index + 1, fetchedAt));
}

before(() => {
  backend = installFakeCompsBackend();
});

beforeEach(() => {
  backend.cache = [];
  backend.trawlCalls = 0;
  backend.trawlResults = [];
});

after(() => backend.restore());

describe("saved sales get the price-outlier pass", () => {
  it("drops one wild high and one wild low sale from a saved batch", async () => {
    seed([WILD_LOW, ...CLEAN, WILD_HIGH], new Date().toISOString());
    const { getSoldComps } = await import("./index");
    const result = await getSoldComps(card);
    assert.equal(backend.trawlCalls, 0, "a saved batch never calls Trawl");
    assert.ok(result.ok && result.payload.cached);
    const prices = result.payload.comps.map((comp) => comp.soldPrice).sort((a, b) => a - b);
    assert.deepEqual(prices, CLEAN);
    const clean = middleFifty(CLEAN);
    assert.equal(result.payload.median, clean.median);
    assert.equal(result.payload.p25, clean.p25);
    assert.equal(result.payload.p75, clean.p75);
    assert.equal(result.payload.count, CLEAN.length);
  });

  it("drops them from an old saved batch read without a lookup too", async () => {
    seed([WILD_LOW, ...CLEAN, WILD_HIGH], "2026-01-01T00:00:00.000Z");
    const { getSoldComps } = await import("./index");
    const result = await getSoldComps(card, { cacheOnly: true });
    assert.equal(backend.trawlCalls, 0);
    assert.ok(result.ok);
    assert.deepEqual(
      result.payload.comps.map((comp) => comp.soldPrice).sort((a, b) => a - b),
      CLEAN,
    );
    assert.equal(result.payload.median, middleFifty(CLEAN).median);
  });

  it("keeps a small saved batch exactly as the existing pass does", async () => {
    // 2 sales: the band would hold only 1, not a strict majority, so both stay.
    seed([100, 900], new Date().toISOString());
    const expected = filterPriceOutliers([{ price: 100 }, { price: 900 }]).map((sale) => sale.price);
    assert.deepEqual(expected, [100, 900]);
    const { getSoldComps } = await import("./index");
    const result = await getSoldComps(card);
    assert.ok(result.ok);
    assert.deepEqual(
      result.payload.comps.map((comp) => comp.soldPrice).sort((a, b) => a - b),
      expected,
    );
  });

  it("a fresh answer and the saved read of it give the same sales and price", async () => {
    backend.trawlResults = [WILD_LOW, 96, ...CLEAN, WILD_HIGH].map((price, index) =>
      trawlRow(`fresh-${index}`, TITLE, price, index + 1),
    );
    const { getSoldComps } = await import("./index");
    const fresh = await getSoldComps(card);
    assert.equal(backend.trawlCalls, 1);
    assert.ok(fresh.ok && !fresh.payload.cached);
    const saved = await getSoldComps(card);
    assert.equal(backend.trawlCalls, 1, "second read is the saved batch");
    assert.ok(saved.ok && saved.payload.cached);
    assert.deepEqual(
      saved.payload.comps.map((comp) => comp.soldPrice).sort((a, b) => a - b),
      fresh.payload.comps.map((comp) => comp.soldPrice).sort((a, b) => a - b),
    );
    assert.equal(saved.payload.median, fresh.payload.median);
    assert.equal(saved.payload.p25, fresh.payload.p25);
    assert.equal(saved.payload.count, fresh.payload.count);
  });

  it("the shared pricing drops wild sales from saved rows given back to it", () => {
    const rows = [WILD_LOW, ...CLEAN, WILD_HIGH].map((price, index) => ({
      itemId: `row-${index}`,
      title: TITLE,
      price,
      currency: "USD",
      soldAt: `2026-10-0${(index % 9) + 1}T00:00:00.000Z`,
      grader: null,
      grade: null,
      url: "",
    }));
    const valued = sharedCompValue(card, rows);
    assert.deepEqual(valued.sales.map((sale) => sale.price).sort((a, b) => a - b), CLEAN);
    assert.equal(valued.median, middleFifty(CLEAN).median);
  });
});
