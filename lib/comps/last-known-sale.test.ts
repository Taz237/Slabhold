import "@/lib/test/server-only-stub";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { installFakeCompsBackend, trawlRow, type FakeCompsBackend } from "@/lib/test/fake-comps-backend";
import { resolvePriceRead, saleDayLabel, shortPriceText } from "@/lib/value/price-fallback";
import { getSoldComps } from "./index";
import { isKeptSale, lastKnownSale } from "./last-known-sale";
import { recentSales, withoutOldBesideNew } from "./match";
import { writeSoldCompsCache } from "./cache";
import { buildQueryKey } from "./query-key";
import { sharedCompValue } from "./shared-value";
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
  it("is never one the owner flagged: the good one behind it is kept", () => {
    assert.equal(lastKnownSale(card, batch([sale("bad", 9000, 100), sale("good", 1000, 130)]), new Set(["bad"]))?.itemId, "good");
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
  it("is never lost to a read that failed: nothing is saved over it", async () => {
    save([sale("b", 1000, 110)], ago(20));
    const before = structuredClone(backend.cache);
    const real = globalThis.fetch;
    let reads = 0;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      // The first read is the 6-hour cache check. The next is the batch about to be replaced.
      if (url.includes("sold_comps_cache") && (init?.method ?? "GET") === "GET" && url.includes("limit=1") && (reads += 1) > 1) return new Response(JSON.stringify({ message: "down" }), { status: 500 });
      return real(input, init);
    }) as typeof fetch;
    try {
      assert.equal((await getSoldComps(card)).ok, false);
    } finally {
      globalThis.fetch = real;
    }
    assert.deepEqual(backend.cache, before);
  });
  it("is never lost to a save that failed", async () => {
    save([sale("b", 1000, 110)], ago(20));
    const before = structuredClone(backend.cache);
    const real = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) =>
      (init?.method ?? "GET") === "POST" && String(input).includes("sold_comps_cache") ? new Response(JSON.stringify({ message: "down" }), { status: 500 }) : real(input, init)) as typeof fetch;
    try {
      await getSoldComps(card);
    } finally {
      globalThis.fetch = real;
    }
    assert.deepEqual(backend.cache, before);
  });
  it("survives two refreshes at once: neither clears what the other just saved", async () => {
    save([sale("b", 1000, 110)], ago(20));
    const real = globalThis.fetch;
    const waiting: (() => void)[] = [];
    // Hold every cleanup until both refreshes have saved.
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if ((init?.method ?? "GET") === "DELETE") {
        await new Promise<void>((resolve) => {
          waiting.push(resolve);
          if (waiting.length === 2) waiting.forEach((go) => go());
        });
      }
      return real(input, init);
    }) as typeof fetch;
    try {
      const first = getSoldComps(card);
      await new Promise((resolve) => setTimeout(resolve, 5));
      await Promise.all([first, writeSoldCompsCache(card.id, buildQueryKey(card), [sale("b", 1000, 110)])]);
    } finally {
      globalThis.fetch = real;
    }
    assert.equal(backend.cache.filter((row) => row.item_id === "b").length > 0, true);
  });
  it("still saves where the database has no unique rule", async () => {
    const real = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) =>
      String(input).includes("on_conflict") ? new Response(JSON.stringify({ message: "no unique constraint", code: "42P10" }), { status: 400 }) : real(input, init)) as typeof fetch;
    try {
      backend.trawlResults = [{ ...trawlRow("new", TITLE, 750, 1), date_sold: ago(3) }];
      assert.deepEqual(await prices(), [750]);
    } finally {
      globalThis.fetch = real;
    }
    assert.equal(backend.cache.some((row) => row.item_id === "new"), true);
  });
  it("makes no extra lookup", async () => {
    await prices();
    const without = backend.trawlCalls;
    save([sale("b", 1000, 110)], ago(20));
    await prices();
    assert.equal(backend.trawlCalls - without, without);
  });
});

describe("the scanner", () => {
  it("skips a kept sale, and only that", () => {
    assert.equal(isKeptSale(ago(120), ago(1)), true);
    assert.equal(isKeptSale(ago(120), ago(60)), false);
    assert.equal(isKeptSale(null, ago(1)), false);
    assert.equal(isKeptSale(ago(120), null), false);
  });
});

describe("old and new sales", () => {
  it("never share a price: the old one steps aside", () => {
    assert.deepEqual(recentSales([sale("old", 1000, 300), sale("new", 500, 3), sale("mid", 550, 80)]).map((row) => row.itemId), ["new", "mid"]);
    assert.deepEqual(sharedCompValue(card, [sale("old", 1000, 300), sale("new", 500, 3)]).sales.map((row) => row.price), [500]);
    assert.deepEqual(withoutOldBesideNew([sale("kept", 1000, 120), sale("new", 500, 40)]).map((row) => row.itemId), ["new"], "80 days apart, but one is over 90 days old");
    assert.equal(withoutOldBesideNew([sale("kept", 1000, 120)]).length, 1);
    assert.equal(recentSales([sale("a", 1, 300), sale("b", 2, 340)]).length, 2, "one search's own sales stay together");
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
