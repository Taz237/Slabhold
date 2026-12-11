import assert from "node:assert/strict";
import { test } from "node:test";

import { loadChecklistsFor } from "@/lib/cards/checklist-load";
import { checklistPhrase } from "@/lib/cards/checklist-phrase";
import { loadProductData } from "@/lib/cards/product-data";
import { SCAN_DIRECTORY } from "@/lib/players/scan-directory";
import { lookupLiveSolds } from "./live-solds";
import type { ScanMatch } from "./match";

/**
 * The card prints "IMMACULATE COLLECTION"; the store files the set as "Panini Immaculate" (the Add
 * card spelling). They are one product, so the card finds its checklist. The college set
 * ("Immaculate Collection Collegiate") is a different product and stays apart.
 * Typed lines, real lists. Nothing is fetched.
 */

type Lines = { kind?: "card" | "slab"; lines: string[]; backLines?: string[] | null };

async function scan(over: Lines): Promise<ScanMatch | undefined> {
  const result = await lookupLiveSolds({ capture: { lines: over.lines, backLines: over.backLines ?? null, kind: over.kind ?? "card", look: null }, rows: [] }, "immaculate", {
    directory: SCAN_DIRECTORY,
    products: loadProductData,
    checklists: (key) => loadChecklistsFor(key),
    cachedTitles: async () => [],
    quickCompCache: async () => null,
    liveSearch: async () => ({ ok: true, results: [], fetchedAt: "2026-11-12T20:00:00.000Z" }),
    storeQuickComp: async () => {},
  });
  return result.matches[0];
}

const panini = (year: string) => `© ${year} PANINI AMERICA, INC. PRINTED IN THE USA.`;

test("'Immaculate Collection' and 'Panini Immaculate' are one product, however it is written", () => {
  assert.equal(checklistPhrase("Panini Immaculate Collection"), checklistPhrase("Panini Immaculate"));
  assert.equal(checklistPhrase("Immaculate Collection"), checklistPhrase("Panini Immaculate"));
  assert.equal(checklistPhrase("2020-21 Panini Immaculate Collection Basketball"), checklistPhrase("Panini Immaculate"));
});

test("the college set stays its own product, and other sets are untouched", () => {
  assert.notEqual(checklistPhrase("Immaculate Collection Collegiate"), checklistPhrase("Panini Immaculate"));
  assert.notEqual(checklistPhrase("Panini Flawless"), checklistPhrase("Panini Immaculate"));
  assert.equal(checklistPhrase("Panini National Treasures"), "national treasures");
});

test("2020-21 Immaculate Collection basketball, No. 69, name not read: the checklist names Anthony Edwards", async () => {
  const top = await scan({ lines: ["IMMACULATE"], backLines: ["No. 69", "2020-21 PANINI - IMMACULATE COLLECTION BASKETBALL", panini("2021")] });
  assert.deepEqual([top?.playerName, top?.yearLabel, top?.cardNumber], ["Anthony Edwards", "2020-21", "69"]);
});

test("2021 Immaculate Collection football, No. 13, name not read: the checklist names Joe Burrow", async () => {
  const top = await scan({ lines: ["IMMACULATE"], backLines: ["No. 13", "2021 PANINI - IMMACULATE COLLECTION FOOTBALL", panini("2021")] });
  assert.deepEqual([top?.playerName, top?.yearLabel, top?.cardNumber], ["Joe Burrow", "2021", "13"]);
});

test("unchanged: with the name read, the card is the same card", async () => {
  const top = await scan({ lines: ["IMMACULATE", "LAMELO BALL"], backLines: ["No. 10", "LAMELO BALL", "2021-22 PANINI - IMMACULATE COLLECTION BASKETBALL", panini("2022")] });
  assert.deepEqual([top?.playerName, top?.yearLabel, top?.cardNumber], ["LaMelo Ball", "2021-22", "10"]);
});

test("unchanged: a set with no file for that year stays open, never filled from another year", async () => {
  const top = await scan({ lines: ["IMMACULATE"], backLines: ["No. 69", "2023-24 PANINI - IMMACULATE COLLECTION BASKETBALL", panini("2024")] });
  assert.equal(top?.playerName ?? "", "");
});
