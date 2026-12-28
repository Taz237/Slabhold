import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { knownPrintRun, otherListedParallels } from "@/lib/comps/known-run";
import { parallelMatchKey } from "./parallels";
import { knownSerialRun, loadProductData, onlyParallelAtRun, parallelsIn, productForSet } from "./product-data";

/**
 * Mosaic's base set holds sections with their own name on the card (NBA Debut, City Edition) and
 * their own card numbers, and Panini lists every version again for each. They are different cards:
 * a rookie can have a #201-250 Rookies card and a #251-270 NBA Debut. So the names stay, and a card
 * number gets only its own section's versions.
 */
const SETS = [
  { sport: "Basketball", year: "2023-24", plain: 5, rookie: 210, sections: { "NBA Debut": [251, 270], "City Edition": [271, 290], "NBA Greats": [291, 300] } },
  { sport: "Basketball", year: "2024-25", plain: 5, rookie: 210, sections: { "NBA Debut": [251, 270], "City Edition": [271, 290], "NBA Greats": [291, 300] } },
  { sport: "Football", year: "2023", plain: 50, rookie: 300, sections: { "National Pride": [251, 270], "Hall of Fame": [271, 280] } },
  { sport: "Football", year: "2024", plain: 50, rookie: 350, sections: { "National Pride": [251, 270], "NFL Debut": [271, 290], "Hall of Fame": [291, 300] } },
  { sport: "Football", year: "2025", plain: 50, rookie: 350, sections: { "International Games": [251, 270], "Rookie Variations": [271, 290], "Hall of Fame": [291, 300] } },
] as const;

const list = async (sport: string, year: string, number?: number | string) => parallelsIn(await loadProductData(), sport, year, "Panini Mosaic", number == null ? undefined : String(number));

describe("Mosaic versions go by card number", () => {
  for (const { sport, year, plain, rookie, sections } of SETS) {
    const names = Object.keys(sections);
    const inSection = (name: string) => names.find((section) => name.startsWith(`${section} `));

    it(`${year} ${sport}: a plain card and a rookie see each version once, with no section's name`, async () => {
      for (const number of [plain, rookie]) {
        const versions = await list(sport, year, number);
        assert.equal(versions[0].name, "Base");
        assert.deepEqual(versions.filter((item) => inSection(item.name) || names.includes(item.name)), [], `#${number}`);
        assert.ok(versions.some((item) => item.name === "Mosaic Red"));
      }
    });

    it(`${year} ${sport}: each section's cards see only its own, first card to last`, async () => {
      const plainRuns = new Map((await list(sport, year, plain)).map((item) => [item.name, item.serialRun]));
      for (const [section, [first, last]] of Object.entries(sections)) {
        for (const number of [first, last]) {
          const versions = await list(sport, year, number);
          assert.equal(versions[0].name, "Base");
          assert.deepEqual([...new Set(versions.slice(1).map((item) => inSection(item.name)))], [section], `#${number}`);
          assert.equal(versions.length, plainRuns.size, `#${number}`);
        }
      }
    });

    it(`${year} ${sport}: a sale of the other section is still never this card's`, async () => {
      const data = await loadProductData();
      const others = otherListedParallels(data, { sport, yearLabel: year, year: Number(year.slice(0, 4)), setBrand: "Panini Mosaic", cardNumber: String(rookie), parallel: "Mosaic Red" });
      for (const section of names) assert.ok(others.includes(`${section} Mosaic Red`), `${section} Mosaic Red`);
    });
  }

  it("2023 football numbers NFL Debut 1 to 20 on its own, so those numbers keep both", async () => {
    const has = async (number: number) => (await list("Football", "2023", number)).map((item) => item.name);
    for (const number of [1, 20]) {
      assert.ok((await has(number)).includes("Mosaic Red"));
      assert.ok((await has(number)).includes("NFL Debut Mosaic Red"));
    }
    assert.equal((await has(21)).includes("NFL Debut Mosaic Red"), false);
  });

  it("with no card number, or one the set doesn't have, every version is still there", async () => {
    for (const number of [undefined, "", "999", "XYZ"]) {
      const names = (await list("Basketball", "2024-25", number)).map((item) => item.name);
      for (const name of ["Mosaic Red", "NBA Debut Mosaic Red", "City Edition Mosaic Red", "NBA Greats Mosaic Red"]) assert.ok(names.includes(name), `${number}: ${name}`);
    }
  });

  it("a sold title's print run alone still never says which section's card it was", async () => {
    const data = await loadProductData();
    const card = { yearLabel: "2024-25", setBrand: "Panini Mosaic" };
    for (const [cardNumber, parallel] of [["5", "Mosaic Red Seismic"], ["255", "NBA Debut Mosaic Red Seismic"], ["", "Mosaic Red Seismic"]]) {
      assert.equal(onlyParallelAtRun(data, { ...card, cardNumber, parallel }, 299), false, `#${cardNumber}`);
    }
  });

  it("2025 football rookies get their own Red Wave /29, veterans /27", async () => {
    const run = async (number: number) => (await list("Football", "2025", number)).find((item) => item.name === "Mosaic Red Wave")?.serialRun;
    assert.equal(await run(350), 29);
    assert.equal(await run(50), 27);
    const data = await loadProductData();
    const known = (cardNumber: string, parallel: string) => knownPrintRun(data, { sport: "Football", yearLabel: "2025", year: 2025, setBrand: "Panini Mosaic", cardNumber, parallel });
    assert.equal(known("350", "Mosaic Red Wave"), 29);
    assert.equal(known("50", "Mosaic Red Wave"), 27);
    // Saved without its section's name.
    assert.equal(known("295", "Mosaic Orange"), 199);
    assert.equal((await list("Football", "2025", 50)).some((item) => item.name === "Mosaic Cookies"), false);
    assert.equal((await list("Football", "2025", 350)).some((item) => item.name === "Mosaic Cookies"), true);
  });
});

describe("Mosaic names", () => {
  it("spells Mosaic right, and a card saved with the typo still finds its print run", async () => {
    for (const product of await loadProductData()) {
      assert.deepEqual(product.parallels.filter((row) => /mosiac/i.test(row.name)).map((row) => row.name), [], product.product);
    }
    assert.equal(await knownSerialRun("Basketball", "2023-24", "Panini Mosaic", "City Edition Mosiac Pink Swirl FOTL"), 18);
  });

  it("a section's bare name is its Base: never offered beside it, but kept in the data to know the section by", async () => {
    for (const { sport, year, sections } of SETS) {
      const product = productForSet(await loadProductData(), sport, year, "Panini Mosaic");
      for (const [section, [first]] of Object.entries(sections)) {
        assert.ok(product?.parallels.some((row) => row.name === section && row.subset === section), `${year} ${section}`);
        assert.equal((await list(sport, year, first)).some((item) => parallelMatchKey(item.name) === parallelMatchKey(section)), false, `${year} ${section}`);
      }
    }
  });
});
