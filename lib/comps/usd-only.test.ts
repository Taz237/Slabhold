import "@/lib/test/server-only-stub";
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it, mock } from "node:test";
import type { CacheFn } from "@/lib/quick-comp/cache";
import { installFakeCompsBackend, trawlRow, type FakeCompsBackend } from "@/lib/test/fake-comps-backend";
import { cardSales } from "./card-sales";
import { matchComps, type MatchCard } from "./match";
import { buildQueryKey } from "./query-key";
import { sharedCompValue } from "./shared-value";
import type { SoldCompCard, TrawlSoldResult } from "./types";

// The sales here are from fall 2026. The clock stands still at that time, so neither the 90-day
// rule nor a new year changes what these tests expect.
mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-10-22T12:00:00.000Z") });

/**
 * A sold price that is not in US dollars is never counted or shown as US dollars. It is left out,
 * never converted. Every card, title and price here is made up; nothing is fetched.
 */

const TITLE = "2023-24 Panini Prizm Victor Wembanyama #136";

const card: SoldCompCard & MatchCard = {
  id: "fixture-card-usd-only",
  playerName: "Victor Wembanyama",
  year: 2023,
  yearLabel: "2023-24",
  setBrand: "Panini Prizm",
  cardNumber: "136",
  parallel: "Base",
  conditionType: "raw",
  grade: "Raw",
};

/** A listing whose own label and whose sale's label are both set. */
function row(id: string, price: number, day: number, listing?: string | null, sale: string | null | undefined = listing): TrawlSoldResult {
  const base = trawlRow(id, TITLE, price, day);
  return {
    ...base,
    currency: listing as string,
    details: { ...base.details, sales: [{ date_sold: base.date_sold, sale_price: price, currency: sale }] },
  };
}

function savedRow(id: string, price: number, day: number, currency: string | null, fetchedAt = FETCHED_AT) {
  return {
    card_id: card.id,
    query_key: buildQueryKey(card),
    item_id: id,
    title: TITLE,
    price,
    currency,
    sold_at: `2026-10-${String(day).padStart(2, "0")}T00:00:00.000Z`,
    grader: null,
    grade: null,
    url: null,
    fetched_at: fetchedAt,
  };
}

/** One saved batch: every row in it was fetched at the same moment, as the app saves them. */
const FETCHED_AT = new Date().toISOString();

const US_LABELS = ["$", "USD", "US $", "US$", " usd ", "us  $", "", null];
const OTHER_LABELS = ["AU $", "AUD", "C $", "CAD", "£", "GBP", "EUR", "€", "zł", "dollars"];

/** Three US sales, then newer, pricier ones that are not. */
const MIXED = [
  row("us-1", 10, 1, "$"),
  row("us-2", 12, 2, "USD"),
  row("us-3", 14, 3, "US $"),
  row("au-1", 16.25, 20, "AU $"),
  row("ca-1", 18, 21, "C $"),
  row("uk-1", 19, 22, "GBP"),
];

const prices = (sales: readonly { price: number }[]) => sales.map((sale) => sale.price).sort((a, b) => a - b);

let backend: FakeCompsBackend;

before(() => {
  backend = installFakeCompsBackend();
});

beforeEach(() => {
  backend.cache = [];
  backend.trawlCalls = 0;
  backend.trawlResults = [];
});

after(() => backend.restore());

describe("the main filter", () => {
  it("leaves out an AU $16.25 sale, fresh and saved", () => {
    assert.deepEqual(matchComps(card, [row("au", 16.25, 5, "AU $")]), []);
    const saved = { itemId: "au", title: TITLE, price: 16.25, currency: "AU $", soldAt: "2026-10-05T00:00:00.000Z", grader: null, grade: null, url: "" };
    assert.deepEqual(matchComps(card, [saved]), []);
  });

  it("still counts every US label and a missing one, at the same price", () => {
    for (const label of US_LABELS) {
      assert.deepEqual(prices(matchComps(card, [row("us", 16.25, 5, label)])), [16.25], JSON.stringify(label));
    }
    // An older listing with no sale list of its own.
    assert.deepEqual(prices(matchComps(card, [{ ...row("us", 16.25, 5, "$"), details: null }])), [16.25]);
  });

  it("leaves out every other label, known or not, with or without a sale list", () => {
    for (const label of OTHER_LABELS) {
      assert.deepEqual(matchComps(card, [row("x", 16.25, 5, label)]), [], label);
      assert.deepEqual(matchComps(card, [{ ...row("x", 16.25, 5, label), details: null }]), [], label);
    }
  });

  it("leaves out a sale when its label and its listing's disagree, either way round", () => {
    assert.deepEqual(matchComps(card, [row("x", 16.25, 5, "$", "AU $")]), []);
    assert.deepEqual(matchComps(card, [row("x", 16.25, 5, "AU $", "$")]), []);
    // Only one of them has a label: that one decides.
    assert.deepEqual(matchComps(card, [row("x", 16.25, 5, "AU $", null)]), []);
    assert.deepEqual(matchComps(card, [row("x", 16.25, 5, null, "AU $")]), []);
  });

  it("leaves out a best offer price that is not in US dollars", () => {
    const offer = row("x", 20, 5, "AU $");
    assert.deepEqual(matchComps(card, [{ ...offer, details: { ...offer.details, best_offer_accepted: true, sale_price: 16.25 } }]), []);
  });

  it("a mix gives the price, count, range and dates of the US sales only", () => {
    const mixed = cardSales(card, MIXED);
    assert.deepEqual(mixed, cardSales(card, MIXED.slice(0, 3)));
    assert.equal(mixed.count, 3);
    assert.equal(mixed.median, 12);
    assert.equal(mixed.firstSoldAt, "2026-10-01");
    assert.equal(mixed.lastSoldAt, "2026-10-03");
  });

  it("only non-US sales is no price, never $0", () => {
    const none = sharedCompValue(card, MIXED.slice(3));
    assert.equal(none.count, 0);
    assert.equal(none.median, null);
    assert.equal(none.low, null);
    assert.equal(none.high, null);
  });
});

describe("the card page's lookup", () => {
  it("fresh: prices, charts and saves the US sales only", async () => {
    backend.trawlResults = MIXED;
    const { getSoldComps } = await import("./index");
    const result = await getSoldComps(card);
    assert.ok(result.ok && !result.payload.cached);
    assert.equal(result.payload.count, 3);
    assert.equal(result.payload.median, 12);
    assert.ok(result.payload.history.every((point) => point.value <= 14), "the sales chart");
    // Want alerts go out for these same rows.
    assert.deepEqual(backend.cache.map((item) => item.item_id).sort(), ["us-1", "us-2", "us-3"]);
  });

  it("saved: a batch stored before the fix is filtered on every read", async () => {
    const { getSoldComps } = await import("./index");
    backend.cache = [savedRow("us", 12, 1, "$"), savedRow("old", 13, 2, null), savedRow("au", 16.25, 3, "AU $")];
    const mixed = await getSoldComps(card);
    assert.ok(mixed.ok && mixed.payload.cached);
    assert.deepEqual(mixed.payload.comps.map((comp) => comp.itemId).sort(), ["old", "us"]);

    backend.cache = [savedRow("au", 16.25, 3, "AU $", "2026-01-01T00:00:00.000Z")];
    const stale = await getSoldComps(card, { cacheOnly: true });
    assert.ok(stale.ok);
    assert.equal(stale.payload.count, 0);
    assert.equal(stale.payload.median, null);
    assert.deepEqual(stale.payload.comps, []);
    assert.deepEqual(stale.payload.history, []);
    assert.equal(backend.trawlCalls, 0);
  });

  it("never makes more than 2 searches when the first finds only non-US sales", async () => {
    // A full page of 50, none of them in US dollars: the second search is allowed, a third never is.
    backend.trawlResults = Array.from({ length: 50 }, (_, index) => row(`au-${index}`, 16.25, 1 + (index % 28), "AU $"));
    const { getSoldComps } = await import("./index");
    const result = await getSoldComps(card);
    assert.equal(backend.trawlCalls, 2);
    assert.ok(result.ok);
    assert.equal(result.payload.count, 0);
    assert.equal(result.payload.median, null);
  });
});

describe("other reads of saved sales", () => {
  it("the scan's saved titles drop a non-US sale before its label is lost", async () => {
    backend.cache = [savedRow("us", 12, 1, "$"), savedRow("old", 13, 2, null), savedRow("au", 16.25, 3, "AU $")];
    const { searchCachedSoldTitles } = await import("@/lib/scan/sold-titles-server");
    assert.deepEqual((await searchCachedSoldTitles(card.playerName)).map((title) => title.price), [12, 13]);
  });

  it("the want list and hidden sales read US sales only", async () => {
    backend.cache = [savedRow("us", 12, 1, "$"), savedRow("au", 16.25, 3, "AU $")];
    const { readLatestSoldComps } = await import("./cache");
    assert.deepEqual((await readLatestSoldComps(buildQueryKey(card))).map((sale) => sale.itemId), ["us"]);
  });

  it("tiles, share images and similar cards read US sales only", async () => {
    const { fallbackSales } = await import("@/lib/value/price-batch");
    const rows = [savedRow("us", 12, 1, "$", "t"), savedRow("old", 13, 2, null, "t"), savedRow("au", 16.25, 3, "AU $", "t")];
    assert.deepEqual(prices(fallbackSales(card, rows, new Set())), [12, 13]);
    assert.deepEqual(fallbackSales(card, rows.slice(2), new Set()), []);
  });

  it("Quick Comp counts US sales only, still with 1 search", async () => {
    const { getQuickComp } = await import("@/lib/quick-comp/lookup");
    let calls = 0;
    const run = (results: TrawlSoldResult[]) =>
      getQuickComp(
        { playerName: card.playerName, year: 2023, yearLabel: "2023-24", setBrand: card.setBrand, cardNumber: "136", parallel: "Base", grade: "Raw" },
        "viewer",
        {
          source: () => "trawl",
          hasTrawlKey: () => true,
          fetchSold: async () => {
            calls += 1;
            return { ok: true, body: { site: "", currency: "USD", query: [], count: results.length, credits_charged: 0, results }, rateLimitRemaining: null };
          },
          limits: { consumeDaily: async () => true, consumeHourly: async () => true },
          cache: ((load) => load) as CacheFn,
        },
      );
    const mixed = await run(MIXED);
    assert.ok(mixed.ok, JSON.stringify(mixed));
    assert.equal(mixed.payload.count, 3);
    assert.equal(mixed.payload.median, 12);
    const none = await run(MIXED.slice(3));
    assert.ok(none.ok);
    assert.equal(none.payload.count, 0);
    assert.equal(none.payload.median, null);
    assert.equal(calls, 2);
  });
});
