import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  knownSerialRun,
  loadProductData,
  onlyParallelAtRun,
  parallelsIn,
  productForSet,
  type ProductRecord,
} from "./product-data";
import { parallelMatchKey } from "./parallels";
import { TOPPS_ODDS } from "./topps-odds.fixture";

async function record(sport: string, yearLabel: string, setBrand: string): Promise<ProductRecord> {
  const found = productForSet(await loadProductData(), sport, yearLabel, setBrand);
  assert.ok(found, `${yearLabel} ${setBrand} ${sport} has a list`);
  return found;
}

const runsOf = (product: ProductRecord) => Object.fromEntries(product.parallels.map((row) => [row.name, row.serialRun]));

describe("2024-25 Prizm and Optic basketball list each version once", () => {
  const SETS = [
    { setBrand: "Panini Prizm", base: 83, rookies: 0 },
    { setBrand: "Donruss Optic", base: 75, rookies: 76 },
  ] as const;

  for (const { setBrand, base, rookies } of SETS) {
    it(`${setBrand}: Legends are cards in the base set, not a second set of versions`, async () => {
      const product = await record("Basketball", "2024-25", setBrand);
      assert.deepEqual(product.parallels.filter((row) => /legend/i.test(row.name)).map((row) => row.name), []);
      assert.equal(product.parallels.filter((row) => row.subset === "Base").length, base);
      assert.equal(product.parallels.filter((row) => row.subset === "Rated Rookies").length, rookies);
      const keys = product.parallels.map((row) => `${row.subset}|${parallelMatchKey(row.name)}`);
      assert.equal(new Set(keys).size, keys.length);
    });
  }

  it("keeps every real version with its print run", async () => {
    const prizm = runsOf(await record("Basketball", "2024-25", "Panini Prizm"));
    assert.equal(prizm["Choice Cherry Blossom"], 20);
    assert.equal("Choice Cherry Blossum" in prizm, false);
    assert.equal(await knownSerialRun("Basketball", "2024-25", "Panini Prizm", "Gold"), 10);
    assert.equal(await knownSerialRun("Basketball", "2024-25", "Donruss Optic", "Gold"), 10);
  });

  it("a card already saved under the old name still finds its print run", async () => {
    assert.equal(await knownSerialRun("Basketball", "2024-25", "Panini Prizm", "Legends Prizms Gold"), 10);
    assert.equal(await knownSerialRun("Basketball", "2024-25", "Donruss Optic", "Legends Gold"), 10);
    // Bare "Legends" was never a version.
    assert.equal(await knownSerialRun("Basketball", "2024-25", "Panini Prizm", "Legends"), null);
  });
});

describe("print runs against Topps' own pack odds", () => {
  for (const table of TOPPS_ODDS) {
    it(`${table.yearLabel} ${table.product} ${table.sport}, ${table.box}: every print run fits`, async () => {
      const runs = runsOf(await record(table.sport, table.yearLabel, table.product));
      const rows = Object.entries(table.odds).map(([name, odds]) => {
        const run = runs[name];
        assert.ok(typeof run === "number", `${name} has a print run`);
        return { name, odds, run };
      });
      // Odds are rounded up to a whole pack, so a row allows (odds - 1, odds] x run, give or take 1%.
      // The 1/1s sit a little off that line on every sheet, so they get 7%.
      const low = Math.max(...rows.map(({ odds, run }) => (odds - 1) * run * (run === 1 ? 0.93 : 0.99)));
      const high = Math.min(...rows.map(({ odds, run }) => odds * run * (run === 1 ? 1.07 : 1.01)));
      assert.ok(low <= high, `${table.box}: ${rows.map(({ name, odds, run }) => `${name} ${odds}x${run}=${odds * run}`).join(", ")}`);
    });
  }

  it("the check has teeth: one wrong run breaks it", () => {
    const fits = (rows: readonly [number, number][]) => Math.max(...rows.map(([odds, run]) => (odds - 1) * run * 0.99)) <= Math.min(...rows.map(([odds, run]) => odds * run * 1.01));
    assert.equal(fits([[25, 199], [33, 150], [97, 50], [193, 25]]), true);
    assert.equal(fits([[25, 199], [33, 199], [97, 50], [193, 25]]), false);
    assert.equal(fits([[25, 199], [33, 150], [97, 75], [193, 25]]), false);
  });
});

describe("2024-25 Topps Chrome basketball print runs", () => {
  it("leaves the ones Topps never numbered, or never says, open", async () => {
    const runs = runsOf(await record("Basketball", "2024-25", "Topps Chrome"));
    for (const name of ["Base", "Refractor", "Prism", "Negative", "Magenta Refractor", "Purple Refractor", "Pink Refractor", "Pink Basketball", "Blue Basketball", "Topps Green", "Frozenfractor", "Padpradascha"]) {
      assert.equal(runs[name], null, name);
    }
  });

  it("a run two versions share still names neither", async () => {
    const data = await loadProductData();
    const card = { yearLabel: "2024-25", setBrand: "Topps Chrome", cardNumber: "51" };
    assert.equal(onlyParallelAtRun(data, { ...card, parallel: "Green Refractor" }, 99), false);
    assert.equal(onlyParallelAtRun(data, { ...card, parallel: "Gold Refractor" }, 50), false);
    assert.equal(onlyParallelAtRun(data, { ...card, parallel: "Blue Sonar" }, 125), true);
  });
});

describe("2025 Panini Absolute football", () => {
  it("is Panini's own file, row for row", async () => {
    const product = await record("Football", "2025", "Panini Absolute");
    const [head, ...lines] = readFileSync(new URL("../../scripts/checklist-csv/2025-football-panini-absolute.csv", import.meta.url), "utf8").replace(/^\uFEFF/, "").trim().split(/\r?\n/);
    const cells = (line: string) => [...line.matchAll(/"((?:[^"]|"")*)"|([^,]+)|(?<=,)(?=,|$)/g)].map((item) => item[1] ?? item[2] ?? "");
    const set = cells(head).indexOf("CARD SET");
    const sequence = cells(head).indexOf("SEQUENCE");
    assert.ok(set >= 0 && sequence >= 0);
    const file = new Map<string, Set<string>>();
    for (const line of lines) {
      const row = cells(line);
      if (!/^Base\b/.test(row[set]) || /Signatures/.test(row[set])) continue;
      const name = row[set].replace(/^Base /, "");
      file.set(name, (file.get(name) ?? new Set()).add(row[sequence] ?? ""));
    }
    const expected = Object.fromEntries([...file].map(([name, runs]) => {
      assert.equal(runs.size, 1, `${name} has one run`);
      const [run] = runs;
      return [name, run ? Number(run) : null];
    }));
    assert.deepEqual(runsOf(product), expected);
    assert.equal(product.official, true);
  });
});

describe("sets the team asked for", () => {
  const WANTED = [
    ["Basketball", "2026-27", "Hoops", "Pixel Burst Yellow", 275],
    ["Basketball", "2025-26", "Topps", "Black", 68],
    ["Baseball", "2025", "Topps", "Independence Day", 76],
    ["Baseball", "2026", "Topps Chrome", "White Refractor", 30],
    ["Football", "2025", "Panini Absolute", "Purple Rain", 190],
  ] as const;

  it("each has its own list, Base first, every source named", async () => {
    const data = await loadProductData();
    for (const [sport, year, setBrand, name, run] of WANTED) {
      const product = await record(sport, year, setBrand);
      assert.match(product.source ?? "", /^https:\/\//, setBrand);
      // Its terms rule it out: nothing new may come from it.
      assert.doesNotMatch(`${product.source} ${product.runsFrom ?? ""}`, /checklistinsider/i, setBrand);
      const list = parallelsIn(data, sport, year, setBrand);
      assert.equal(list[0].name, "Base");
      assert.equal(list.find((item) => item.name === name)?.serialRun, run, `${year} ${setBrand} ${name}`);
      const keys = product.parallels.map((row) => parallelMatchKey(row.name));
      assert.equal(new Set(keys).size, keys.length, `${year} ${setBrand} repeats a name`);
    }
  });

  it("2025 Topps and Topps Update: a run a rainbow and a holo share stays two choices", async () => {
    const data = await loadProductData();
    for (const setBrand of ["Topps", "Topps Update"]) {
      const at = (run: number) => parallelsIn(data, "Baseball", "2025", setBrand).filter((item) => item.serialRun === run).length;
      for (const run of [250, 150, 99, 50, 25, 10, 5, 1]) assert.ok(at(run) >= 2, `${setBrand} /${run}`);
      assert.equal(at(2025), 1);
    }
  });
});
