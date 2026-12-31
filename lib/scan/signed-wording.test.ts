import assert from "node:assert/strict";
import { mock, test } from "node:test";

import { loadChecklistsFor } from "@/lib/cards/checklist-load";
import { loadProductData } from "@/lib/cards/product-data";
import { SCAN_DIRECTORY } from "@/lib/players/scan-directory";
import { settleCapture } from "./alternates";
import { lookupLiveSolds, type LiveSoldsDeps } from "./live-solds";
import { rankScanMatches, scanChecklistKey, type ScanMatch } from "./match";
import { saysSignedTitle } from "./raw-text";
import { scanReadFrom, type ScanCapture } from "./session";

// Which seasons a search tries depends on the year it is run in, so the clock stands still here.
mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-10-28T12:00:00.000Z") });

/**
 * A signed card that says so with SIGNATURES, SIGNATURE or SIGNED on its own title or label line
 * is read as signed, the same as AUTOGRAPHS, and never searches as the unsigned card. A bio
 * sentence, a facsimile signature and a plain card stay as they were. Typed lines, made-up certs.
 */

type Lines = { kind: "card" | "slab"; lines: string[]; backLines?: string[] | null };

/** The normal scan path: settled, read, matched with the real lists, then the sold-price lookup. */
async function scan(over: Lines): Promise<{ top: ScanMatch | undefined; priced: ScanMatch | undefined; searches: string[] }> {
  const capture: ScanCapture = { backLines: null, image: null, ...over };
  const settled = settleCapture(capture, SCAN_DIRECTORY);
  const read = scanReadFrom(settled, SCAN_DIRECTORY);
  const key = scanChecklistKey(read, SCAN_DIRECTORY);
  const checklists = key ? await loadChecklistsFor(key) : [];
  const result = rankScanMatches(read, [], { directory: SCAN_DIRECTORY, products: await loadProductData(), soldTitles: [], checklists });
  const searches: string[] = [];
  const deps: LiveSoldsDeps = {
    directory: SCAN_DIRECTORY,
    products: loadProductData,
    checklists: (card) => loadChecklistsFor(card),
    cachedTitles: async () => [],
    quickCompCache: async () => null,
    liveSearch: async (query) => {
      searches.push(query);
      return { ok: true, results: [], fetchedAt: "2026-11-16T12:00:00.000Z" };
    },
    storeQuickComp: async () => {},
  };
  const solds = await lookupLiveSolds({ capture: { lines: settled.lines, backLines: settled.backLines, kind: settled.kind }, rows: [] }, "fixture-user", deps);
  return { top: result.matches[0], priced: solds.matches[0], searches };
}

const raw = (player: string, ...title: string[]): Lines => ({
  kind: "card",
  lines: ["PRIZM"],
  backLines: ["NO. 24", player, ...title, "2025-26 PANINI PRIZM BASKETBALL"],
});
const slab = (...title: string[]): Lines => ({ kind: "slab", lines: ["PSA", "2025 PANINI PRIZM", "#24", "ANFERNEE HARDAWAY", ...title, "GEM MT 10", "12345678"] });

const card = (match: ScanMatch | undefined) => [match?.playerName, match?.yearLabel, match?.setBrand, match?.cardNumber];
const UNSIGNED_SEARCHES = ["Jaden Akins Panini Prizm 24", "Jaden Akins 24"];

const SIGNED_RAW: Record<string, { lines: Lines; player: string; subset?: string }> = {
  "PRIZM SIGNATURES": { lines: raw("JADEN AKINS", "PRIZM SIGNATURES"), player: "Jaden Akins", subset: "Prizm Signatures" },
  "LEGACY SIGNATURES": { lines: raw("ANFERNEE HARDAWAY", "LEGACY SIGNATURES"), player: "Anfernee Hardaway", subset: "Legacy Signatures" },
  "SENSATIONAL SIGNATURES": { lines: raw("JADEN AKINS", "SENSATIONAL SIGNATURES"), player: "Jaden Akins", subset: "Sensational Signatures" },
  SIGNED: { lines: raw("JADEN AKINS", "SIGNED"), player: "Jaden Akins" },
  SIGNATURE: { lines: raw("JADEN AKINS", "SIGNATURE"), player: "Jaden Akins" },
};

for (const [title, { lines, player, subset }] of Object.entries(SIGNED_RAW)) {
  test(`a raw card whose back prints ${title}: signed, and never the unsigned card's search`, async () => {
    const { top, priced, searches } = await scan(lines);
    assert.deepEqual(card(top), [player, "2025-26", "Panini Prizm", "24"]);
    assert.equal(top?.isAuto, true);
    assert.equal(top?.subset, subset);
    assert.equal(priced?.isAuto, true);
    // The same search AUTOGRAPHS gets: the signed card first.
    assert.equal(searches[0], `${player} Prizm 24 auto`);
    assert.equal(searches[1], `${player} 24 auto`);
    assert.notEqual(searches[0], `${player} Panini Prizm 24`);
    assert.notEqual(searches[0], `${player} 24`);
  });
}

test("a slab whose label prints LEGACY SIGNATURES: signed, the same as PRIZM AUTOGRAPHS", async () => {
  const signatures = await scan(slab("LEGACY SIGNATURES"));
  const autographs = await scan(slab("PRIZM AUTOGRAPHS"));
  assert.deepEqual(card(signatures.top), ["Anfernee Hardaway", "2025-26", "Panini Prizm", "24"]);
  assert.equal(signatures.top?.isAuto, true);
  assert.equal(signatures.priced?.isAuto, true);
  assert.equal(autographs.top?.isAuto, true);
  assert.deepEqual(signatures.top?.sureness, autographs.top?.sureness);
  assert.deepEqual(signatures.top?.grade, autographs.top?.grade);
  assert.deepEqual(signatures.searches, autographs.searches);
});

test("a slab whose label prints SIGNED on its own line: signed", async () => {
  const { top } = await scan(slab("SIGNED"));
  assert.equal(top?.isAuto, true);
});

// --- must stay as they are ---

test("PRIZM AUTOGRAPHS is unchanged: signed, searches with auto", async () => {
  const { top, searches } = await scan(raw("JADEN AKINS", "PRIZM AUTOGRAPHS"));
  assert.deepEqual(card(top), ["Jaden Akins", "2025-26", "Panini Prizm", "24"]);
  assert.equal(top?.isAuto, true);
  assert.equal(top?.subset, "Prizm Autographs");
  assert.deepEqual(searches, ["Jaden Akins Prizm 24 auto", "Jaden Akins 24 auto", "Jaden Akins Prizm 24", "Jaden Akins 24", "2024-25 Prizm auto"]);
});

test("the Inception Makai Lemon autograph is unchanged: signed, RAV-ML", async () => {
  const { top, searches } = await scan({
    kind: "card",
    lines: ["TOPPS CERTIFIED AUTOGRAPH ISSUE", "MAKAI LEMON"],
    backLines: ["RAV-ML", "MAKAI LEMON", "ROOKIE AUTOGRAPH VARIATIONS CARD", "2026 TOPPS INCEPTION"],
  });
  assert.deepEqual(card(top), ["Makai Lemon", "2026", "Topps Inception", "RAV-ML"]);
  assert.equal(top?.isAuto, true);
  assert.equal(top?.subset, "Rookie Autograph Variations");
  assert.equal(searches[0], "Makai Lemon Inception RAV-ML auto");
});

test("the Puka Nacua AUTO 10 slab is unchanged: signed", async () => {
  const { top } = await scan({ kind: "slab", lines: ["PSA", "2023 DONRUSS OPTIC", "#238", "PUKA NACUA", "AUTHENTIC", "STARS", "AUTO 10", "87654321"] });
  assert.deepEqual(card(top), ["Puka Nacua", "2023", "Donruss Optic", "238"]);
  assert.equal(top?.isAuto, true);
});

test("the plain unsigned Jaden Akins #24 is unchanged: not signed, the same searches", async () => {
  const { top, priced, searches } = await scan(raw("JADEN AKINS"));
  assert.deepEqual(card(top), ["Jaden Akins", "2025-26", "Panini Prizm", "24"]);
  assert.equal(top?.isAuto, false);
  assert.equal(top?.subset, undefined);
  assert.equal(priced?.isAuto, false);
  assert.deepEqual(searches, UNSIGNED_SEARCHES);
});

test("a plain slab is unchanged: not signed", async () => {
  const { top } = await scan(slab());
  assert.equal(top?.isAuto, false);
});

const NOT_SIGNED: Record<string, string[]> = {
  "a bio sentence that says SIGNED": ["AKINS SIGNED WITH THE MAGIC IN 2025."],
  "a bio sentence that says SIGNATURE": ["HIS SIGNATURE MOVE IS THE STEP-BACK THREE."],
  "a bio that wraps and ends on SIGNED": ["THE MAGIC WERE THRILLED WHEN AKINS FINALLY", "SIGNED"],
  "a short line that ends in a full stop": ["HE SIGNED."],
  "SIGNATURE SERIES, where the word is not the title's last": ["SIGNATURE SERIES"],
  "SIGNATURE MOVES, an unsigned insert's name": ["SIGNATURE MOVES"],
  "a word that only holds the letters": ["DESIGNED BY PANINI"],
};

for (const [name, title] of Object.entries(NOT_SIGNED)) {
  test(`${name}: not signed, searches as the plain card`, async () => {
    const { top, priced, searches } = await scan(raw("JADEN AKINS", ...title));
    assert.deepEqual(card(top), ["Jaden Akins", "2025-26", "Panini Prizm", "24"]);
    assert.equal(top?.isAuto, false);
    assert.equal(priced?.isAuto, false);
    assert.deepEqual(searches, UNSIGNED_SEARCHES);
  });
}

test("FACSIMILE SIGNATURE keeps today's behavior: not signed, searches as the plain card", async () => {
  for (const title of [["FACSIMILE SIGNATURE"], ["FACSIMILE", "SIGNATURE"], ["FACSIMILE SIGNATURES"]]) {
    const { top, searches } = await scan(raw("JADEN AKINS", ...title));
    assert.deepEqual(card(top), ["Jaden Akins", "2025-26", "Panini Prizm", "24"]);
    assert.equal(top?.isAuto, false);
    assert.deepEqual(searches, UNSIGNED_SEARCHES);
  }
  const label = await scan(slab("FACSIMILE SIGNATURE"));
  assert.equal(label.top?.isAuto, false);
});

test("FACSIMILE AUTOGRAPH is a printed signature: not signed, and not searched as an auto", async () => {
  const { top, searches } = await scan(raw("JADEN AKINS", "FACSIMILE AUTOGRAPH"));
  assert.equal(top?.isAuto, false);
  assert.equal(top?.subset, "Facsimile Autograph");
  assert.doesNotMatch(searches[0] ?? "", /\bauto\b/);
});

test("the reprint rules are unchanged: REPRINT with SIGNATURES is still no card", async () => {
  const { top, searches } = await scan(raw("JADEN AKINS", "REPRINT", "PRIZM SIGNATURES"));
  assert.equal(top, undefined);
  assert.deepEqual(searches, []);
});

test("the title rule: whole words on a short line of letters only", () => {
  for (const line of ["PRIZM SIGNATURES", "LEGACY SIGNATURES", "SENSATIONAL SIGNATURES", "ROOKIE SIGNATURES PRIZMS", "SIGNATURES", "SIGNED", "SIGNATURE", "ROOKIE SIGNATURE", "SIGNATURE CARD"]) {
    assert.equal(saysSignedTitle(line), true, line);
  }
  for (const line of ["SIGNATURE SERIES", "SIGNATURE MOVES", "HE SIGNED", "RECENTLY SIGNED", "SIGNED IN 2025", "SIGNED.", "DESIGNED", "FACSIMILE SIGNATURE", "FACSIMILE SIGNATURES", "HIS SIGNATURES WERE ALL OVER THE DRAFT CLASS"]) {
    assert.equal(saysSignedTitle(line), false, line);
  }
  assert.equal(saysSignedTitle("SIGNATURE", "FACSIMILE"), false);
  assert.equal(saysSignedTitle("SIGNED", "THE MAGIC WERE THRILLED WHEN AKINS FINALLY"), false);
});
