import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { loadChecklistsFor } from "@/lib/cards/checklist-load";
import { loadProductData } from "@/lib/cards/product-data";
import { SCAN_DIRECTORY } from "@/lib/players/scan-directory";
import { settleCapture } from "./alternates";
import { BACK_BAKEOFF_CASES } from "./bakeoff-fixtures-back";
import { LOOKUP_BAKEOFF_CASES } from "./bakeoff-fixtures-lookup";
import { PLAYER_LIST_BAKEOFF_CASES } from "./bakeoff-fixtures-players";
import { WIDE_BAKEOFF_CASES } from "./bakeoff-fixtures-wide";
import type { BakeoffCase } from "./bakeoff-fixtures";
import { rankScanMatches, scanChecklistKey, type ScanMatch } from "./match";
import { scanReadFrom } from "./session";

/**
 * A card with no readable player still keeps a year and a set that were printed in full.
 * The player and the card # stay open. Taken from the bake-off cases that were open on
 * those two fields for this reason (All, with the checklist).
 */

const products = loadProductData();

function caseNamed(cases: readonly BakeoffCase[], name: string): BakeoffCase {
  const scan = cases.find((item) => item.name === name);
  if (!scan) throw new Error(name);
  return scan;
}

async function shown(scan: BakeoffCase): Promise<ScanMatch | undefined> {
  const capture = settleCapture(
    {
      lines: scan.front,
      backLines: scan.back,
      image: null,
      kind: scan.kind === undefined ? "card" : scan.kind,
      alternates: scan.alternates ?? null,
      backAlternates: scan.backAlternates ?? null,
      cert: scan.barcodeCert ?? null,
    },
    SCAN_DIRECTORY,
  );
  const read = scanReadFrom(capture, SCAN_DIRECTORY);
  const key = scanChecklistKey(read, SCAN_DIRECTORY);
  const checklists = [...(scan.checklist ?? []), ...(key ? await loadChecklistsFor(key) : [])];
  return rankScanMatches(read, scan.rows ?? [], {
    directory: SCAN_DIRECTORY,
    products: await products,
    soldTitles: scan.titles ?? [],
    checklists,
  }).matches[0];
}

const prizmNoNumber = caseNamed(LOOKUP_BAKEOFF_CASES, "Trap: the card # didn't read: no lookup, the player stays open");
const dallas = caseNamed(BACK_BAKEOFF_CASES, "Back trap: 2025 Prizm, no name, DALLAS COWBOYS and a bare 332 (Dart's number)");
const bowmanU = caseNamed(WIDE_BAKEOFF_CASES, "New product trap: only QUARTERBACK and a school read, so the player stays open");
const colorWords = caseNamed(PLAYER_LIST_BAKEOFF_CASES, "Card words: a color and rookie line (GOLD ROOKIE, RED WAVE) names nobody");

describe("a printed year and set still show when no player was read", () => {
  it("2023 Prizm, no name and no card #: the year and the set, nothing else", async () => {
    const match = await shown(prizmNoNumber);
    assert.equal(match?.playerName ?? "", "");
    assert.equal(match?.yearLabel, "2023");
    assert.equal(match?.setBrand, "Panini Prizm");
    assert.equal(match?.cardNumber ?? "", "");
    assert.equal(match?.parallel ?? "", "");
    assert.equal(match?.serialRun ?? null, null);
  });

  it("2025 Prizm and Dallas Cowboys, with a bare 332: not Dart, and 332 is not the card #", async () => {
    const match = await shown(dallas);
    assert.equal(match?.playerName ?? "", "");
    assert.equal(match?.yearLabel, "2025");
    assert.equal(match?.setBrand, "Panini Prizm");
    assert.equal(match?.cardNumber ?? "", "");
    assert.equal(match?.parallel ?? "", "");
  });

  it("Bowman, a school and the Chrome line, no name: Bowman U Chrome in the © year", async () => {
    const match = await shown(bowmanU);
    assert.equal(match?.playerName ?? "", "");
    assert.equal(match?.yearLabel, "2026");
    assert.equal(match?.setBrand, "Bowman U Chrome");
    assert.equal(match?.cardNumber ?? "", "");
    assert.equal(match?.parallel ?? "", "");
    assert.equal(match?.serialRun ?? null, null);
  });

  it("GOLD ROOKIE and RED WAVE name nobody: not a player, not a parallel, and PRIZM alone is not the set", async () => {
    const match = await shown(colorWords);
    assert.equal(match?.playerName ?? "", "");
    assert.equal(match?.parallel ?? "", "");
    assert.equal(match?.cardNumber ?? "", "");
    // "PRIZM" is also Draft Picks and the WNBA set. One logo word is not enough to name a set
    // when nothing else on the card says which, and the two color lines must not become the parallel.
    assert.equal(match?.setBrand ?? "", "");
    assert.equal(match?.serialRun ?? null, null);
  });
});
