import "@/lib/test/server-only-stub";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loadProductData, onlyParallelAtRun } from "@/lib/cards/product-data";
import { listedParallelNames } from "@/lib/comps/known-run";
import { SCAN_DIRECTORY } from "@/lib/players/scan-directory";
import type { QuickCompIdentity } from "@/lib/quick-comp/identity";
import { trawlRow } from "@/lib/test/fake-comps-backend";
import { cleanCardSales } from "./clean-sales";

/** One player, three cards of each version in one set. Each is priced by its own sales only. Made-up titles.
 * "Red Seismic Prizm" is left out: the shared matcher reads that Prizm as the set and skips the sale. */
const VERSIONS = [["Red Seismic", 299], ["Blue", 199], ["Blue Seismic", 149], ["Pink", 175], ["Fast Break Blue", 85]] as const;
const titlesFor = (name: string, run: number) => ({
  debut: [`2024-25 Panini Mosaic Reed Sheppard NBA Debut ${name} /${run} #252 Rockets`, `2024-25 Mosaic Reed Sheppard NBA Debut ${name} 12/${run} #252 RC`],
  rookie: [`2024-25 Panini Mosaic Reed Sheppard RC ${name} /${run} #249 Rockets`, `2024-25 Mosaic Reed Sheppard Rookie ${name} 45/${run} #249`],
  city: [`2024-25 Panini Mosaic Reed Sheppard City Edition ${name} /${run} #276`],
  noNumber: [`2024-25 Panini Mosaic Reed Sheppard ${name} /${run} Rockets`],
});

async function salesOf(titles: readonly string[], cardNumber: string, parallel: string, serialRun: number, picked: boolean): Promise<string[]> {
  const products = await loadProductData();
  const card = { playerName: "Reed Sheppard", year: 2024, yearLabel: "2024-25", setBrand: "Panini Mosaic", cardNumber, parallel, sport: "Basketball", grade: "Raw" } as QuickCompIdentity;
  const listedParallels = listedParallelNames(products, { ...card, year: 2024, yearLabel: "2024-25" });
  const runPicked = onlyParallelAtRun(products, card, serialRun);
  const found = cleanCardSales(card, titles.map((title, index) => trawlRow(`${index}`, title, 10 + index, index + 1)), SCAN_DIRECTORY, { serialRun, products, picked, listedParallels, runPicked });
  return (found?.sales ?? []).map((sale) => titles[Number(sale.itemId)]);
}

describe("Mosaic sales stay with their own section", () => {
  for (const [name, run] of VERSIONS) {
    for (const picked of [false, true]) {
      it(`${name} /${run}, ${picked ? "tapped" : "scanned"}: each section's card gets its own sales and no other's`, async () => {
        const sales = titlesFor(name, run);
        const all = [...sales.debut, ...sales.rookie, ...sales.city, ...sales.noNumber];
        for (const [number, parallel, own] of [
          ["249", name, sales.rookie],
          ["252", `NBA Debut Mosaic ${name}`, sales.debut],
          ["276", `City Edition Mosaic ${name}`, sales.city],
        ] as const) {
          const got = await salesOf(all, number, parallel, run, picked);
          assert.deepEqual([...got].sort(), [...own].sort(), `#${number} ${parallel}`);
        }
      });
    }
  }

  it("a Red Seismic sale never prices the plain Red", async () => {
    assert.deepEqual(await salesOf(titlesFor("Red Seismic", 299).rookie, "249", "Red", 299, false), []);
  });
});
