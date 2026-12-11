import assert from "node:assert/strict";
import { test } from "node:test";

import { loadChecklistsFor } from "@/lib/cards/checklist-load";
import { loadProductData } from "@/lib/cards/product-data";
import { SCAN_DIRECTORY } from "@/lib/players/scan-directory";
import { lookupLiveSolds } from "./live-solds";
import type { ScanMatch } from "./match";
import { versionChoicesFor } from "./version-list";

/**
 * "FACSIMILE AUTOGRAPH", "FACSIMILE AUTO" and "FACSIMILE SIGNATURE" are a signature printed on the
 * card, not signed by hand: the card is never marked signed and never searched as an auto. A card
 * that is signed says so somewhere else (AUTOGRAPH on its own, the certified notice, a slab's auto
 * grade), and that still counts. Typed lines, real lists. Nothing is fetched.
 */

type Lines = { kind?: "card" | "slab"; lines: string[]; backLines?: string[] | null };

async function scan(over: Lines): Promise<{ top: ScanMatch | undefined; searches: string[] }> {
  const searches: string[] = [];
  const result = await lookupLiveSolds({ capture: { lines: over.lines, backLines: over.backLines ?? null, kind: over.kind ?? "card", look: null }, rows: [] }, "printed-signature", {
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
const LEGAL = "© 2025 PANINI AMERICA, INC. PRINTED IN THE USA.";
const akins = (...extra: string[]): Lines => ({ lines: ["PRIZM"], backLines: ["NO. 24", "JADEN AKINS", ...extra, "2025-26 PANINI PRIZM BASKETBALL", LEGAL] });
const slab = (...variety: string[]): Lines => ({ kind: "slab", lines: ["PSA", "2025 PANINI PRIZM", "JADEN AKINS", ...variety, "#24", "GEM MT 10", "51234567"] });

// --- fixed ---

for (const wording of [["FACSIMILE AUTOGRAPH"], ["FACSIMILE AUTO"], ["FACSIMILE AUTOGRAPHED"], ["FACSIMILE", "AUTOGRAPH"], ["Facsimile Autograph"]]) {
  test(`a raw card that prints ${wording.join(" / ")} is not signed, and is not searched as an auto`, async () => {
    const { top, searches } = await scan(akins(...wording));
    assert.deepEqual([top?.playerName, top?.yearLabel, top?.setBrand, top?.cardNumber], ["Jaden Akins", "2025-26", "Panini Prizm", "24"]);
    assert.equal(top?.isAuto, false);
    assert.ok(searches.length > 0);
    for (const query of searches) assert.doesNotMatch(query, /\bauto\b/i);
  });
}

test("FACSIMILE AUTOGRAPH is offered the same versions as FACSIMILE SIGNATURE: the set's own list", async () => {
  const printed = await scan(akins("FACSIMILE AUTOGRAPH"));
  const signature = await scan(akins("FACSIMILE SIGNATURE"));
  assert.ok(names(printed.top).length >= 48);
  assert.deepEqual(names(printed.top), names(signature.top));
});

for (const variety of [["FACSIMILE AUTO"], ["FACSIMILE AUTOGRAPH"]]) {
  test(`a slab whose label says ${variety.join(" ")} is not signed`, async () => {
    const { top } = await scan(slab(...variety));
    assert.deepEqual([top?.playerName, top?.cardNumber], ["Jaden Akins", "24"]);
    assert.equal(top?.isAuto, false);
  });
}

// --- unchanged ---

test("unchanged: FACSIMILE SIGNATURE is not signed", async () => {
  const { top, searches } = await scan(akins("FACSIMILE SIGNATURE"));
  assert.equal(top?.isAuto, false);
  for (const query of searches) assert.doesNotMatch(query, /\bauto\b/i);
});

test("unchanged: a card that prints AUTOGRAPH is signed and searched as an auto", async () => {
  const { top, searches } = await scan({ lines: ["PRIZM", "AUTOGRAPH"], backLines: ["NO. 24", "JADEN AKINS", "2025-26 PANINI PRIZM BASKETBALL", LEGAL] });
  assert.equal(top?.isAuto, true);
  assert.match(searches[0] ?? "", /\bauto\b/);
});

test("unchanged: a signed card that also carries a printed signature is still signed", async () => {
  const { top } = await scan(akins("FACSIMILE AUTOGRAPH", "THE AUTOGRAPH ON THIS CARD IS GUARANTEED BY PANINI AMERICA, INC."));
  assert.equal(top?.isAuto, true);
});

test("unchanged: a plain base card is not signed and is offered Base", async () => {
  const { top } = await scan(akins());
  assert.equal(top?.isAuto, false);
  assert.ok(names(top).includes("Base"));
});

test("unchanged: a slab that says AUTO, or has an auto grade, is signed", async () => {
  assert.equal((await scan(slab("ROOKIE AUTO"))).top?.isAuto, true);
  assert.equal((await scan({ kind: "slab", lines: ["PSA", "2025 PANINI PRIZM", "JADEN AKINS", "ROOKIE SIGNATURES", "#24", "GEM MT 10", "AUTO 10", "51234567"] })).top?.isAuto, true);
});

test("unchanged: a slab that says only FACSIMILE is still a reprint, never the original", async () => {
  const { top } = await scan(slab("FACSIMILE"));
  assert.equal(top, undefined);
});
