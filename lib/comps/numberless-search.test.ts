import "@/lib/test/server-only-stub";
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { installFakeCompsBackend, trawlRow, type FakeCompsBackend } from "@/lib/test/fake-comps-backend";
import { NUMBERLESS_DAY_LIMIT, consumeNumberlessSearch } from "./rate-limit";
import type { SoldCompCard } from "./types";

const card: SoldCompCard = { id: "fixture-yq", playerName: "VJ Edgecombe", year: 2025, yearLabel: "2025-26", setBrand: "Topps Chrome", cardNumber: "YQ-3", parallel: "Orange Refractor", serialRun: 25, sport: "Basketball", conditionType: "raw", grade: "Raw" };
const NO_NUMBER = "2025-26 Topps Chrome VJ Edgecombe YouthQuake Orange Refractor /25";

let backend: FakeCompsBackend;
let plainFetch: typeof fetch;
let queries: string[] = [];
let used: number | "error" | null = null;
let counted = 0;

before(() => {
  backend = installFakeCompsBackend();
  plainFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    if (url.hostname === "api.trawl.dev") {
      const query = url.searchParams.get("query") ?? "";
      queries.push(query);
      // Trawl only answers with titles that carry every word.
      const results = backend.trawlResults.filter((row) => query.toLowerCase().split(" ").every((word) => String(row.title).toLowerCase().includes(word)));
      return Response.json({ results, count: results.length });
    }
    if (url.pathname.endsWith("/anon_rate_limits")) {
      if (used === "error") return Response.json({ message: "down" }, { status: 500 });
      if ((init?.method ?? "GET") !== "GET") {
        counted += 1;
        return Response.json([{ count: 1 }], { status: 201 });
      }
      return Response.json(used == null ? [] : [{ count: used }]);
    }
    return plainFetch(input, init);
  }) as typeof fetch;
});
after(() => {
  globalThis.fetch = plainFetch;
  backend.restore();
});
beforeEach(() => {
  backend.cache = [];
  backend.trawlResults = [trawlRow("a", NO_NUMBER, 150, 1), trawlRow("b", "2025-26 Topps Chrome VJ Edgecombe Helix Orange Refractor /25", 900, 2)];
  queries = [];
  used = null;
  counted = 0;
});

const prices = (result: { ok: boolean; payload?: { comps: { soldPrice: number }[] } }) => (result.ok ? result.payload!.comps.map((comp) => comp.soldPrice) : null);

describe("the no-number search in a refresh", () => {
  it("finds the sale the first search can't, and a later read of the saved sale still has it", async () => {
    const { getSoldComps } = await import("./index");
    assert.deepEqual(prices(await getSoldComps(card)), [150]);
    assert.deepEqual(queries, ["2025 Topps Chrome Edgecombe YQ-3 Orange", "2025 Topps Chrome Edgecombe youthquake Orange"]);
    assert.equal(counted, 1);
    assert.deepEqual(prices(await getSoldComps(card, { cacheOnly: true })), [150]);
    assert.equal(queries.length, 2, "the saved read is not a search");
  });

  it("doesn't run once three exact sales were found", async () => {
    const { getSoldComps } = await import("./index");
    backend.trawlResults = [1, 2, 3].map((n) => trawlRow(`n${n}`, `${NO_NUMBER} #YQ-3`, 150 + n, n));
    await getSoldComps(card);
    assert.equal(queries.length, 1);
    assert.equal(counted, 0);
  });

  it("stops at the daily cap, and when the count can't be read", async () => {
    const { getSoldComps } = await import("./index");
    for (const state of [NUMBERLESS_DAY_LIMIT, "error"] as const) {
      used = state;
      queries = [];
      backend.cache = [];
      let own = 0;
      const result = await getSoldComps(card, { beforeTrawl: async () => Boolean((own += 1)) });
      assert.deepEqual(prices(result), []);
      assert.equal(queries.length, 1, String(state));
      assert.equal(own, 1, "the person's own hourly lookups aren't spent on it");
    }
  });

  it("past the cap, a card that had a looser search before still gets that one", async () => {
    const { getSoldComps } = await import("./index");
    used = NUMBERLESS_DAY_LIMIT;
    await getSoldComps({ ...card, parallel: "Sandglitter" });
    assert.deepEqual(queries, ["2025 Topps Chrome Edgecombe YQ-3 Sandglitter", "2025 Topps Chrome Edgecombe YQ-3"]);
  });

  it("still asks the person's own limit", async () => {
    const { getSoldComps } = await import("./index");
    let own = 0;
    await getSoldComps(card, { beforeTrawl: async () => (own += 1) === 1 });
    assert.equal(queries.length, 1);
  });

  it("is one count for everybody, for a day", async () => {
    const calls: unknown[][] = [];
    await consumeNumberlessSearch(async (...args) => {
      calls.push(args);
      return true;
    });
    assert.deepEqual(calls, [["anon_rate_limits", "subject", "global:trawl_no_number", "trawl_no_number_day", 86_400_000, 20]]);
  });
});

describe("every other read of the saved sale", () => {
  it("the price a profile or a collection shows counts it too", async () => {
    const { readPriceContext } = await import("@/lib/value/price-context");
    const { buildQueryKey } = await import("./query-key");
    const saved = [NO_NUMBER, "2025-26 Topps Chrome VJ Edgecombe Helix Orange Refractor /25"].map((title, index) => ({
      query_key: buildQueryKey(card), item_id: `s${index}`, title, price: 150 + index * 700, currency: "USD", sold_at: "2026-12-20T00:00:00.000Z", grader: null, grade: null, url: "", fetched_at: "2026-12-21T00:00:00.000Z",
    }));
    const from = (table: string) => {
      const builder: Record<string, unknown> = { then: (resolve: (value: unknown) => unknown) => Promise.resolve({ data: table === "sold_comps_cache" ? saved : [], error: null }).then(resolve) };
      for (const name of ["select", "ilike", "gte", "lte", "eq", "order", "limit", "in"]) builder[name] = () => builder;
      return builder;
    };
    const context = await readPriceContext(card, "user-1", { from }, new Date("2026-12-22T00:00:00.000Z"));
    assert.deepEqual(context.sales.map((sale) => sale.price), [150]);
  });
});
