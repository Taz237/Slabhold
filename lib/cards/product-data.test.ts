import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  displayParallelName,
  knownSerialRun,
  loadProductData,
  productForSet,
  productParallels,
  productSetNames,
  sameSeason,
  parallelsIn,
} from "@/lib/cards/product-data";
import { parallelOptions } from "@/lib/cards/add-flow";
import { parallelSwatch } from "@/lib/cards/parallel-swatch";

type RawProduct = {
  sport: string;
  yearLabel: string;
  product: string;
  parallels: { subset: string; name: string; serialRun: number | null }[];
};

const raw = JSON.parse(
  readFileSync(new URL("./data/panini-parallels.json", import.meta.url), "utf8"),
) as RawProduct[];

describe("product data", () => {
  it("offers a Stars swatch for Football 2023 Donruss Optic from the official checklist", async () => {
    const data = await loadProductData();
    const list = parallelOptions(parallelsIn(data, "Football", "2023", "Donruss Optic"), "Donruss Optic", "");
    const names = list.map((item) => item.name);
    assert.equal(names[0], "Base");
    // Official 2023 CARD SET names: Base Stars and Rated Rookies Stars.
    assert.ok(names.includes("Stars"));
    assert.equal(list.find((item) => item.name === "Stars")?.serialRun, null);
    assert.equal(list.find((item) => item.name === "Wave")?.serialRun, 300);
    assert.equal(parallelSwatch("Stars").kind, "stars");
    // Basketball Optic has no Stars.
    assert.equal(parallelsIn(data, "Basketball", "2020-21", "Donruss Optic").some((item) => item.name === "Stars"), false);
    // Official 2024 Optic football is in the checklist too.
    const optic2024 = parallelsIn(data, "Football", "2024", "Donruss Optic");
    assert.deepEqual(optic2024[0], { name: "Base", serialRun: null });
    assert.equal(optic2024.find((item) => item.name === "Team Logo")?.serialRun, 32);
  });

  it("ships Panini checklist rows and the official Topps file", async () => {
    const data = await loadProductData();
    assert.equal(raw.length, 64);
    assert.equal(
      raw.reduce((sum, product) => sum + product.parallels.length, 0),
      // 4,615 less the 157 "Legends" repeats in 2024-25 Prizm and Optic basketball, plus 2025 Absolute football.
      4491,
    );
    // Every Panini row is the maker's CSV, except 2022-23 Prizm basketball, which is the
    // Cardboard Connection base parallel list (no Panini CSV for that year is in the repo).
    const hobby = raw.filter((product) => (product as { official?: boolean }).official !== true);
    assert.deepEqual(
      hobby.map((product) => `${product.yearLabel} ${product.sport} ${product.product}`),
      ["2022-23 Basketball Panini Prizm"],
    );
    assert.equal(
      (hobby[0] as { source?: string }).source,
      "https://www.cardboardconnection.com/2022-23-panini-prizm-basketball-nba-cards",
    );
    assert.ok(
      raw
        .filter((product) => (product as { official?: boolean }).official !== false)
        .every((product) => (product as { official?: boolean }).official === true),
    );
    const keys = raw.map((product) => `${product.sport}|${product.yearLabel}|${product.product}`);
    assert.equal(new Set(keys).size, keys.length);
    const topps = JSON.parse(
      readFileSync(new URL("./data/topps-parallels.json", import.meta.url), "utf8"),
    ) as { yearLabel: string; product: string; source?: string; official: boolean; parallels: unknown[] }[];
    // 10 from Topps sheets, 15 hobby lists, plus 2024 Chrome Sapphire Football and 2025 Cosmic Chrome Football odds,
    // plus 2025-26 Topps, 2025 Topps, 2026 Topps Chrome and 2026-27 Hoops from Topps' own pages and odds,
    // plus 2026 Bowman from its odds.
    assert.equal(topps.length, 32);
    assert.equal(
      topps.reduce((sum, product) => sum + product.parallels.length, 0),
      // 473 from the Topps sheets, 30 numbered parallels the hobby lists add, the hobby lists, and the 2024 Sapphire and 2025 Cosmic Chrome football odds.
      // The four products before 2026 Bowman add 187, and it adds 80.
      1506,
    );
    // Print runs filled from a hobby checklist name that page.
    for (const product of topps as { runsFrom?: string }[]) {
      if (product.runsFrom) assert.match(product.runsFrom, /^https:\/\//);
    }
    // Every Topps row names its source. The ones not from a Topps sheet are hobby checklist pages.
    assert.ok(topps.every((product) => /^https:\/\//.test(product.source ?? "")));
    assert.deepEqual(
      topps.filter((product) => product.official !== true).map((product) => `${product.yearLabel} ${product.product}`),
["2024 Bowman", "2024-25 Bowman U Chrome", "2024 Bowman U Chrome", "2025-26 Bowman", "2025 Bowman Chrome Sapphire", "2025 Bowman Draft", "2025 Topps Chrome Sapphire", "2025 Topps Chrome Update", "2025 Bowman U Chrome", "2026 Topps", "2025 Topps Chrome", "2025-26 Bowman U Best", "2025 Topps Chrome Update Sapphire", "2025 Bowman U Best", "2025 Topps Resurgence", "2026-27 Topps"],
    );
    assert.equal(data.length, 64 + 32);
  });

  it("lists Basketball 2023-24 Prizm parallels with Base first and the JSON runs", async () => {
    const list = await productParallels("Basketball", "2023-24", "Panini Prizm");
    assert.ok(list.length > 10);
    assert.deepEqual(list[0], { name: "Base", serialRun: null });
    const source = raw.find(
      (product) =>
        product.sport === "Basketball" &&
        product.yearLabel === "2023-24" &&
        product.product === "Panini Prizm",
    )!;
    for (const row of source.parallels) {
      const found = list.find((item) => item.name === displayParallelName(row.name));
      assert.ok(found, row.name);
      assert.equal(found.serialRun, row.serialRun, row.name);
    }
    // One row per name, even when subsets repeat it.
    assert.equal(new Set(list.map((item) => item.name)).size, list.length);
  });

  it("returns the checklist run for a numbered parallel and null for an unnumbered one", async () => {
    assert.equal(await knownSerialRun("Basketball", "2023-24", "Panini Prizm", "Red"), 299);
    assert.equal(await knownSerialRun("Basketball", "2023-24", "Panini Prizm", "Purple"), 99);
    assert.equal(await knownSerialRun("Basketball", "2023-24", "Panini Prizm", "silver"), null);
    assert.equal(await knownSerialRun("Basketball", "2023-24", "Panini Prizm", "Base"), null);
    assert.equal(await knownSerialRun("Basketball", "2023-24", "Topps Chrome", "Red"), null);
    // Run varies by card: not a known run.
    assert.equal(
      await knownSerialRun("Basketball", "2023-24", "Panini Prizm", "Green Pulsar"),
      null,
    );
  });

  it("accepts 2024 and 2024-25 for football and basketball", async () => {
    assert.ok((await productSetNames("Basketball", "2024-25")).includes("Panini Prizm"));
    assert.ok((await productSetNames("Basketball", "2024")).includes("Panini Prizm"));
    assert.ok((await productSetNames("Football", "2024")).includes("Panini Prizm"));
    assert.ok((await productSetNames("Football", "2024-25")).includes("Panini Prizm"));
    assert.equal(
      await knownSerialRun("Football", "2024-25", "Panini Prizm", "Gold"),
      await knownSerialRun("Football", "2024", "Panini Prizm", "Gold"),
    );
    assert.deepEqual(await productSetNames("Hockey", "2024-25"), []);
    assert.deepEqual(await productSetNames("Basketball", ""), []);
    assert.equal(sameSeason("2024", "2024-25"), true);
    assert.equal(sameSeason("2023-24", "2024-25"), false);
  });

  it("uses the Add card spelling of a set when one exists", async () => {
    const names = await productSetNames("Basketball", "2023-24");
    assert.ok(names.includes("Hoops"), "Panini Hoops saves as Hoops");
    assert.ok(names.includes("Panini Select"));
    const data = await loadProductData();
    assert.equal(productForSet(data, "Basketball", "2023-24", "Hoops")?.product, "Panini Hoops");
    assert.equal(productForSet(data, "Basketball", "2023-24", "Prizm")?.product, "Panini Prizm");
    assert.equal(
      productForSet(data, "Basketball", "2020-21", "Panini Optic")?.product,
      "Donruss Optic",
    );
    assert.equal(productForSet(data, "Basketball", "2023-24", "Topps Chrome"), null);
  });

  it("reads Select tier names without the checklist prefix", async () => {
    assert.equal(displayParallelName("Set - Concourse - Blue Prizms"), "Concourse Blue Prizms");
    assert.equal(displayParallelName("Set - Courtside"), "Courtside");
    assert.equal(displayParallelName("Set - Premier Level Lucky Envelopes"), "Premier Level Lucky Envelopes");
    assert.equal(displayParallelName("Red"), "Red");
    const select = await productParallels("Basketball", "2020-21", "Panini Select");
    assert.equal(select[0].name, "Base");
    assert.ok(select.some((item) => item.name === "Concourse Tie-Dye Prizms" && item.serialRun === 25));
  });
});
