import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loadChecklistsFor } from "@/lib/cards/checklist-load";
import { loadProductData } from "@/lib/cards/product-data";
import { SCAN_DIRECTORY as DIRECTORY } from "@/lib/players/scan-directory";
import { BAKEOFF_CASES, type BakeoffCase } from "./bakeoff-fixtures";
import { BACK_BAKEOFF_CASES } from "./bakeoff-fixtures-back";
import { ERA_BAKEOFF_CASES } from "./bakeoff-fixtures-era";
import { PANINI_BAKEOFF_CASES } from "./bakeoff-fixtures-panini";
import { PRODUCT_NAME_BAKEOFF_CASES } from "./bakeoff-fixtures-product-name";
import { rankScanMatches, scanChecklistKey } from "./match";
import { scanReadFrom } from "./session";

/**
 * The same bake-off cards with one line more on the back, of the kind real backs print. A hobby, a
 * heading or somebody he looks up to must not change a single thing the scan says, next to a plain
 * sentence in the same place (some numbers are read by where they sit on the card).
 */

const CASES = [...BAKEOFF_CASES, ...ERA_BAKEOFF_CASES, ...BACK_BAKEOFF_CASES, ...PANINI_BAKEOFF_CASES, ...PRODUCT_NAME_BAKEOFF_CASES].filter(
  (scan) => scan.back?.length && (scan.kind ?? "card") === "card",
);

async function said(scan: BakeoffCase, extra: string[]) {
  const read = scanReadFrom({ lines: scan.front, backLines: [...scan.back!, ...extra], image: null, kind: "card" }, DIRECTORY);
  const key = scanChecklistKey(read, DIRECTORY);
  const checklists = [...(scan.checklist ?? []), ...(key ? await loadChecklistsFor(key) : [])];
  const match = rankScanMatches(read, scan.rows ?? [], { directory: DIRECTORY, products: await loadProductData(), soldTitles: scan.titles ?? [], checklists }).matches[0];
  return match ? [match.playerName, match.sureness.player, match.yearLabel, match.setBrand, match.cardNumber, match.parallel, match.serialRun].join(" · ") : "(no match)";
}

describe("a stray line on the back changes nothing", () => {
  for (const extra of [["PLAYS GOLF AND SOCCER IN THE OFF-SEASON"], ["CAREER HIGHLIGHTS"], ["FAVORITE PLAYER:", "WALTER PAYTON"]]) {
    it(extra.join(" / "), async () => {
      assert.ok(CASES.length > 100, `${CASES.length} cards`);
      const plain = extra.map(() => "he likes to fish with his brother");
      for (const scan of CASES) assert.equal(await said(scan, extra), await said(scan, plain), scan.name);
    });
  }
});
