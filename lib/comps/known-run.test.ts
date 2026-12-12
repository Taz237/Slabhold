import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loadProductData, type ProductRecord } from "@/lib/cards/product-data";
import { knownPrintRun, withKnownRun } from "./known-run";
import type { MatchCard } from "./match";
import { sharedCompValue } from "./shared-value";
import type { TrawlSoldResult } from "./types";

const card: MatchCard = {
  playerName: "Fixture Player",
  year: 2025,
  yearLabel: "2025",
  setBrand: "Topps Chrome",
  cardNumber: "48",
  noNumber: false,
  parallel: "Gold Refractor",
  conditionType: "raw",
  grade: "Raw",
  sport: "Baseball",
};

describe("the print run a card's parallel is known to have", () => {
  it("comes from the checklist: 2025 Topps Chrome Gold Refractor is /50", async () => {
    const data = await loadProductData();
    assert.equal(knownPrintRun(data, card), 50);
    assert.equal(knownPrintRun(data, { ...card, parallel: "Gold" }), 50, "sellers' 'Gold' is the list's Gold Refractor");
    assert.equal(knownPrintRun(data, { ...card, parallel: "Orange Refractor" }), 25);
  });

  it("is none for Base, an unnumbered parallel, a parallel the list lacks, or a set with no list", async () => {
    const data = await loadProductData();
    assert.equal(knownPrintRun(data, { ...card, parallel: "Base" }), null);
    assert.equal(knownPrintRun(data, { ...card, parallel: "X-Fractor" }), null);
    assert.equal(knownPrintRun(data, { ...card, parallel: "Fixture Neon" }), null);
    assert.equal(knownPrintRun(data, { ...card, setBrand: "Fixture Set" }), null);
    assert.equal(knownPrintRun(null, card), null);
  });

  it("with no sport saved, every list for that year and set has to agree", () => {
    const two: ProductRecord[] = [
      { sport: "Baseball", yearLabel: "2025", product: "Fixture Chrome", manufacturer: "Fixture", parallels: [{ subset: "Base", name: "Gold", serialRun: 50 }] },
      { sport: "Football", yearLabel: "2025", product: "Fixture Chrome", manufacturer: "Fixture", parallels: [{ subset: "Base", name: "Gold", serialRun: 10 }] },
    ];
    const bare = { ...card, setBrand: "Fixture Chrome", parallel: "Gold", sport: undefined };
    assert.equal(knownPrintRun(two, bare), null);
    assert.equal(knownPrintRun(two, { ...bare, sport: "Football" }), 10);
    assert.equal(knownPrintRun([two[0]], bare), 50);
  });

  it("a run the owner saved always wins", async () => {
    const data = await loadProductData();
    assert.equal(withKnownRun({ ...card, serialRun: 49 }, data).serialRun, 49);
    assert.equal(withKnownRun(card, data).serialRun, 50);
    const base = { ...card, parallel: "Base" };
    assert.equal(withKnownRun(base, data), base);
  });
});

function sold(id: string, title: string): TrawlSoldResult {
  return {
    title,
    sale_price: 40,
    shipping_price: 0,
    currency: "USD",
    condition: "Ungraded",
    condition_raw: null,
    date_sold: "2026-11-10T18:00:00.000Z",
    buying_format: "Auction",
    item_id: id,
    item_link: "",
    image_url: null,
    details: { listing_state: "sold", grading: { graded: false, grader: null, grade: null, condition: null } },
  };
}

describe("a numbered parallel's sold filter", () => {
  const titles = [
    sold("fifty", "2025 Topps Chrome Fixture Player #48 Gold Refractor /50"),
    sold("numbered", "2025 Topps Chrome Fixture Player #48 Gold Refractor 12/50"),
    sold("twentyfive", "2025 Topps Chrome Fixture Player #48 Gold Refractor /25"),
    sold("bare", "2025 Topps Chrome Fixture Player #48 Gold Refractor"),
  ];

  it("before: with no run saved, every /50 sale was dropped", () => {
    assert.deepEqual(sharedCompValue(card, titles).sales.map((sale) => sale.itemId), ["bare"]);
  });

  it("now: the known /50 keeps the /50 sales and the titles that print no run, and drops /25", async () => {
    const data = await loadProductData();
    const known = withKnownRun(card, data);
    assert.equal(known.runFromChecklist, true);
    assert.deepEqual(sharedCompValue(known, titles).sales.map((sale) => sale.itemId).sort(), ["bare", "fifty", "numbered"]);
  });

  it("a slab seller who leaves /50 out is still a Gold /50 sale", async () => {
    const data = await loadProductData();
    const graded = { ...card, conditionType: "graded" as const, grade: "PSA 10" };
    const slab = { ...sold("slab", "2025 Topps Chrome Fixture Player #48 Gold Refractor PSA 10"), details: { listing_state: "sold" as const, grading: { graded: true, grader: "PSA", grade: "10", condition: null } } };
    assert.deepEqual(sharedCompValue(withKnownRun(graded, data), [slab]).sales.map((sale) => sale.itemId), ["slab"]);
  });

  it("a run the owner typed that the checklist agrees with also keeps the no-run title", async () => {
    const data = await loadProductData();
    const saved = withKnownRun({ ...card, serialRun: 50 }, data);
    assert.equal(saved.serialRun, 50);
    assert.equal(saved.runFromChecklist, true);
    assert.deepEqual(sharedCompValue(saved, titles).sales.map((sale) => sale.itemId).sort(), ["bare", "fifty", "numbered"]);
  });

  it("a typed run the checklist does not back keeps the strict rule: the no-run title is dropped", async () => {
    const data = await loadProductData();
    // The checklist says /50. The owner typed /49, so only titles that print /49 could count.
    const odd = withKnownRun({ ...card, serialRun: 49 }, data);
    assert.equal(odd.runFromChecklist, undefined);
    assert.deepEqual(sharedCompValue(odd, titles).sales, []);
    // No list at all for the card: strict.
    const unlisted = withKnownRun({ ...card, serialRun: 50 }, null);
    assert.equal(unlisted.runFromChecklist, undefined);
    assert.deepEqual(sharedCompValue(unlisted, titles).sales.map((sale) => sale.itemId).sort(), ["fifty", "numbered"]);
  });

  it("a parallel name with more than one print run still needs the run in the title", () => {
    const row = (serialRun: number | null, runVaries?: boolean) => ({ subset: "Base", name: "Gold Refractor", serialRun, ...(runVaries ? { runVaries } : {}) });
    const list = (sport: string, ...parallels: ReturnType<typeof row>[]): ProductRecord => ({ sport, yearLabel: "2025", product: "Topps Chrome", manufacturer: "Topps", parallels });
    const typed = { ...card, serialRun: 50 };
    const strict = ["fifty", "numbered"];
    const kept = (products: ProductRecord[], subject: MatchCard = typed) => sharedCompValue(withKnownRun(subject, products), titles).sales.map((sale) => sale.itemId).sort();
    // The same name listed twice with two runs.
    assert.deepEqual(kept([list("Baseball", row(50), row(25))]), strict);
    // A run that changes card to card.
    assert.deepEqual(kept([list("Baseball", row(null, true))]), strict);
    // Two lists for the year and set that disagree, and no sport saved to pick one.
    assert.deepEqual(kept([list("Baseball", row(50)), list("Football", row(10))], { ...typed, sport: undefined }), strict);
    // One list, one run: the no-run title counts.
    assert.deepEqual(kept([list("Baseball", row(50))]), ["bare", "fifty", "numbered"]);
  });
});

describe("the same rule in cached pricing (price-context's fallback)", () => {
  it("a checklist /50 keeps the no-run row, typed or not; a typed run the checklist does not back drops it", async () => {
    const { fallbackSales } = await import("@/lib/value/price-batch");
    const data = await loadProductData();
    const owned = { id: "fixture-card", ...card };
    const rows = [
      { item_id: "fifty", title: "2025 Topps Chrome Fixture Player #48 Gold Refractor /50", price: 40, sold_at: "2026-11-10", fetched_at: "2026-11-12T00:00:00Z" },
      { item_id: "bare", title: "2025 Topps Chrome Fixture Player #48 Gold Refractor", price: 42, sold_at: "2026-11-09", fetched_at: "2026-11-12T00:00:00Z" },
      { item_id: "twentyfive", title: "2025 Topps Chrome Fixture Player #48 Gold Refractor /25", price: 90, sold_at: "2026-11-08", fetched_at: "2026-11-12T00:00:00Z" },
    ];
    const ids = (sales: { itemId?: string | null }[]) => sales.map((sale) => sale.itemId).sort();
    assert.deepEqual(ids(fallbackSales(withKnownRun(owned, data), rows, new Set())), ["bare", "fifty"]);
    assert.deepEqual(ids(fallbackSales(withKnownRun({ ...owned, serialRun: 50 }, data), rows, new Set())), ["bare", "fifty"]);
    assert.deepEqual(ids(fallbackSales(withKnownRun({ ...owned, serialRun: 25 }, data), rows, new Set())), ["twentyfive"]);
  });
});
