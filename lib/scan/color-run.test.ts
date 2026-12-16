import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loadChecklistsFor } from "@/lib/cards/checklist-load";
import { loadProductData, parallelsIn } from "@/lib/cards/product-data";
import type { TrawlSoldResult } from "@/lib/comps/types";
import { SCAN_DIRECTORY } from "@/lib/players/scan-directory";
import { initialChoice } from "./confirm";
import { lookupLiveSolds } from "./live-solds";
import { versionChoicesFor } from "./version-list";

/**
 * 2026-27 Topps #277, blue and /150. The checklist has two real blue /150 parallels
 * (Blue Rainbow and Blue Holo Foil). They are not aliases. Sales that say "Blue Foil"
 * must not pick one for the collector.
 */

const BACK = ["277", "LABARON PHILON JR.", "PHILADELPHIA 76ERS", "024/150", "© 2026 THE TOPPS COMPANY, INC."];

function sold(title: string, price: number, date: string): TrawlSoldResult {
  return {
    title,
    sale_price: price,
    shipping_price: null,
    currency: "USD",
    condition: "Ungraded",
    condition_raw: null,
    date_sold: `${date}T18:00:00.000Z`,
    buying_format: "Auction",
    item_id: title,
    item_link: "https://example.test/item",
    image_url: null,
    details: { grading: { graded: false, grader: null, grade: null, condition: null } },
  };
}

describe("2026-27 Topps #277 blue /150", () => {
  it("the checklist has two different blue /150 parallels, not copies of one name", async () => {
    const products = await loadProductData();
    const atRun = parallelsIn(products, "Basketball", "2026-27", "Topps", "277").filter((option) => option.serialRun === 150);
    assert.deepEqual(
      atRun.map((option) => option.name),
      ["Blue Rainbow", "Blue Holo Foil"],
    );
  });

  it("a blue border and /150, with several Blue Foil sales, leaves the parallel for the collector", async () => {
    const products = await loadProductData();
    const result = await lookupLiveSolds(
      {
        capture: {
          lines: ["TOPPS", "LABARON PHILON JR.", "024/150"],
          backLines: BACK,
          kind: "card",
          border: "blue",
          look: { border: "blue", sheen: "flat" },
        },
        rows: [],
      },
      "fixture",
      {
        directory: SCAN_DIRECTORY,
        products: async () => products,
        checklists: (key) => loadChecklistsFor(key),
        cachedTitles: async () => [],
        quickCompCache: async () => null,
        liveSearch: async () => ({
          ok: true,
          fetchedAt: "2026-12-15T20:00:00.000Z",
          results: [
            sold("2026-27 Topps Labaron Philon Jr #277 Blue Foil /150", 25, "2026-11-07"),
            sold("2026 Topps Philon #277 Blue Foil 12/150", 22, "2026-11-10"),
            sold("2026-27 Topps Philon Jr Blue Foil #277 /150 RC", 18, "2026-11-12"),
            sold("2026-27 Topps Philon #277 Blue Rainbow /150", 30, "2026-11-20"),
            sold("2026-27 Topps Philon Jr Blue Holo Foil #277 /150", 12.64, "2026-11-28"),
          ],
        }),
        storeQuickComp: async () => {},
      },
    );
    const top = result.matches[0];
    assert.equal(top?.playerName, "Labaron Philon Jr.");
    assert.equal(top?.cardNumber, "277");
    assert.equal(top?.serialRun, 150);
    assert.equal(top?.parallel, "");
    assert.equal(initialChoice(top!), null);
    const offered = versionChoicesFor(top!).map((option) => option.name);
    assert.ok(offered.includes("Blue Rainbow"));
    assert.ok(offered.includes("Blue Holo Foil"));
    assert.equal(result.comp.status, "split");
  });
});
