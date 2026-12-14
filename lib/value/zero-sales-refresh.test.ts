import "@/lib/test/server-only-stub";
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { buildQueryKey } from "@/lib/comps/query-key";
import type { SoldCompCard } from "@/lib/comps/types";
import { readCardValuesStrict, refreshCardValue } from "@/lib/value/getCardValue";
import {
  cardPagePrice,
  NO_SALES_FOUND_LABEL,
  NO_SALES_YET_LABEL,
  resolvePriceRead,
  tilePriceText,
} from "@/lib/value/price-fallback";

/**
 * Pricing fix 3: a refresh that finds 0 sales clears the stored median, so a
 * tile never shows a price the card page no longer backs.
 *
 * A fake Supabase REST API and a fake Trawl. No network, no real project, no
 * paid call: every request lands in the fetch below.
 */
const CARD: SoldCompCard = {
  id: "fixture-dart-332",
  playerName: "Jaxson Dart",
  year: 2025,
  setBrand: "Panini Prizm",
  cardNumber: "332",
  parallel: "Base",
  conditionType: "raw",
};
const KEY = buildQueryKey(CARD);
const TITLE = "2025 Panini Prizm Jaxson Dart #332";

type ValueRow = {
  card_id: string;
  median: number | null;
  low: number | null;
  high: number | null;
  n_sales: number;
  status: string;
  query_key: string;
  matched_at: string;
};

type TrawlMode = "sales" | "empty" | "http500" | "network" | "timeout" | "unreadable";

let stored: ValueRow | null = null;
let cacheRows: Record<string, unknown>[] = [];
let trawl: TrawlMode = "empty";
let trawlCalls = 0;

const saved = {
  url: process.env.NEXT_PUBLIC_SUPABASE_URL,
  anon: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  service: process.env.SUPABASE_SERVICE_ROLE_KEY,
  source: process.env.COMPS_SOURCE,
  trawlKey: process.env.TRAWL_API_KEY,
  fetch: globalThis.fetch,
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function daysAgo(days: number): string {
  return new Date(Date.now() - days * 86_400_000).toISOString();
}

function trawlSale(id: string, price: number, days: number) {
  return {
    title: TITLE,
    sale_price: price,
    shipping_price: 0,
    currency: "USD",
    condition: "Ungraded",
    condition_raw: null,
    date_sold: daysAgo(days),
    buying_format: "Auction",
    item_id: id,
    item_link: `https://sold.test/${id}`,
    image_url: null,
  };
}

function trawlResponse(): Response {
  trawlCalls += 1;
  if (trawl === "network") throw new TypeError("fetch failed");
  if (trawl === "timeout") {
    const err = new Error("The operation timed out");
    err.name = "TimeoutError";
    throw err;
  }
  if (trawl === "http500") return json({ error: "upstream down" }, 503);
  if (trawl === "unreadable") {
    return new Response("<html>bad gateway</html>", { status: 200 });
  }
  const results =
    trawl === "sales"
      ? [trawlSale("a1", 20, 3), trawlSale("a2", 22, 5), trawlSale("a3", 24, 8)]
      : [];
  return json({ site: "EBAY_US", currency: "USD", query: [], count: results.length, credits_charged: 0, results });
}

before(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://fixture.supabase.test";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-anon";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service";
  process.env.TRAWL_API_KEY = "test-trawl";
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    if (url.hostname !== "fixture.supabase.test") return trawlResponse();

    const method = (init?.method ?? "GET").toUpperCase();
    const table = url.pathname.replace(/^\/rest\/v1\//, "");
    if (table === "card_values") {
      if (method === "GET") return json(stored ? [stored] : []);
      const body = JSON.parse(String(init?.body ?? "null")) as ValueRow | ValueRow[] | null;
      const row = Array.isArray(body) ? body[0] : body;
      if (method === "POST" && row) stored = row;
      if (method === "PATCH" && row && stored) stored = { ...stored, ...row };
      return json(null, 201);
    }
    if (table === "sold_comps_cache" && method === "GET") return json(cacheRows);
    if (method === "GET") return json([]);
    return json(null, 201);
  }) as typeof fetch;
});

after(() => {
  globalThis.fetch = saved.fetch;
  for (const [key, value] of [
    ["NEXT_PUBLIC_SUPABASE_URL", saved.url],
    ["NEXT_PUBLIC_SUPABASE_ANON_KEY", saved.anon],
    ["SUPABASE_SERVICE_ROLE_KEY", saved.service],
    ["COMPS_SOURCE", saved.source],
    ["TRAWL_API_KEY", saved.trawlKey],
  ] as const) {
    if (value == null) delete process.env[key];
    else process.env[key] = value;
  }
});

function goodRow(): ValueRow {
  return {
    card_id: CARD.id,
    median: 50,
    low: 40,
    high: 60,
    n_sales: 4,
    status: "ok",
    query_key: KEY,
    matched_at: daysAgo(2),
  };
}

beforeEach(() => {
  process.env.COMPS_SOURCE = "trawl";
  stored = goodRow();
  cacheRows = [];
  trawl = "empty";
  trawlCalls = 0;
});

function refresh() {
  return refreshCardValue(CARD.id, { card: CARD });
}

/** What a tile reads: the stored row, through the same read the API uses. */
async function storedValue() {
  return (await readCardValuesStrict([CARD.id])).get(CARD.id) ?? null;
}

describe("a refresh that finds 0 sales", () => {
  it("clears the stored median", async () => {
    const before = stored!.matched_at;
    const result = await refresh();

    assert.equal(trawlCalls, 1);
    assert.equal(stored?.median, null);
    assert.equal(stored?.low, null);
    assert.equal(stored?.high, null);
    assert.equal(stored?.n_sales, 0);
    assert.equal(stored?.status, "no_sales");
    assert.notEqual(stored?.matched_at, before, "matched_at moves so the daily queue rotates");

    assert.equal(result.status, "no_sales");
    assert.equal(result.median, null);
    assert.equal(result.nSales, 0);
    assert.equal(result.attempt.reason, "no_matches");
    assert.equal(result.attempt.action, "re-priced");
  });

  it("clears it when the 0 sales come from the saved 6-hour batch", async () => {
    cacheRows = [{ item_id: "__empty__", title: null, price: 0, fetched_at: daysAgo(0.1) }];
    await refresh();

    assert.equal(trawlCalls, 0);
    assert.equal(stored?.median, null);
    assert.equal(stored?.status, "no_sales");
  });

  it("leaves the tile and the card page saying the same thing", async () => {
    const result = await refresh();
    const value = await storedValue();

    const tile = tilePriceText(resolvePriceRead({ value }));
    assert.equal(tile, NO_SALES_YET_LABEL);
    assert.doesNotMatch(tile, /\$/);

    // The card page reads the live list from the same refresh.
    const page = cardPagePrice({ value, exactSales: result.payload?.comps.map((comp) => ({ price: comp.soldPrice })) ?? null });
    assert.equal(result.payload?.comps.length, 0);
    assert.equal(page.read.kind, "none");
    assert.equal(page.read.text, NO_SALES_FOUND_LABEL);
  });
});

describe("a refresh that finds sales", () => {
  it("saves the new value over the old one, as before", async () => {
    trawl = "sales";
    const result = await refresh();

    assert.equal(stored?.status, "ok");
    assert.equal(stored?.median, 22);
    // Low and high are the middle of the three sales ($20, $22, $24).
    assert.equal(stored?.low, 21);
    assert.equal(stored?.high, 23);
    assert.equal(stored?.n_sales, 3);
    assert.equal(result.status, "ok");
    assert.equal(result.median, 22);
    assert.equal(result.attempt.reason, "re-priced");
  });

  it("saves a value for a card that had none", async () => {
    stored = null;
    trawl = "sales";
    await refresh();

    assert.equal(stored!.status, "ok");
    assert.equal(stored!.median, 22);
    assert.equal(stored!.n_sales, 3);
  });
});

describe("a failed refresh keeps the good stored value", () => {
  for (const mode of ["http500", "network", "timeout", "unreadable"] as const) {
    it(`keeps $50 when Trawl fails (${mode})`, async () => {
      trawl = mode;
      const result = await refresh();

      assert.equal(stored?.status, "ok");
      assert.equal(stored?.median, 50);
      assert.equal(stored?.low, 40);
      assert.equal(stored?.high, 60);
      assert.equal(stored?.n_sales, 4);
      assert.equal(result.median, 50);
      assert.equal(result.attempt.reason, "trawl_error");
      assert.equal(result.payload, null);

      const tile = tilePriceText(resolvePriceRead({ value: await storedValue() }));
      assert.equal(tile, "$50");
    });
  }

  it("keeps $50 when the hourly limit skips the lookup", async () => {
    const result = await refreshCardValue(CARD.id, { card: CARD, beforeTrawl: async () => false });

    assert.equal(trawlCalls, 0);
    assert.equal(stored?.median, 50);
    assert.equal(stored?.status, "ok");
    assert.equal(result.attempt.reason, "budget_exhausted");
  });
});

describe("sample data never counts as sales", () => {
  it("does not touch a real stored value", async () => {
    process.env.COMPS_SOURCE = "sample";
    const before = goodRow();
    stored = { ...before };
    await refresh();

    assert.equal(trawlCalls, 0);
    assert.equal(stored?.status, "ok");
    assert.equal(stored?.median, 50);
    assert.equal(stored?.n_sales, 4);
    assert.equal(stored?.query_key, before.query_key);
  });

  it("is never saved as a real value", async () => {
    process.env.COMPS_SOURCE = "sample";
    stored = null;
    await refresh();

    assert.notEqual((stored as ValueRow | null)?.status, "ok");
  });
});
