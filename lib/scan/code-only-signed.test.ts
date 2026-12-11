import assert from "node:assert/strict";
import { test } from "node:test";

import { loadChecklistsFor } from "@/lib/cards/checklist-load";
import type { ChecklistProduct } from "@/lib/cards/checklists";
import { loadProductData } from "@/lib/cards/product-data";
import { SCAN_DIRECTORY } from "@/lib/players/scan-directory";
import { settleCapture } from "./alternates";
import { lookupLiveSolds } from "./live-solds";
import { rankScanMatches, type ScanMatch } from "./match";
import { scanReadFrom, type ScanCapture } from "./session";
import { versionChoicesFor } from "./version-list";

/**
 * Only the card code was read (NAA-DP), and our checklist has this player at that code in exactly
 * one section, an Autographs or Relics one: the card is marked auto or relic to match, an auto
 * searches with "auto", and it follows the own-versions rule (never Base, never the base card's
 * parallels). A code in two sections, or in a base or insert section, is left as it was.
 * Typed lines, real lists. Nothing is fetched.
 */

type Lines = { kind?: "card" | "slab"; lines: string[]; backLines?: string[] | null };

async function scan(over: Lines): Promise<{ top: ScanMatch | undefined; searches: string[] }> {
  const searches: string[] = [];
  const result = await lookupLiveSolds({ capture: { lines: over.lines, backLines: over.backLines ?? null, kind: over.kind ?? "card", look: null }, rows: [] }, "code-only-signed", {
    directory: SCAN_DIRECTORY,
    products: loadProductData,
    checklists: (key) => loadChecklistsFor(key),
    cachedTitles: async () => [],
    quickCompCache: async () => null,
    liveSearch: async (query) => {
      searches.push(query);
      return { ok: true, results: [], fetchedAt: "2026-11-12T20:00:00.000Z" };
    },
    storeQuickComp: async () => {},
  });
  return { top: result.matches[0], searches };
}

/** The same read against a made-up checklist, for the cases no real file has. */
async function scanWith(over: Lines, checklists: ChecklistProduct[]): Promise<ScanMatch | undefined> {
  const capture: ScanCapture = { backLines: null, image: null, kind: "card", ...over };
  const read = scanReadFrom(settleCapture(capture, SCAN_DIRECTORY), SCAN_DIRECTORY);
  return rankScanMatches(read, [], { directory: SCAN_DIRECTORY, products: await loadProductData(), soldTitles: [], checklists }).matches[0];
}

const names = (match: ScanMatch | undefined) => (match ? versionChoicesFor(match).map((option) => option.name) : []);
const topps = (year: string) => `© ${year} THE TOPPS COMPANY, INC. ALL RIGHTS RESERVED.`;
const peterson = (code: string): Lines => ({ lines: ["TOPPS", "DARRYN PETERSON"], backLines: [code, "DARRYN PETERSON", "2026-27 TOPPS BASKETBALL", topps("2026")] });
const RAINBOW = ["Rainbow Foilboard", "Green Rainbow", "Gold Rainbow", "Orange Rainbow", "Black Rainbow", "Red Rainbow", "FoilFractor"];

// --- fixed ---

test("NAA-DP, only the code read (New Applicants Autographs): auto, searches with auto, its own versions and never Base", async () => {
  const { top, searches } = await scan(peterson("NAA-DP"));
  assert.deepEqual([top?.playerName, top?.yearLabel, top?.setBrand, top?.cardNumber], ["Darryn Peterson", "2026-27", "Topps", "NAA-DP"]);
  assert.equal(top?.isAuto, true);
  assert.equal(top?.isRelic ?? false, false);
  assert.equal(searches[0], "Darryn Peterson Topps NAA-DP auto");
  assert.deepEqual(names(top), RAINBOW);
});

test("RPS-DP, only the code read (Rookie Photo Shoot Autographs): auto, its own two versions, never Base", async () => {
  const { top, searches } = await scan(peterson("RPS-DP"));
  assert.equal(top?.isAuto, true);
  assert.equal(searches[0], "Darryn Peterson Topps RPS-DP auto");
  assert.deepEqual(names(top), ["Red", "Platinum"]);
});

test("RO-DP, only the code read (Rise to the Occasion Relics): relic, not auto, no auto in the search, its own versions and never Base", async () => {
  const { top, searches } = await scan(peterson("RO-DP"));
  assert.equal(top?.isRelic, true);
  assert.equal(top?.isAuto, false);
  assert.ok(searches.length > 0 && searches.every((query) => !/\bauto\b/.test(query)), searches.join(" | "));
  assert.deepEqual(names(top), RAINBOW);
});

test("FF-DP (Franchise Fabrics) and RRR-DP (Rookie Roundball Remnants): relic", async () => {
  for (const code of ["FF-DP", "RRR-DP"]) {
    const { top } = await scan(peterson(code));
    assert.equal(top?.isRelic, true, code);
    assert.equal(top?.isAuto, false, code);
  }
});

// --- left as it was ---

const product = (sections: ChecklistProduct["sections"]): ChecklistProduct => ({
  sport: "Basketball",
  yearLabel: "2026-27",
  product: "Topps",
  source: "fixture",
  read: "2026-12-01",
  teams: ["Fixture Team"],
  sections,
});

test("a code in two sections (an Autographs one and a Relics one): left as it was", async () => {
  const top = await scanWith(peterson("ZZ-DP"), [
    product([
      { name: "Fixture Autographs", cards: [["ZZ-DP", "Darryn Peterson", 0]] },
      { name: "Fixture Relics", cards: [["ZZ-DP", "Darryn Peterson", 0]] },
    ]),
  ]);
  assert.equal(top?.cardNumber, "ZZ-DP");
  assert.equal(top?.isAuto, false);
  assert.equal(top?.isRelic ?? false, false);
});

test("a code that is also in an insert section: left as it was", async () => {
  const top = await scanWith(peterson("ZZ-DP"), [
    product([
      { name: "Fixture Autographs", cards: [["ZZ-DP", "Darryn Peterson", 0]] },
      { name: "Fixture Insert", cards: [["ZZ-DP", "Darryn Peterson", 0]] },
    ]),
  ]);
  assert.equal(top?.isAuto, false);
});

test("a code that is another player's in the Autographs section: left as it was", async () => {
  const top = await scanWith(peterson("ZZ-DP"), [product([{ name: "Fixture Autographs", cards: [["ZZ-DP", "Somebody Else", 0]] }])]);
  assert.equal(top?.isAuto ?? false, false);
});

test("a code in one insert section whose name has SIGNATURE but not last (Signature Moves): left as it was", async () => {
  const top = await scanWith(peterson("ZZ-DP"), [product([{ name: "Signature Moves", cards: [["ZZ-DP", "Darryn Peterson", 0]] }])]);
  assert.equal(top?.isAuto, false);
});

test("a code in an insert section (81BK-DP, 1981-82 Topps): not auto, not relic", async () => {
  const { top, searches } = await scan(peterson("81BK-DP"));
  assert.equal(top?.isAuto, false);
  assert.equal(top?.isRelic ?? false, false);
  assert.ok(searches.every((query) => !/\bauto\b/.test(query)));
});

test("a plain base card number is never marked from a section: Peterson #257", async () => {
  const { top } = await scan({ lines: ["TOPPS", "DARRYN PETERSON"], backLines: ["NO. 257", "DARRYN PETERSON", "2026-27 TOPPS BASKETBALL", topps("2026")] });
  assert.deepEqual([top?.cardNumber, top?.isAuto, top?.isRelic ?? false], ["257", false, false]);
  assert.equal(names(top)[0], "Base");
});

// --- unchanged ---

test("LU-DP with LEVEL UP SIGNATURES printed is unchanged: auto, its own versions", async () => {
  const { top, searches } = await scan({ lines: ["TOPPS", "DARRYN PETERSON", "LEVEL UP SIGNATURES"], backLines: ["LU-DP", "DARRYN PETERSON", "2026-27 TOPPS BASKETBALL", topps("2026")] });
  assert.equal(top?.isAuto, true);
  assert.equal(searches[0], "Darryn Peterson Topps LU-DP auto");
  assert.deepEqual(names(top), RAINBOW);
});

test("Griffin CPA-KG is unchanged: auto by its code, no versions offered (#418)", async () => {
  const { top } = await scan({ lines: ["BOWMAN CHROME", "1ST BOWMAN", "KONNOR GRIFFIN", "PITTSBURGH PIRATES", "SS"], backLines: ["CPA-KG", "KONNOR GRIFFIN", "SHORTSTOP", topps("2025")] });
  assert.equal(top?.isAuto, true);
  assert.deepEqual(names(top), []);
});

test("a slab is never marked from a section: NAA-DP on a label stays as the label says", async () => {
  const { top } = await scan({ kind: "slab", lines: ["PSA", "2026 TOPPS", "#NAA-DP", "DARRYN PETERSON", "GEM MT 10", "12345678"] });
  assert.equal(top?.isAuto ?? false, false);
});
