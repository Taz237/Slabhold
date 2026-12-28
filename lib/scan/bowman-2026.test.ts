import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loadChecklistsFor } from "@/lib/cards/checklist-load";
import { loadProductData } from "@/lib/cards/product-data";
import { SCAN_DIRECTORY } from "@/lib/players/scan-directory";
import { rankScanMatches, type ScanMatch } from "./match";
import { scanReadFrom } from "./session";

/** 2026 Bowman against the real list and checklist. Made-up reads. */
async function scan(front: string[], back: string[]): Promise<ScanMatch> {
  const [products, checklists] = await Promise.all([loadProductData(), loadChecklistsFor({ years: ["2026"], setBrand: "Bowman", sport: "Baseball" })]);
  const read = scanReadFrom({ lines: front, backLines: [...back, "2026 BOWMAN BASEBALL", "© 2026 THE TOPPS COMPANY"], image: null, kind: "card" }, SCAN_DIRECTORY);
  const [top] = rankScanMatches(read, [], { directory: SCAN_DIRECTORY, products, soldTitles: [], checklists }).matches;
  assert.ok(top);
  return top;
}

describe("2026 Bowman: the print run and the card number name the version together", () => {
  const NAMED = [
    ["No. 1", "AARON JUDGE", 499, "Sky Blue Border"],
    ["BP-1", "ETHAN HOLLIDAY", 499, "Sky Blue Border"],
    ["BCP-1", "ETHAN HOLLIDAY", 499, "Refractor"],
    ["BP-1", "ETHAN HOLLIDAY", 175, "Pink Border"],
    ["BCP-1", "ETHAN HOLLIDAY", 350, "Wave Refractor"],
    ["BCP-1", "ETHAN HOLLIDAY", 35, "Bowman Logofractor"],
  ] as const;
  for (const [number, player, run, parallel] of NAMED) {
    it(`${number} /${run} is the ${parallel}`, async () => {
      const top = await scan([player, "BOWMAN", `007/${run}`], [number, player]);
      assert.equal(top.parallel, parallel);
      assert.equal(top.serialRun, run);
    });
  }

  const OPEN: readonly [string, string[], string[]][] = [
    ["a run several versions share", ["ETHAN HOLLIDAY", "BOWMAN", "007/99"], ["BCP-1", "ETHAN HOLLIDAY"]],
    ["a run Topps gives no base version", ["ETHAN HOLLIDAY", "BOWMAN", "007/89"], ["BCP-1", "ETHAN HOLLIDAY"]],
    ["no number read, on a run paper and chrome share", ["ETHAN HOLLIDAY", "BOWMAN", "007/499"], ["ETHAN HOLLIDAY"]],
    ["a signed card, number read", ["AIVA ARQUETTE", "BOWMAN", "007/499"], ["CPA-AA", "AIVA ARQUETTE", "TOPPS CERTIFIED AUTOGRAPH ISSUE"]],
    ["a signed card, no number read", ["AIVA ARQUETTE", "BOWMAN", "007/499"], ["AIVA ARQUETTE", "TOPPS CERTIFIED AUTOGRAPH ISSUE"]],
    ["an insert, number read", ["THOMAS WHITE", "UNDER THE RADAR", "007/100"], ["UR-8"]],
    ["an insert, neither its number nor its player read", ["UNDER THE RADAR", "007/100"], []],
  ];
  for (const [name, front, back] of OPEN) {
    it(`${name}: asked, never named`, async () => {
      const top = await scan(front, back);
      assert.equal(top.parallel, "", `named ${top.parallel}`);
      assert.equal(top.sureness.parallel, "unsure");
    });
  }
});
