import "@/lib/test/server-only-stub";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { installFakeCompsBackend, trawlRow, type FakeCompsBackend } from "@/lib/test/fake-comps-backend";
import { resolvePriceRead, saleDayLabel, shortPriceText } from "@/lib/value/price-fallback";
import { getSoldComps } from "./index";
import { lastKnownSale } from "./last-known-sale";
import { buildQueryKey } from "./query-key";
import type { CleanedSale, SoldCompCard } from "./types";

const DAY = 86_400_000;
const ago = (days: number, now = Date.now()) => new Date(now - days * DAY).toISOString();
const TITLE = "2023-24 Panini Prizm Victor Wembanyama #136 Pink Ice";
const card: SoldCompCard = {
  id: "fixture-last-known", playerName: "Victor Wembanyama", year: 2023, yearLabel: "2023-24", setBrand: "Panini Prizm",
  cardNumber: "136", parallel: "Pink Ice", conditionType: "raw", grade: "Raw",
};
const sale = (itemId: string, price: number, days: number, over: Partial<CleanedSale> = {}): CleanedSale => ({
  itemId, title: TITLE, price, currency: "USD", soldAt: ago(days), grader: null, grade: null, url: "", ...over,
});

describe("the last known sale", () => {
  const batch = (sales: CleanedSale[]) => ({ sales, fetchedAt: ago(20) });

  it("is the newest one too old to look up again", () => {
    assert.equal(lastKnownSale(card, batch([sale("a", 900, 140), sale("b", 1000, 110)]))?.itemId, "b");
  });
  it("is never a sale the search should still have found: it may have been undone", () => {
    assert.equal(lastKnownSale(card, batch([sale("a", 900, 30)])), null);
  });
  it("is never over a year old, never undated, and never another card's", () => {
    assert.equal(lastKnownSale(card, batch([sale("a", 900, 366)])), null);
    assert.equal(lastKnownSale(card, { sales: [sale("a", 900, 0, { soldAt: ago(120) })], fetchedAt: ago(120) }), null);
    assert.equal(lastKnownSale(card, batch([sale("a", 900, 120, { title: "2023-24 Panini Prizm Victor Wembanyama #136 Silver" })])), null);
    assert.equal(lastKnownSale(card, null), null);
  });
});

describe("a refresh that finds nothing new", () => {
  let backend: FakeCompsBackend;
  beforeEach(() => {
    backend = installFakeCompsBackend();
  });
  afterEach(() => backend.restore());
  const save = (sales: CleanedSale[], fetchedAt: string) => {
    backend.cache = sales.map((row) => ({
      card_id: card.id, query_key: buildQueryKey(card), item_id: row.itemId, title: row.title, price: row.price, currency: row.currency,
      sold_at: row.soldAt, grader: null, grade: null, url: null, fetched_at: fetchedAt,
    }));
  };
  const prices = async () => {
    const result = await getSoldComps(card);
    assert.ok(result.ok);
    return result.payload.comps.map((comp) => comp.soldPrice);
  };

  it("keeps the last sale, on this refresh and on every one after", async () => {
    save([sale("a", 900, 140), sale("b", 1000, 110)], ago(20));
    assert.deepEqual(await prices(), [1000]);
    assert.deepEqual(await prices(), [1000], "the saved answer says the same");
    for (const row of backend.cache) row.fetched_at = ago(2);
    assert.deepEqual(await prices(), [1000], "and so does the next refresh");
    assert.equal(backend.cache.length, 1);
  });
  it("steps aside for a new sale", async () => {
    save([sale("b", 1000, 110)], ago(20));
    backend.trawlResults = [{ ...trawlRow("new", TITLE, 750, 1), date_sold: ago(3) }];
    assert.deepEqual(await prices(), [750]);
  });
  it("still says no sales when there never was one", async () => {
    assert.deepEqual(await prices(), []);
    assert.equal(backend.cache[0]?.item_id, "__empty__");
  });
  it("makes no extra lookup", async () => {
    await prices();
    const without = backend.trawlCalls;
    save([sale("b", 1000, 110)], ago(20));
    await prices();
    assert.equal(backend.trawlCalls - without, without);
  });
});

describe("how an old sale reads", () => {
  const now = new Date("2027-01-10T12:00:00Z");
  it("names the year once it's last year's and out of the usual window", () => {
    assert.equal(saleDayLabel("2026-08-12T00:00:00Z", now), "Aug 12, 2026");
    assert.equal(saleDayLabel("2026-12-20T00:00:00Z", now), "Dec 20");
    assert.equal(saleDayLabel("2026-08-12T00:00:00Z", new Date("2026-12-22T12:00:00Z")), "Aug 12");
    const read = resolvePriceRead({ value: { status: "ok", median: 1000, low: 1000, high: 1000, nSales: 1, matchedAt: null }, exactSales: [{ price: 1000, soldAt: "2026-08-12T00:00:00Z" }], now });
    assert.equal(read.text, "Last sold $1,000.00 on Aug 12, 2026");
    assert.equal(shortPriceText(read.kind, read.text), "$1,000 · Aug 12, 2026");
  });
});
