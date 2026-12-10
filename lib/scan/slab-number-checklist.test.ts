import assert from "node:assert/strict";
import { test } from "node:test";

import { loadChecklistsFor } from "@/lib/cards/checklist-load";
import { loadProductData } from "@/lib/cards/product-data";
import { SCAN_DIRECTORY } from "@/lib/players/scan-directory";
import { settleCapture } from "./alternates";
import { rankScanMatches, type ScanMatch } from "./match";
import { scanReadFrom } from "./session";

/**
 * A bare number from 1 to 10 on a slab's label is shaped like a grade, a jersey number and a card
 * number. The checklist never turns it into the card number through an insert or autograph
 * section, and never at all when the label printed no grade. Typed lines, made-up certs.
 */

async function scan(lines: string[]): Promise<ScanMatch> {
  const settled = settleCapture({ backLines: null, image: null, kind: "slab", lines }, SCAN_DIRECTORY);
  const checklists = await loadChecklistsFor({ years: ["2023-24"], setBrand: "Panini Prizm", sport: "Basketball" });
  assert.ok(checklists.length > 0);
  const top = rankScanMatches(scanReadFrom(settled, SCAN_DIRECTORY), [], { directory: SCAN_DIRECTORY, products: await loadProductData(), soldTitles: [], checklists }).matches[0];
  assert.ok(top);
  return top;
}

test("no grade anywhere: the bare 7 is not Jalen Green's card number, though an autograph section has him at #7", async () => {
  const top = await scan(["PSA", "2023 PANINI PRIZM", "JALEN GREEN", "7", "12345678"]);
  assert.equal(top.playerName, "Jalen Green");
  assert.equal(top.cardNumber, "");
  assert.equal(top.grade?.number ?? "", "");
});

test("a 7 after the cert is not the card number: only an autograph section has him there", async () => {
  const top = await scan(["PSA", "2023 PANINI PRIZM", "JALEN GREEN", "GEM MT 10", "12345678", "7"]);
  assert.equal(top.cardNumber, "");
  assert.equal(top.grade?.number, "10");
});

test("no grade anywhere: the bare 1 is not Victor Wembanyama's card number, though an insert has him at #1", async () => {
  const top = await scan(["PSA", "2023 PANINI PRIZM", "VICTOR WEMBANYAMA", "1", "12345678"]);
  assert.equal(top.playerName, "Victor Wembanyama");
  assert.equal(top.cardNumber, "");
  assert.equal(top.grade?.number ?? "", "");
});

test("a held-aside number is the card number when the base set has the player there", async () => {
  // Keegan Murray is base #7: a 7 after the cert is confirmed by the base set.
  const after = await scan(["PSA", "2023 PANINI PRIZM", "KEEGAN MURRAY", "GEM MT 10", "12345678", "7"]);
  assert.equal(after.playerName, "Keegan Murray");
  assert.equal(after.cardNumber, "7");
  // Jalen Brunson is base #9: a 9 beside MINT 9 is the same as the grade, and the base set confirms it.
  const same = await scan(["PSA", "2023 PANINI PRIZM", "JALEN BRUNSON", "9", "MINT 9", "12345678"]);
  assert.equal(same.cardNumber, "9");
  assert.equal(same.grade?.number, "9");
});

test("a bare number above 10 works as before: the checklist confirms it", async () => {
  // Jalen Green is base #29.
  const top = await scan(["PSA", "2023 PANINI PRIZM", "JALEN GREEN", "29", "GEM MT 10", "12345678"]);
  assert.equal(top.cardNumber, "29");
  assert.equal(top.grade?.number, "10");
});

test("the label's own bare 7 above the grade is still the card number", async () => {
  const top = await scan(["PSA", "2023 PANINI PRIZM", "JALEN GREEN", "7", "GEM MT 10", "12345678"]);
  assert.equal(top.cardNumber, "7");
  assert.equal(top.grade?.number, "10");
});
