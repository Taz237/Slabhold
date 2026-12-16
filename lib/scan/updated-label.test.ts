import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { CatalogCard } from "@/lib/card-catalog";
import type { TrawlSoldResult } from "@/lib/comps/types";
import { INDEXED_DIRECTORY } from "@/lib/players/directory";
import type { CacheFn } from "@/lib/quick-comp/cache";
import type { QuickCompIdentity } from "@/lib/quick-comp/identity";
import { COMP_COPY, scanSaleSpanLabel, type ScanCompResult } from "./comp";
import type { SoldTitle } from "./match";
import { updatedCredit } from "./updated-at";
import { lookupScanComp, type ScanCompDeps } from "./comp-lookup";
import { makeLiveCacheRead, makeLiveSearch } from "./live-search";
import { lookupLiveSolds, type LiveSoldsDeps, type LiveSoldsInput } from "./live-solds";

/**
 * The scan sheet's "updated" line is when the sales were last checked, not the
 * day of the newest sale. Fixtures only. Nothing here calls Trawl.
 *
 * Clock is 2026-12-16T15:00:00Z. Nov 11 is five weeks earlier.
 */

const NOW = Date.parse("2026-12-16T15:00:00.000Z");
const CHECKED = "2026-12-16T14:30:00.000Z";
const STORED = "2026-12-16T12:00:00.000Z";
const SALE = "2026-11-11";

const SLAB = ["PSA", "2018 PANINI PRIZM", "#280", "LUKA DONCIC", "SILVER PRIZM", "GEM MT 10", "45678912"];

const LUKA: { title: string; price: number; soldAt: string }[] = [
  { title: "2018 Panini Prizm Luka Doncic Silver Prizm #280 PSA 10", price: 1200, soldAt: SALE },
  { title: "2018 Panini Prizm Luka Doncic Silver #280 PSA 10 Gem Mint", price: 1150, soldAt: "2026-11-06" },
  { title: "Luka Doncic 2018 Prizm Silver Prizm #280 RC PSA 10", price: 1100, soldAt: "2026-11-01" },
];

const DART: QuickCompIdentity = {
  playerName: "Jaxson Dart",
  year: 2025,
  yearLabel: "2025",
  setBrand: "Panini Mosaic",
  cardNumber: "362",
  parallel: "Orange",
  grade: "Raw",
};

function credit(asOf: string | null, now = NOW): string {
  return `${COMP_COPY.credit}${updatedCredit(asOf, now)}`;
}

function ok(result: ScanCompResult) {
  assert.equal(result.status, "ok");
  return result as Extract<ScanCompResult, { status: "ok" }>;
}

function input(lines: string[], kind: "card" | "slab" = "slab"): LiveSoldsInput {
  return { capture: { lines, backLines: null, kind }, rows: [] as CatalogCard[] };
}

function scanDeps(options: {
  saved?: SoldTitle[];
  quick?: { comps: { soldPrice: number; soldDate: string; title?: string }[]; fetchedAt: string | null } | null;
  live?: TrawlSoldResult[];
  fetchedAt?: string;
}): { value: LiveSoldsDeps; searches: string[] } {
  const searches: string[] = [];
  const value: LiveSoldsDeps = {
    directory: INDEXED_DIRECTORY,
    products: async () => [],
    cachedTitles: async () => options.saved ?? [],
    now: () => NOW,
    quickCompCache: async () => options.quick ?? null,
    liveSearch: async (query) => {
      searches.push(query);
      return { ok: true, results: options.live ?? [], fetchedAt: options.fetchedAt ?? new Date(NOW).toISOString() };
    },
    storeQuickComp: async () => {},
  };
  return { value, searches };
}

function memoryCache(): CacheFn {
  const store = new Map<string, unknown>();
  return (load, keyParts) => {
    const key = keyParts.join("\0");
    return async () => {
      if (store.has(key)) return store.get(key) as never;
      const value = await load();
      store.set(key, value);
      return value;
    };
  };
}

function listing(title: string, price: number, day: string): TrawlSoldResult {
  return {
    title,
    sale_price: price,
    shipping_price: null,
    currency: "USD",
    condition: "Ungraded",
    condition_raw: null,
    date_sold: `${day}T18:00:00.000Z`,
    buying_format: "Auction",
    item_id: `${title}-${day}`,
    item_link: "",
    image_url: null,
    details: { grading: { graded: false, grader: null, grade: null, condition: null } },
  };
}

describe("scan sheet updated line: when the sales were checked", () => {
  it("the credit line is the check time, and the sheet does not rebuild it from a sale", () => {
    const sheet = readFileSync(join(process.cwd(), "components/scan/comp-sheet.tsx"), "utf8");
    assert.match(sheet, /\{updatedCredit\(result\.asOf\)\}/);
    assert.doesNotMatch(sheet, /formatRelativeTime\(result\.(?:lastSoldAt|sales)/);
  });

  it("a saved batch fetched today, whose newest sale is five weeks old, says today", async () => {
    const { value, searches } = scanDeps({
      saved: LUKA.map((item) => ({ ...item, grader: "PSA", grade: "10", fetchedAt: CHECKED })),
    });
    const result = ok((await lookupLiveSolds(input(SLAB), "u1", value)).comp);
    assert.deepEqual(searches, []);
    assert.equal(result.source, "sold-cache");
    assert.deepEqual(result.sales.map((sale) => sale.priceCents), [120000, 115000, 110000]);
    assert.equal(result.lastSoldAt, SALE);
    assert.equal(scanSaleSpanLabel(result), "3 sales, Nov 1 to Nov 11");
    assert.equal(result.asOf, CHECKED);
    assert.equal(credit(result.asOf), "Recent sold prices via Trawl · updated 30 minutes ago");
    assert.doesNotMatch(credit(result.asOf), /Nov/);
  });

  it("a saved batch with no fetch time shows no updated sale date", async () => {
    const { value, searches } = scanDeps({
      saved: LUKA.map((item) => ({ ...item, grader: "PSA", grade: "10" })),
    });
    const result = ok((await lookupLiveSolds(input(SLAB), "u1", value)).comp);
    assert.deepEqual(searches, []);
    assert.equal(result.source, "sold-cache");
    assert.deepEqual(result.sales.map((sale) => sale.priceCents), [120000, 115000, 110000]);
    assert.equal(result.lastSoldAt, SALE);
    assert.equal(scanSaleSpanLabel(result), "3 sales, Nov 1 to Nov 11");
    assert.equal(result.asOf, null);
    assert.equal(credit(result.asOf), "Recent sold prices via Trawl");
    assert.doesNotMatch(credit(result.asOf), /updated/);
  });

  it("a Quick Comp cache hit shows the time that entry was stored", async () => {
    const { value, searches } = scanDeps({
      quick: {
        comps: LUKA.map((item) => ({ soldPrice: item.price, soldDate: item.soldAt, title: item.title })),
        fetchedAt: STORED,
      },
    });
    const result = ok((await lookupLiveSolds(input(SLAB), "u1", value)).comp);
    assert.deepEqual(searches, []);
    assert.equal(result.source, "quick-comp");
    assert.deepEqual(result.sales.map((sale) => sale.priceCents), [120000, 115000, 110000]);
    assert.equal(result.lastSoldAt, SALE);
    assert.equal(result.asOf, STORED);
    assert.equal(credit(result.asOf), "Recent sold prices via Trawl · updated 3 hours ago");
    assert.doesNotMatch(credit(result.asOf), /Nov/);
  });

  it("a live search shows the time it ran", async () => {
    const ran = new Date(NOW).toISOString();
    const { value, searches } = scanDeps({
      live: LUKA.map((item) => listing(item.title, item.price, item.soldAt)),
      fetchedAt: ran,
    });
    const result = ok((await lookupLiveSolds(input(SLAB), "u1", value)).comp);
    assert.equal(searches.length, 1);
    assert.equal(result.source, "live");
    assert.deepEqual(result.sales.map((sale) => sale.priceCents), [120000, 115000, 110000]);
    assert.equal(result.lastSoldAt, SALE);
    assert.equal(result.asOf, ran);
    assert.equal(credit(result.asOf), "Recent sold prices via Trawl · updated just now");
    assert.notEqual(result.asOf?.slice(0, 10), SALE);
  });
});

describe("scan sheet updated line: the same check when a parallel is read back", () => {
  function compDeps(overrides: Partial<ScanCompDeps> = {}): ScanCompDeps {
    return { quickCompCache: async () => null, collectionSales: async () => [], ...overrides };
  }

  it("saved titles use the latest check among the sales that counted, not the newest sale", async () => {
    const result = ok(
      await lookupScanComp(
        DART,
        "viewer",
        compDeps({
          soldCache: async () => [
            { title: "2025 Panini Mosaic Jaxson Dart Orange 88/199 #362 Rookie", price: 52, soldAt: "2026-12-01", fetchedAt: null },
            { title: "Jaxson Dart /199 Rookie 2025 Panini Mosaic - Orange Prizm #362 RC Giants", price: 45, soldAt: SALE, fetchedAt: CHECKED },
          ],
        }),
        { serialRun: 199 },
      ),
    );
    assert.equal(result.source, "sold-cache");
    assert.deepEqual(result.sales.map((sale) => sale.priceCents), [5200, 4500]);
    assert.equal(result.lastSoldAt, "2026-12-01");
    assert.equal(result.asOf, CHECKED);
    assert.equal(credit(result.asOf), "Recent sold prices via Trawl · updated 30 minutes ago");
  });

  it("a live search read back from the shared cache shows when that search ran", async () => {
    const cache = memoryCache();
    const query = "Jaxson Dart Orange /199";
    const search = makeLiveSearch({
      source: () => "trawl",
      hasTrawlKey: () => true,
      fetchSold: async () => ({
        ok: true,
        body: { results: [listing("2025 Panini Mosaic Jaxson Dart Orange /199 #362", 45, SALE)] },
      }),
      limits: { consumeDaily: async () => true, consumeHourly: async () => true },
      cache,
      now: () => NOW,
    });
    const ran = await search(query, "u1");
    assert.equal(ran.ok && ran.fetchedAt, new Date(NOW).toISOString());
    const result = ok(
      await lookupScanComp(DART, "viewer", compDeps({ liveCache: makeLiveCacheRead(cache) }), { serialRun: 199, query }),
    );
    assert.equal(result.source, "live");
    assert.deepEqual(result.sales.map((sale) => sale.priceCents), [4500]);
    assert.equal(result.lastSoldAt, SALE);
    assert.equal(result.asOf, new Date(NOW).toISOString());
    assert.equal(credit(result.asOf), "Recent sold prices via Trawl · updated just now");
  });
});
