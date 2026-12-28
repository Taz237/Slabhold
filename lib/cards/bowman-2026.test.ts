import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loadProductData, parallelsIn, productForSet } from "./product-data";
import { parallelMatchKey } from "./parallels";
import { TOPPS_ODDS } from "./topps-odds.fixture";

const listFor = async (cardNumber: string) => parallelsIn(await loadProductData(), "Baseball", "2026", "Bowman", cardNumber);
const runs = (list: Awaited<ReturnType<typeof listFor>>) => Object.fromEntries(list.map((item) => [item.name, item.serialRun]));

describe("2026 Bowman baseball", () => {
  it("has its own list, Base first, from Topps' odds sheet and never from Checklist Insider", async () => {
    const product = productForSet(await loadProductData(), "Baseball", "2026", "Bowman");
    assert.ok(product);
    assert.match(product.source ?? "", /2026_Bowman_Baseball_Odds\.pdf/);
    assert.equal(product.official, true);
    assert.doesNotMatch(`${product.source} ${product.runsFrom ?? ""}`, /checklistinsider/i);
    const keys = product.parallels.map((row) => `${row.subset}|${parallelMatchKey(row.name)}`);
    assert.equal(new Set(keys).size, keys.length);
  });

  it("splits paper from chrome by card number", async () => {
    const [base, paper, chrome] = await Promise.all(["17", "BP-17", "BCP-17"].map(listFor));
    assert.equal(base[0].name, "Base");
    assert.equal(chrome[0].name, "Base");
    assert.deepEqual(base, paper);
    assert.equal(runs(paper)["Sky Blue Border"], 499);
    assert.equal(runs(chrome).Refractor, 499);
    assert.equal(paper.some((item) => /refractor|geometric|shimmer|lava/i.test(item.name)), false);
    assert.equal(chrome.some((item) => /border/i.test(item.name)), false);
  });

  it("offers an insert or autograph none of them", async () => {
    for (const number of ["CPA-EH", "BS-1", "BTP-1", "PC-1"]) assert.deepEqual((await listFor(number)).filter((item) => item.name !== "Base"), [], number);
  });

  it("puts a print run on every version Topps numbers, and none on the ones it doesn't", async () => {
    const all = { ...runs(await listFor("BP-17")), ...runs(await listFor("BCP-17")) };
    const checked = new Set(TOPPS_ODDS.filter((table) => table.product === "Bowman").flatMap((table) => Object.keys(table.odds)));
    const unnumbered = ["Base", "Bowman Logo Pattern", "League Logofractor", "Mini Diamond", "Lazer Refractor", "X-Fractor", "Gum Ball Refractor", "Sunflower Seeds Refractor", "Peanuts Refractor", "Popcorn Refractor", "Reptilian Refractor"];
    assert.deepEqual(Object.keys(all).filter((name) => all[name] == null).sort(), [...unnumbered].sort());
    // Every run is held against the odds but the one-of-ones, which the sheet spreads unevenly.
    assert.deepEqual(Object.keys(all).filter((name) => all[name] != null && !checked.has(name)).sort(), ["Printing Plates", "Superfractor"]);
  });

  it("differs from 2025 where Topps changed it", async () => {
    const paper = runs(await listFor("BP-17"));
    const chrome = runs(await listFor("BCP-17"));
    // 2025 had these at /199 and /125.
    assert.equal(paper["Purple Pattern Border"], 250);
    assert.equal(paper["Blue Pattern Border"], 150);
    assert.equal(chrome["Bowman Logofractor"], 35);
    assert.equal(chrome["Aqua Geometric"], 125);
    assert.equal(chrome.Firefractor, 3);
    // Shops list a Yellow Geometric. Topps' sheet has none.
    assert.equal("Yellow Geometric" in chrome, false);
  });
});
