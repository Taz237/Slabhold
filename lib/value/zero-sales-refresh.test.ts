import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { before, beforeEach, describe, it } from "node:test";
import type { SoldCompCard, SoldCompsPayload } from "@/lib/comps/types";
import type { CompListing } from "@/lib/types";
import type { CardValueResult } from "./types";

/**
 * Fix 3 (docs/pricing-deep-dive.md): a refresh that finds 0 sales clears the
 * stored median, so a tile reads what the card page reads. A failed refresh
 * keeps the old value. Runs refreshCardValue against an in-memory card_values
 * table and a stubbed sold lookup. No network, no Trawl.
 */

const nodeRequire = createRequire(import.meta.url);
const serverOnlyEmpty = pathToFileURL(
  nodeRequire.resolve("server-only").replace(/index\.js$/, "empty.js"),
).href;
const stubDir = join(tmpdir(), "slabhold-zero-sales-refresh");
mkdirSync(stubDir, { recursive: true });
const adminStub = join(stubDir, "admin.mjs");
const compsStub = join(stubDir, "comps.mjs");
writeFileSync(
  adminStub,
  `export function createSupabaseAdmin() { return globalThis.__zeroSalesAdmin; }\n`,
);
writeFileSync(
  compsStub,
  `export function getCompsSource() {
    const raw = process.env.COMPS_SOURCE?.trim().toLowerCase();
    return raw === "trawl" || raw === "sample" || raw === "off" ? raw : "sample";
  }
  export async function getSoldComps() {
    globalThis.__zeroSalesLookups += 1;
    return globalThis.__zeroSalesNext;
  }
`,
);

type ResolveHook = (
  specifier: string,
  context: object,
  nextResolve: (specifier: string, context: object) => { url: string },
) => { url: string; shortCircuit?: boolean };

const registerHooks = (
  nodeRequire("node:module") as { registerHooks?: (hooks: { resolve: ResolveHook }) => void }
).registerHooks;
if (!registerHooks) throw new Error("node:module registerHooks is required for this test");
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "server-only") return { url: serverOnlyEmpty, shortCircuit: true };
    if (specifier === "@/lib/supabase/admin") {
      return { url: pathToFileURL(adminStub).href, shortCircuit: true };
    }
    if (specifier === "@/lib/comps") return { url: pathToFileURL(compsStub).href, shortCircuit: true };
    return nextResolve(specifier, context);
  },
});

type Row = Record<string, unknown>;
type Result = { data: unknown; error: { message: string } | null };

/** card_values in memory. `failReads` makes every card_values select fail. */
function fakeAdmin(store: { rows: Map<string, Row>; failReads: boolean }) {
  return {
    from(table: string) {
      const filters: [string, unknown][] = [];
      let patch: Row | null = null;
      const pick = (): Row | null => {
        if (table !== "card_values") return null;
        const id = filters.find(([key]) => key === "card_id")?.[1];
        return (id != null && store.rows.get(String(id))) || null;
      };
      const self = {
        select() {
          return self;
        },
        eq(key: string, value: unknown) {
          filters.push([key, value]);
          return self;
        },
        update(values: Row) {
          patch = values;
          return self;
        },
        upsert(row: Row): Promise<Result> {
          store.rows.set(String(row.card_id), { ...row });
          return Promise.resolve({ data: null, error: null });
        },
        maybeSingle(): Promise<Result> {
          if (table === "card_values" && store.failReads) {
            return Promise.resolve({ data: null, error: { message: "read failed" } });
          }
          const row = pick();
          return Promise.resolve({ data: row ? { ...row } : null, error: null });
        },
        then(resolve: (value: Result) => unknown, reject?: (reason: unknown) => unknown) {
          if (patch) {
            const row = pick();
            if (row) Object.assign(row, patch);
          }
          return Promise.resolve({ data: [], error: null }).then(resolve, reject);
        },
      };
      return self;
    },
  };
}

const CARD: SoldCompCard = {
  id: "fixture-zero-sales",
  playerName: "Fixture Player",
  year: 2025,
  setBrand: "Panini Prizm",
  cardNumber: "332",
  conditionType: "raw",
};

function comp(id: string, price: number): CompListing {
  return {
    id,
    itemId: id,
    title: `2025 Panini Prizm Fixture Player #332 ${id}`,
    soldPrice: price,
    soldDate: "2026-12-01T00:00:00.000Z",
    platform: "eBay",
    condition: "Raw",
    shipping: null,
    url: `https://example.test/${id}`,
  };
}

function payload(comps: CompListing[], sample = false): SoldCompsPayload {
  return {
    comps,
    history: [],
    median: null,
    p25: null,
    p75: null,
    count: comps.length,
    source: sample ? "sample" : "trawl",
    cached: false,
    fetchedAt: "2026-12-14T00:00:00.000Z",
    query: "fixture",
    lowConfidence: comps.length < 3,
    sample,
  };
}

const store = { rows: new Map<string, Row>(), failReads: false };
const g = globalThis as {
  __zeroSalesAdmin?: ReturnType<typeof fakeAdmin>;
  __zeroSalesNext?: unknown;
  __zeroSalesLookups?: number;
};
g.__zeroSalesAdmin = fakeAdmin(store);
g.__zeroSalesLookups = 0;
process.env.COMPS_SOURCE = "trawl";

type Value = typeof import("./getCardValue");
type Fallback = typeof import("./price-fallback");
let refreshCardValue: Value["refreshCardValue"];
let getCardValue: Value["getCardValue"];
let price: Fallback;
let KEY = "";

before(async () => {
  // Loaded after the hooks, so the stubs replace the database and the lookup.
  ({ refreshCardValue, getCardValue } = await import("./getCardValue"));
  price = await import("./price-fallback");
  KEY = (await import("@/lib/comps/query-key")).buildQueryKey(CARD);
});

/** A good stored value: $50 from 4 sales. */
function seedGoodValue() {
  store.rows.set(CARD.id, {
    card_id: CARD.id,
    median: 50,
    low: 40,
    high: 60,
    n_sales: 4,
    status: "ok",
    query_key: KEY,
    matched_at: "2026-12-01T00:00:00.000Z",
  });
}

function storedRow(): Row {
  const row = store.rows.get(CARD.id);
  assert.ok(row, "card_values row exists");
  return row;
}

beforeEach(() => {
  store.rows.clear();
  store.failReads = false;
  process.env.COMPS_SOURCE = "trawl";
  seedGoodValue();
});

describe("a refresh that finds 0 sales clears the stored median", () => {
  it("writes no_sales with no median, low, high or count", async () => {
    g.__zeroSalesNext = { ok: true, payload: payload([]) };
    const result = await refreshCardValue(CARD.id, { card: CARD });

    const row = storedRow();
    assert.equal(row.median, null);
    assert.equal(row.low, null);
    assert.equal(row.high, null);
    assert.equal(row.n_sales, 0);
    assert.equal(row.status, "no_sales");
    assert.equal(row.query_key, KEY);
    assert.notEqual(row.matched_at, "2026-12-01T00:00:00.000Z");
    assert.equal(result.median, null);
    assert.equal(result.status, "no_sales");
    assert.equal(result.attempt.reason, "no_matches");
    assert.equal(result.attempt.action, "re-priced");
  });

  it("still clears when the previous-row read fails", async () => {
    store.failReads = true;
    g.__zeroSalesNext = { ok: true, payload: payload([]) };
    await refreshCardValue(CARD.id, { card: CARD });
    store.failReads = false;

    const row = storedRow();
    assert.equal(row.median, null);
    assert.equal(row.n_sales, 0);
    assert.equal(row.status, "no_sales");
  });
});

describe("a refresh that finds sales saves them as before", () => {
  it("writes the new median, range and count", async () => {
    g.__zeroSalesNext = {
      ok: true,
      payload: payload([comp("a", 20), comp("b", 30), comp("c", 40)]),
    };
    const result = await refreshCardValue(CARD.id, { card: CARD });

    const row = storedRow();
    assert.equal(row.status, "ok");
    assert.equal(row.median, 30);
    assert.equal(row.n_sales, 3);
    assert.equal(typeof row.low, "number");
    assert.equal(typeof row.high, "number");
    assert.equal(result.status, "ok");
    assert.equal(result.attempt.reason, "re-priced");
  });
});

describe("a failed refresh keeps a good stored value", () => {
  it("keeps $50 from 4 sales when the lookup errors (network, timeout, Trawl down)", async () => {
    g.__zeroSalesNext = { ok: false, unavailable: true };
    const result = await refreshCardValue(CARD.id, { card: CARD });

    const row = storedRow();
    assert.equal(row.median, 50);
    assert.equal(row.low, 40);
    assert.equal(row.high, 60);
    assert.equal(row.n_sales, 4);
    assert.equal(row.status, "ok");
    assert.equal(result.median, 50);
    assert.equal(result.attempt.reason, "trawl_error");
  });

  it("keeps $50 when the daily lookup budget is spent", async () => {
    g.__zeroSalesNext = { ok: false, rateLimited: true };
    await refreshCardValue(CARD.id, { card: CARD });
    assert.equal(storedRow().median, 50);
    assert.equal(storedRow().status, "ok");
  });
});

describe("sample data never counts as sales", () => {
  it("a sample run is never saved as ok", async () => {
    g.__zeroSalesNext = {
      ok: true,
      payload: payload([comp("a", 20), comp("b", 30), comp("c", 40)], true),
    };
    await refreshCardValue(CARD.id, { card: CARD });
    assert.notEqual(storedRow().status, "ok");
  });

  it("a sample run with no listings does not keep the old real median", async () => {
    g.__zeroSalesNext = { ok: true, payload: payload([], true) };
    await refreshCardValue(CARD.id, { card: CARD });
    assert.notEqual(storedRow().status, "ok");
    assert.equal(storedRow().median, null);
  });
});

describe("the tile and the card page agree after a 0-sales refresh", () => {
  it("both read 'No sales yet' and neither shows $50", async () => {
    g.__zeroSalesNext = { ok: true, payload: payload([]) };
    await refreshCardValue(CARD.id, { card: CARD });

    // The tile and feed chip read the stored row only.
    const stored = (await getCardValue(CARD.id)) as CardValueResult;
    assert.ok(stored);
    const tileRead = price.resolvePriceRead({ value: stored });
    const tile = price.tilePriceText(tileRead, true);
    const chip = price.feedChipPrice(tileRead).text;

    // The card page reads the live sales list, which is empty.
    const page = price.cardPagePrice({ value: stored, exactSales: [] });
    const pageText = price.feedChipPrice(page.read).text;

    assert.equal(tile, price.NO_SALES_YET_LABEL);
    assert.equal(chip, price.NO_SALES_YET_LABEL);
    assert.equal(pageText, price.NO_SALES_YET_LABEL);
    for (const text of [tile, chip, pageText]) assert.doesNotMatch(text, /\$50/);
  });
});
