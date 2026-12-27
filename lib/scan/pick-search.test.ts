import "@/lib/test/server-only-stub";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loadProductData } from "@/lib/cards/product-data";
import { allowsAfterLostWrite, failsClosedOnError } from "@/lib/comps/rate-limit-loop";
import type { TrawlSoldResult } from "@/lib/comps/types";
import { SCAN_DIRECTORY } from "@/lib/players/scan-directory";
import type { CacheFn } from "@/lib/quick-comp/cache";
import type { QuickCompIdentity } from "@/lib/quick-comp/identity";
import { trawlRow } from "@/lib/test/fake-comps-backend";
import { listedParallelNames } from "@/lib/comps/known-run";
import { PRICE_CASES } from "@/lib/comps/price-bakeoff-fixtures";
import { cleanCardSales } from "./clean-sales";
import { lookupScanComp, type ScanCompDeps } from "./comp-lookup";
import { respondScanComp } from "./comp-respond";
import { liveSearchKey, makeLiveCacheRead, makeLiveSearch } from "./live-search";
import { unnamedRunLabel } from "./scan-sales";
import { exactPickQuery, makePickSearch, SCAN_PICK_DAILY_LIMIT, SCAN_PICK_DAY_BUCKET } from "./pick-search";

/**
 * The sold search for the exact parallel a collector picks on a raw card. A pretend Trawl that
 * works like the real one: it only returns titles that carry every word of the search, newest
 * first, 50 at most. Nothing here reaches the network. Made-up sales.
 */

const DART: QuickCompIdentity = {
  playerName: "Jaxson Dart",
  year: 2025,
  yearLabel: "2025",
  setBrand: "Panini Prizm",
  cardNumber: "332",
  parallel: "Silver",
  grade: "Raw",
};
const BROAD = "Jaxson Dart Panini Prizm 332";

let id = 1;
const sold = (title: string, price: number, day = 5, grading?: { grader: string; grade: string }) => trawlRow(`pick-${id++}`, title, price, day, grading);

const words = (text: string) => text.toLowerCase().split(/[^a-z0-9.]+/).filter(Boolean);

function memoryCache(): CacheFn {
  const store = new Map<string, unknown>();
  return (load, keyParts) => async () => {
    const key = keyParts.join("|");
    if (store.has(key)) return store.get(key) as Awaited<ReturnType<typeof load>>;
    const value = await load();
    store.set(key, value);
    return value;
  };
}

type Answer = { ok: true; body: { results: TrawlSoldResult[] } } | { ok: false; status: number };

/** The market, one shared cache, and the caps, as the server wires them. */
function market(listings: TrawlSoldResult[], options: { answer?: () => Answer; dayLimit?: number } = {}) {
  const calls: string[] = [];
  const spent = { picks: 0, scans: 0 };
  const cache = memoryCache();
  const live = {
    source: () => "trawl",
    hasTrawlKey: () => true,
    fetchSold: async (query: string): Promise<Answer> => {
      calls.push(query);
      if (options.answer) return options.answer();
      const wanted = words(query);
      const results = listings.filter((row) => wanted.every((word) => words(row.title).includes(word)));
      return { ok: true, body: { results: results.sort((a, b) => b.date_sold.localeCompare(a.date_sold)).slice(0, 50) } };
    },
    cache,
    now: () => Date.parse("2026-11-01T12:00:00Z"),
    sleep: async () => {},
  };
  const scanSearch = makeLiveSearch({ ...live, limits: { consumeDaily: async () => ((spent.scans += 1), true), consumeHourly: async () => true } });
  const deps: ScanCompDeps = {
    quickCompCache: async () => null,
    collectionSales: async () => [],
    liveCache: makeLiveCacheRead(cache),
    directory: SCAN_DIRECTORY,
    products: loadProductData,
    pickSearch: makePickSearch({ ...live, limits: { consumeDaily: async () => (spent.picks += 1) <= (options.dayLimit ?? 10), consumeHourly: async () => true } }),
  };
  return { calls, spent, scanSearch, deps };
}

/** A hot rookie: a full page of plain sales, and the Silvers sold just before them. */
const CROWDED = [
  ...Array.from({ length: 60 }, (_, index) => sold("2025 Panini Prizm Jaxson Dart #332 Rookie RC Giants", 4 + (index % 3), 20)),
  sold("2025 Panini Prizm Jaxson Dart Silver Prizm #332 RC", 40, 10),
  sold("2025 Prizm Football Jaxson Dart Silver #332 Rookie Giants", 42, 9),
  sold("Jaxson Dart 2025 Panini Prizm Silver Prizm RC #332", 44, 8),
];

describe("exactPickQuery", () => {
  it("is the card page's search: year, set, last name, number and the parallel", () => {
    assert.equal(exactPickQuery(DART), "2025 Prizm Dart 332 Silver");
  });

  it("drops the finish words sellers skip, so the search isn't narrower than their titles", () => {
    const chrome = { ...DART, setBrand: "Topps Chrome", cardNumber: "150" };
    assert.equal(exactPickQuery({ ...chrome, parallel: "Aqua Refractor" }), "2025 Topps Chrome Dart 150 Aqua");
    assert.equal(exactPickQuery({ ...chrome, parallel: "Fuchsia Border" }), "2025 Topps Chrome Dart 150 Fuchsia");
    assert.equal(exactPickQuery({ ...chrome, parallel: "Refractor" }), "2025 Topps Chrome Dart 150 Refractor");
  });

  it("is empty when there is no exact card to search: Base, a slab, no number, no set, or a parallel it can't name", () => {
    assert.equal(exactPickQuery({ ...DART, parallel: "Base" }), "");
    assert.equal(exactPickQuery({ ...DART, parallel: "" }), "");
    assert.equal(exactPickQuery({ ...DART, grade: "PSA 10" }), "");
    assert.equal(exactPickQuery({ ...DART, cardNumber: "" }), "");
    assert.equal(exactPickQuery({ ...DART, setBrand: "" }), "");
    assert.equal(exactPickQuery({ ...DART, playerName: "" }), "");
    assert.equal(exactPickQuery({ ...DART, parallel: unnamedRunLabel(299) }), "");
  });
});

describe("a parallel picked on a raw card", () => {
  it("finds the Silver sales a full page of plain ones pushed out", async () => {
    const { calls, scanSearch, deps } = market(CROWDED);
    await scanSearch(BROAD, "viewer");
    // What the sheet did before: filter the scan's own page again. The Silvers were never on it.
    assert.deepEqual(await lookupScanComp(DART, "viewer", deps, { queries: [BROAD] }), { status: "none", searched: true });
    const result = await lookupScanComp(DART, "viewer", deps, { queries: [BROAD], exact: true });
    assert.ok(result.status === "ok", JSON.stringify(result));
    assert.equal(result.nSales, 3);
    assert.equal(result.medianCents, 4200);
    assert.deepEqual(calls, [BROAD, "2025 Prizm Dart 332 Silver"]);
  });

  it("is one search, shared for 6 hours: the same pick by anyone spends nothing", async () => {
    const { calls, spent, deps } = market(CROWDED);
    const first = await lookupScanComp(DART, "one", deps, { exact: true });
    const second = await lookupScanComp(DART, "two", deps, { exact: true });
    assert.deepEqual(second, first);
    assert.equal(calls.length, 1);
    assert.equal(spent.picks, 1);
    assert.equal(spent.scans, 0, "a pick never uses up one of the day's scans");
  });

  it("counts each sale once when both searches return it", async () => {
    const both = [sold("2025 Panini Prizm Jaxson Dart Silver Prizm #332 RC", 40, 10), sold("2025 Panini Prizm Jaxson Dart Silver #332", 44, 9)];
    const { scanSearch, deps } = market(both);
    await scanSearch(BROAD, "viewer");
    const result = await lookupScanComp(DART, "viewer", deps, { queries: [BROAD], exact: true });
    assert.ok(result.status === "ok" && result.nSales === 2, JSON.stringify(result));
  });

  it("over the day's cap, shows what the scan already found, and says the cap when that is nothing", async () => {
    const seen = [sold("2025 Panini Prizm Jaxson Dart Silver Prizm #332 RC", 40, 10)];
    const some = market(seen, { dayLimit: 0 });
    await some.scanSearch(BROAD, "viewer");
    const kept = await lookupScanComp(DART, "viewer", some.deps, { queries: [BROAD], exact: true });
    assert.ok(kept.status === "ok" && kept.nSales === 1, JSON.stringify(kept));
    const none = market(CROWDED, { dayLimit: 0 });
    await none.scanSearch(BROAD, "viewer");
    const result = await lookupScanComp(DART, "viewer", none.deps, { queries: [BROAD], exact: true });
    assert.ok(result.status === "limited" && result.reason === "daily", JSON.stringify(result));
    assert.deepEqual(none.calls, [BROAD], "the cap stops the search before it is made");
  });

  it("a failed search is one call, never \"No sales yet\", and never hides a sale we have", async () => {
    const down = market([], { answer: () => ({ ok: false, status: 503 }) });
    assert.deepEqual(await lookupScanComp(DART, "viewer", down.deps, { exact: true }), { status: "unavailable" });
    assert.equal(down.calls.length, 1, "no second try: at most one search per pick");
    const saved = { ...down.deps, soldCache: async () => [{ title: "2025 Panini Prizm Jaxson Dart Silver Prizm #332 RC", price: 41, soldAt: "2026-10-20" }] };
    const result = await lookupScanComp(DART, "viewer", saved, { exact: true });
    assert.ok(result.status === "ok" && result.nSales === 1, JSON.stringify(result));
  });

  it("a search that worked and found none says so", async () => {
    const { deps } = market([]);
    assert.deepEqual(await lookupScanComp(DART, "viewer", deps, { exact: true }), { status: "none", searched: true });
  });

  it("never searches for a slab, Base, or a pick nobody made", async () => {
    const { calls, deps } = market(CROWDED);
    await lookupScanComp({ ...DART, grade: "PSA 10" }, "viewer", deps, { exact: true });
    await lookupScanComp({ ...DART, parallel: "Base" }, "viewer", deps, { exact: true });
    await lookupScanComp(DART, "viewer", deps);
    assert.deepEqual(calls, []);
  });
});

describe("the exact search never prices another card (0 wrong)", () => {
  const NO = 999;
  const cases: { name: string; card: QuickCompIdentity; run?: number; yes: string[]; no: string[] }[] = [
    {
      name: "Prizm Silver",
      card: DART,
      yes: ["2025 Panini Prizm Jaxson Dart Silver Prizm #332 RC", "2025 Prizm Dart Silver #332 Jaxson Dart Giants", "Jaxson Dart 2025 Panini Prizm #332 Silver Rookie"],
      no: [
        "2025 Panini Prizm Jaxson Dart #332 RC",
        "2025 Panini Prizm Jaxson Dart Silver Prizm #331",
        "2025 Panini Prizm Jaxson Dart Red White and Blue #332",
        "2025 Panini Prizm Draft Picks Jaxson Dart Silver #332",
        "2024 Panini Prizm Dart Silver #332 Jaxson Dart",
        "2025 Panini Prizm Jaxson Dart Silver #332 PSA 10",
        "2025 Panini Prizm Jaxson Dart Silver #332 LOT of 3",
        "2025 Panini Prizm Jaxson Dart Silver #332 Auto",
        "2025 Panini Prizm Cam Skattebo Silver #332 with Dart",
      ],
    },
    {
      name: "Topps Chrome Aqua Refractor /199",
      card: { ...DART, setBrand: "Topps Chrome", playerName: "Tarik Skubal", cardNumber: "150", parallel: "Aqua Refractor" },
      run: 199,
      yes: ["2025 Topps Chrome Tarik Skubal Aqua Refractor /199 #150", "2025 Topps Chrome Tarik Skubal #150 Aqua 45/199 Tigers"],
      no: [
        "2025 Topps Chrome Tarik Skubal Aqua Wave Refractor /199 #150",
        "2025 Topps Chrome Tarik Skubal #150 Tigers",
        "2025 Topps Chrome Update Tarik Skubal Aqua /199 #150",
        "2025 Topps Chrome Tarik Skubal Aqua /199 #151",
        "2025 Topps Chrome Tarik Skubal Blue /150 #150 Aqua sky",
      ],
    },
    {
      name: "Bowman Blue Border (its list has a Blue Refractor too)",
      card: { ...DART, setBrand: "Bowman", playerName: "Tarik Skubal", cardNumber: "50", parallel: "Blue Border" },
      run: 150,
      yes: ["2025 Bowman Tarik Skubal Blue Border /150 #50", "2025 Bowman #50 Tarik Skubal Blue Border 12/150 Tigers"],
      no: ["2025 Bowman Chrome Tarik Skubal Blue Refractor /150 #50", "2025 Bowman Tarik Skubal Blue Refractor /150 #50", "2025 Bowman Tarik Skubal Sky Blue Border /499 #50"],
    },
    {
      name: "Bowman Chrome prospect Blue Refractor (its list has a Blue Border too)",
      card: { ...DART, setBrand: "Bowman", playerName: "Aidan Miller", cardNumber: "BCP-50", parallel: "Blue Refractor" },
      run: 150,
      yes: ["2025 Bowman Aidan Miller Blue Refractor /150 BCP-50", "2025 Bowman Chrome Aidan Miller #BCP-50 Blue Refractor 12/150"],
      no: ["2025 Bowman Aidan Miller Blue Border /150 BP-50", "2025 Bowman Aidan Miller Blue Border /150 BCP-50", "2025 Bowman Aidan Miller Blue Wave Refractor /150 BCP-50"],
    },
    {
      name: "Mosaic Gold /10, never the Gold International /10",
      card: { ...DART, year: 2023, yearLabel: "2023-24", setBrand: "Panini Mosaic", playerName: "Victor Wembanyama", cardNumber: "250", parallel: "Mosaic Gold" },
      run: 10,
      yes: ["2023-24 Panini Mosaic Victor Wembanyama Gold Mosaic /10 #250", "2023-24 Panini Mosaic Basketball Victor Wembanyama Mosaic Gold 4/10 #250"],
      no: ["2023-24 Panini Mosaic Victor Wembanyama Gold International /10 #250", "2023-24 Panini Mosaic Victor Wembanyama Mosaic Gold International 3/10 #250"],
    },
    {
      name: "Optic Red /99",
      card: { ...DART, setBrand: "Donruss Optic", playerName: "Cam Ward", cardNumber: "201", parallel: "Red" },
      run: 99,
      yes: ["2025 Donruss Optic Cam Ward Red 12/99 #201 Rated Rookie", "2025 Panini Donruss Optic #201 Cam Ward Red Prizm /99"],
      no: [
        "2025 Donruss Optic Cam Ward Red Stars #201",
        "2025 Donruss Optic Cam Ward Red Velocity #201",
        "2025 Donruss Cam Ward Red /99 #201",
        "2025 Donruss Optic Cam Ward Pink #201 Red Sox",
        "2025 Donruss Optic Cam Ward Holo #201",
      ],
    },
  ];
  it("a parallel with the set's own name (Mosaic in Mosaic) stays open: a plain card's title says it too", async () => {
    const mosaic: QuickCompIdentity = { ...DART, setBrand: "Panini Mosaic", parallel: "Mosaic" };
    const { calls, scanSearch, deps } = market([sold("2025 Panini Mosaic Jaxson Dart #332 RC", NO), sold("2025 Panini Mosaic Football Jaxson Dart Rookie #332 Giants", NO)]);
    await scanSearch("Jaxson Dart Panini Mosaic 332", "viewer");
    const result = await lookupScanComp(mosaic, "viewer", deps, { queries: ["Jaxson Dart Panini Mosaic 332"], exact: true });
    assert.deepEqual(result, { status: "none", searched: true });
    assert.equal(calls.length, 1, "and spends no search on it");
  });
  it("a part of the set with its own versions stays open too: Hall of Fame beside Hall of Fame Mosaic", async () => {
    const { deps } = market([sold("2024 Panini Mosaic Jerry Rice Hall of Fame Mosaic #270", NO), sold("2024 Panini Mosaic Jerry Rice Hall of Fame Mosaic Green #270", NO)]);
    const card: QuickCompIdentity = { ...DART, year: 2024, yearLabel: "2024", setBrand: "Panini Mosaic", playerName: "Jerry Rice", cardNumber: "270", parallel: "Hall of Fame" };
    assert.deepEqual(await lookupScanComp(card, "viewer", deps, { exact: true }), { status: "none", searched: true });
  });
  for (const { name, card, run, yes, no } of cases) {
    it(name, async () => {
      const { deps } = market([...yes.map((title, index) => sold(title, 40 + index, 3 + index)), ...no.map((title) => sold(title, NO, 12))]);
      const result = await lookupScanComp(card, "viewer", deps, { exact: true, serialRun: run ?? null });
      assert.ok(result.status === "ok", JSON.stringify(result));
      assert.deepEqual(result.sales.filter((sale) => sale.priceCents >= NO * 100), [], "another card's sale was counted");
      assert.equal(result.nSales, yes.length);
    });
  }
});

/** The whole price test again, through the pick: every raw card there, with all its made-up sales as the search's answer. */
const OPEN = 15;

describe("the price test's raw cards, picked on the scan sheet", () => {
  it("0 wrong", async () => {
    const products = await loadProductData();
    let right = 0;
    let open = 0;
    const wrong: string[] = [];
    let cards = 0;
    for (const { name, card, yes, no, noByList = [] } of PRICE_CASES) {
      const identity: QuickCompIdentity = { playerName: card.playerName, year: card.year, yearLabel: card.yearLabel ?? String(card.year), setBrand: card.setBrand, cardNumber: card.cardNumber ?? "", parallel: card.parallel ?? "", grade: card.conditionType === "graded" ? (card.grade ?? "") : "Raw", ...(card.isAuto ? { isAuto: true } : {}) };
      if (!exactPickQuery(identity)) continue;
      cards += 1;
      const rows = [...yes.map((row) => [...row, true] as const), ...[...no, ...noByList].map((row) => [...row, false] as const)];
      const listedParallels = listedParallelNames(products, identity);
      const priced = cleanCardSales(identity, rows.map(([title, price], index) => trawlRow(`${index}`, title, price, (index % 28) + 1)), SCAN_DIRECTORY, { serialRun: card.serialRun ?? null, listedParallels, products, picked: true });
      const kept = new Set((priced?.sales ?? []).map((sale) => Number(sale.itemId)));
      rows.forEach(([title, , mine], index) => {
        if (kept.has(index) && !mine) wrong.push(`${name}: ${title}`);
        else if (kept.has(index)) right += 1;
        else if (mine) open += 1;
      });
    }
    console.log(`# Picked parallels: ${cards} cards, ${right} sales right, ${open} open, ${wrong.length} wrong`);
    // The rest are cards with a typed-wrong name, or titles that print no card number. OPEN can only go down.
    assert.ok(cards >= 30 && open <= OPEN, `${cards} cards, ${open} open`);
    assert.deepEqual(wrong, []);
  });
});

describe("the wire and the caps", () => {
  const url = "https://slabhold.test/api/scan/comp?player=Jaxson+Dart&year=2025&set=Panini+Prizm&number=332&parallel=Silver&grade=Raw";
  const route = async (address: string) => {
    let exact: boolean | undefined;
    const response = await respondScanComp(new Request(address), {
      enabled: () => true,
      userId: async () => "viewer",
      allow: async () => true,
      lookup: async (_identity, _user, options) => {
        exact = options.exact;
        return { status: "none" };
      },
    });
    return { status: response.status, exact };
  };

  it("searches only when the sheet says the collector picked it", async () => {
    assert.deepEqual(await route(`${url}&exact=1`), { status: 200, exact: true });
    assert.deepEqual(await route(url), { status: 200, exact: false });
    assert.deepEqual(await route(`${url}&exact=0`), { status: 200, exact: false });
  });

  it("uses the same shared entry as a scan's own search", () => {
    assert.equal(liveSearchKey(exactPickQuery(DART)), "scan-live-v2|2025 prizm dart 332 silver");
  });

  it("has its own cap of 10 a day, and a count we can't read or write blocks the paid call", () => {
    assert.equal(SCAN_PICK_DAILY_LIMIT, 10);
    assert.equal(failsClosedOnError(SCAN_PICK_DAY_BUCKET), true);
    assert.equal(allowsAfterLostWrite(SCAN_PICK_DAY_BUCKET), false);
  });
});
