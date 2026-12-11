import assert from "node:assert/strict";
import { test } from "node:test";

import { loadChecklistsFor } from "@/lib/cards/checklist-load";
import { loadProductData } from "@/lib/cards/product-data";
import { SCAN_DIRECTORY } from "@/lib/players/scan-directory";
import { lookupLiveSolds } from "./live-solds";
import type { ScanMatch } from "./match";
import { versionChoicesFor } from "./version-list";

/**
 * Some signed sections don't say so in their name ("Contemporary Marks"). The checklist store has
 * no signed mark on a section, and a name alone proves nothing ("Own the Game" is an unsigned
 * insert in 2000 Topps). So the card is marked signed only when the card itself says so (its
 * certified-autograph notice), and never from the section's name alone. This locks that in.
 * Typed lines, real lists. Nothing is fetched.
 */

type Lines = { lines: string[]; backLines: string[] };

async function scan(over: Lines): Promise<{ top: ScanMatch | undefined; searches: string[] }> {
  const searches: string[] = [];
  const result = await lookupLiveSolds({ capture: { lines: over.lines, backLines: over.backLines, kind: "card", look: null }, rows: [] }, "unnamed-signed", {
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

const names = (match: ScanMatch | undefined) => (match ? versionChoicesFor(match).map((option) => option.name) : []);
const LEGAL = "© 2026 THE TOPPS COMPANY, INC. ALL RIGHTS RESERVED.";
const black = (front: string[], ...extra: string[]): Lines => ({ lines: ["TOPPS", ...front, "ANTHONY BLACK"], backLines: ["CM-AB", "ANTHONY BLACK", ...extra, "2026-27 TOPPS BASKETBALL", LEGAL] });

test("Contemporary Marks, and the card carries the certified autograph notice: signed, searched as an auto, never offered Base", async () => {
  const { top, searches } = await scan(black(["CONTEMPORARY MARKS"], "TOPPS CERTIFIED AUTOGRAPH ISSUE"));
  assert.deepEqual([top?.playerName, top?.yearLabel, top?.setBrand, top?.cardNumber, top?.insertName], ["Anthony Black", "2026-27", "Topps", "CM-AB", "Contemporary Marks"]);
  assert.equal(top?.isAuto, true);
  assert.match(searches[0] ?? "", /\bauto\b/);
  assert.ok(names(top).length > 0 && !names(top).includes("Base"));
});

test("Contemporary Marks named on the card, nothing says signed: the right card, not marked signed from the name alone", async () => {
  const { top, searches } = await scan(black(["CONTEMPORARY MARKS"]));
  assert.deepEqual([top?.playerName, top?.cardNumber, top?.insertName], ["Anthony Black", "CM-AB", "Contemporary Marks"]);
  assert.equal(top?.isAuto, false);
  assert.doesNotMatch(searches[0] ?? "", /\bauto\b/);
});

test("only the code CM-AB read: the right card, not marked signed from the section's name alone", async () => {
  const { top } = await scan(black([]));
  assert.deepEqual([top?.playerName, top?.cardNumber, top?.insertName], ["Anthony Black", "CM-AB", "Contemporary Marks"]);
  assert.equal(top?.isAuto, false);
});
