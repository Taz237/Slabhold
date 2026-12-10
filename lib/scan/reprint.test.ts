import assert from "node:assert/strict";
import { test } from "node:test";

import { loadChecklistsFor } from "@/lib/cards/checklist-load";
import { loadProductData } from "@/lib/cards/product-data";
import { SCAN_DIRECTORY } from "@/lib/players/scan-directory";
import { settleCapture } from "./alternates";
import { lookupLiveSolds, type LiveSoldsDeps } from "./live-solds";
import { rankScanMatches, scanChecklistKey, scanPlayerName, type ScanMatchResult } from "./match";
import { missReadFromScan, type MissRead } from "./miss-finder";
import { linesSayReprint } from "./reprint";
import { scanReadFrom, sheetStateFrom, type ScanCapture } from "./session";

/**
 * A reprint prints the original's year, set and card #, and is worth a tiny fraction of it. When
 * the card or the label says REPRINT, REPRINTS, REPRINTED or FACSIMILE, the scan never settles on
 * the original: no card is shown, nothing is searched or priced, and the year, set and card # stay
 * open. Typed lines, made-up certs.
 */

type Lines = { kind: "card" | "slab"; lines: string[]; backLines?: string[] | null };

type Scanned = { result: ScanMatchResult; chips: MissRead; searches: number; cacheReads: number; solds: Awaited<ReturnType<typeof lookupLiveSolds>> };

/** The normal scan path: settled, read, matched with the real lists, then the sold-price lookup. */
async function scan(over: Lines): Promise<Scanned> {
  const capture: ScanCapture = { backLines: null, image: null, ...over };
  const settled = settleCapture(capture, SCAN_DIRECTORY);
  const read = scanReadFrom(settled, SCAN_DIRECTORY);
  const key = scanChecklistKey(read, SCAN_DIRECTORY);
  const checklists = key ? await loadChecklistsFor(key) : [];
  const result = rankScanMatches(read, [], { directory: SCAN_DIRECTORY, products: await loadProductData(), soldTitles: [], checklists });
  let searches = 0;
  let cacheReads = 0;
  const deps: LiveSoldsDeps = {
    directory: SCAN_DIRECTORY,
    products: loadProductData,
    checklists: (card) => loadChecklistsFor(card),
    cachedTitles: async () => {
      cacheReads += 1;
      return [];
    },
    quickCompCache: async () => {
      cacheReads += 1;
      return null;
    },
    liveSearch: async () => {
      searches += 1;
      return { ok: true, results: [], fetchedAt: "2026-11-16T12:00:00.000Z" };
    },
    storeQuickComp: async () => {},
  };
  const solds = await lookupLiveSolds(
    { capture: { lines: settled.lines, backLines: settled.backLines, kind: settled.kind }, rows: [], pin: { playerName: "Mickey Mantle", sport: "Baseball", yearLabel: "1952", setBrand: "Topps", cardNumber: "311", insertName: "Rookie Reprints", isRookie: false } },
    "fixture-user",
    deps,
  );
  return { result, chips: missReadFromScan(read, scanPlayerName(read, SCAN_DIRECTORY)), searches, cacheReads, solds };
}

const REPRINTS: Record<string, Lines> = {
  "a raw Mantle whose back says REPRINT": { kind: "card", lines: ["TOPPS", "MICKEY MANTLE"], backLines: ["1952 TOPPS", "REPRINT", "MICKEY MANTLE", "311"] },
  "a raw back that says REPRINT OF 1952 TOPPS": { kind: "card", lines: [], backLines: ["1952 TOPPS", "REPRINT OF 1952 TOPPS", "311"] },
  "a raw front that says REPRINT": { kind: "card", lines: ["TOPPS", "REPRINT", "MICKEY MANTLE", "1952"] },
  "a slab label that says 1952 TOPPS REPRINT": { kind: "slab", lines: ["PSA", "1952 TOPPS REPRINT", "MICKEY MANTLE", "311", "GEM MT 10", "12345678"] },
  "a raw Mays back that says 1994 REPRINT": { kind: "card", lines: [], backLines: ["1959 TOPPS", "1994 REPRINT", "WILLIE MAYS"] },
  "a raw back that says FACSIMILE": { kind: "card", lines: [], backLines: ["1952 TOPPS", "FACSIMILE", "311"] },
  "a slab whose back through the case says REPRINTED": { kind: "slab", lines: ["PSA", "1952 TOPPS", "MICKEY MANTLE", "#311", "GEM MT 10", "12345678"], backLines: ["REPRINTED 1996", "311"] },
  "a raw back that says TOPPS REPRINTS": { kind: "card", lines: ["MICKEY MANTLE"], backLines: ["TOPPS REPRINTS", "1952 TOPPS", "311"] },
};

for (const [name, lines] of Object.entries(REPRINTS)) {
  test(`${name}: never the original card, nothing searched or priced, year, set and # left open`, async () => {
    const { result, chips, searches, cacheReads, solds } = await scan(lines);
    assert.deepEqual(result.matches, []);
    assert.equal(result.unpinned, true);
    assert.equal(result.settled, false);
    // The sheet's own "We couldn't pin this one down": no new screen.
    assert.deepEqual(sheetStateFrom(result, true), { kind: "none", offline: false, unpinned: true });
    assert.deepEqual(solds.matches, []);
    assert.deepEqual(solds.comp, { status: "none" });
    assert.equal(solds.query, null);
    assert.equal(searches, 0);
    assert.equal(cacheReads, 0);
    // The chips the search starts from never carry the original's year, set or card #.
    assert.equal(chips.year, "");
    assert.equal(chips.set, "");
    assert.equal(chips.number, "");
  });
}

test("the same Mantle back without REPRINT is unchanged: 1952 Topps #311, Base", async () => {
  const { result, chips } = await scan({ kind: "card", lines: ["TOPPS", "MICKEY MANTLE"], backLines: ["1952 TOPPS", "MICKEY MANTLE", "311"] });
  const top = result.matches[0];
  assert.ok(top);
  assert.deepEqual([top.playerName, top.yearLabel, top.setBrand, top.cardNumber, top.parallel], ["Mickey Mantle", "1952", "Topps", "311", "Base"]);
  assert.deepEqual(top.sureness, { player: "sure", year: "likely", set: "likely", number: "sure", parallel: "likely" });
  assert.equal(result.unpinned, undefined);
  assert.deepEqual([chips.set, chips.number], ["Topps", "311"]);
});

test("the same Mays back without REPRINT is unchanged: Willie Mays, 1959", async () => {
  const { result } = await scan({ kind: "card", lines: [], backLines: ["1959 TOPPS", "WILLIE MAYS"] });
  const top = result.matches[0];
  assert.ok(top);
  assert.deepEqual([top.playerName, top.yearLabel, top.setBrand, top.cardNumber, top.parallel], ["Willie Mays", "1959", "", "", ""]);
  assert.deepEqual(top.sureness, { player: "sure", year: "likely", set: "unsure", number: "unsure", parallel: "unsure" });
});

test("a real vintage slab is unchanged: 1952 Topps #311 PSA 10, Base, all sure", async () => {
  const { result } = await scan({ kind: "slab", lines: ["PSA", "1952 TOPPS", "MICKEY MANTLE", "#311", "GEM MT 10", "12345678"] });
  const top = result.matches[0];
  assert.ok(top);
  assert.deepEqual([top.playerName, top.yearLabel, top.setBrand, top.cardNumber, top.parallel, top.grade?.number], ["Mickey Mantle", "1952", "Topps", "311", "Base", "10"]);
  assert.deepEqual(top.sureness, { player: "sure", year: "sure", set: "sure", number: "sure", parallel: "sure" });
});

test("RP as a pitcher's position is not a reprint: the card is unchanged", async () => {
  const back = ["MARIANO RIVERA", "RP", "NEW YORK YANKEES", "2010 TOPPS", "No. 100"];
  assert.equal(linesSayReprint(back), false);
  const { result } = await scan({ kind: "card", lines: ["TOPPS", "MARIANO RIVERA"], backLines: back });
  const top = result.matches[0];
  assert.ok(top);
  assert.deepEqual([top.playerName, top.yearLabel, top.setBrand, top.cardNumber], ["Mariano Rivera", "2010", "Topps", "100"]);
  assert.deepEqual(top.sureness, { player: "sure", year: "likely", set: "likely", number: "sure", parallel: "unsure" });
});

test("only the whole words count", () => {
  for (const line of ["REPRINT", "Reprints", "reprinted in 1996", "FACSIMILE", "1952 TOPPS REPRINT", "*REPRINT*"]) assert.equal(linesSayReprint([line]), true, line);
  for (const line of ["RP", "PRINT RUN", "REPRINTING", "PRINTED IN USA", "REP", "SP", ""]) assert.equal(linesSayReprint([line]), false, line);
});

test("a slab whose label says FACSIMILE AUTOGRAPH is a real card with a printed signature: unchanged", async () => {
  const { result } = await scan({ kind: "slab", lines: ["PSA", "2010 TOPPS", "DEREK JETER", "FACSIMILE AUTOGRAPH", "#2", "GEM MT 10", "12345678"] });
  const top = result.matches[0];
  assert.ok(top);
  assert.deepEqual([top.playerName, top.yearLabel, top.setBrand, top.cardNumber, top.grade?.number], ["Derek Jeter", "2010", "Topps", "2", "10"]);
  assert.deepEqual([top.sureness.player, top.sureness.year, top.sureness.set, top.sureness.number], ["sure", "sure", "sure", "sure"]);
  assert.equal(result.unpinned, undefined);
});

test("a raw back that says FACSIMILE AUTOGRAPH is a real card: unchanged", async () => {
  const { result, chips } = await scan({ kind: "card", lines: [], backLines: ["2010 TOPPS", "DEREK JETER", "No. 2", "FACSIMILE AUTOGRAPH"] });
  const top = result.matches[0];
  assert.ok(top);
  const plain = await scan({ kind: "card", lines: [], backLines: ["2010 TOPPS", "DEREK JETER", "No. 2"] });
  // The same card the back gives without the line.
  const base = plain.result.matches[0];
  assert.ok(base);
  assert.deepEqual([top.playerName, top.yearLabel, top.setBrand, top.cardNumber], [base.playerName, base.yearLabel, base.setBrand, base.cardNumber]);
  assert.deepEqual([top.sureness.player, top.sureness.year, top.sureness.set, top.sureness.number], [base.sureness.player, base.sureness.year, base.sureness.set, base.sureness.number]);
  assert.deepEqual([top.playerName, top.cardNumber], ["Derek Jeter", "2"]);
  assert.equal(result.unpinned, undefined);
  assert.equal(chips.number, "2");
});

test("FACSIMILE with a signature word after it is not a reprint, on the same line or the next", () => {
  for (const lines of [["FACSIMILE AUTOGRAPH"], ["Facsimile Signature"], ["FACSIMILE AUTO"], ["FACSIMILE", "SIGNATURE"], ["WITH FACSIMILE", "AUTOGRAPHS"]]) {
    assert.equal(linesSayReprint(lines), false, lines.join(" / "));
  }
});

test("a bare FACSIMILE stays a reprint, and REPRINT anywhere still wins", () => {
  for (const lines of [["FACSIMILE"], ["FACSIMILE", "311"], ["FACSIMILE EDITION"], ["AUTOGRAPH FACSIMILE"], ["FACSIMILE AUTOGRAPH", "FACSIMILE"], ["FACSIMILE AUTOGRAPH", "REPRINT"], ["REPRINT", "FACSIMILE SIGNATURE"], ["FACSIMILE AUTOMATIC"]]) {
    assert.equal(linesSayReprint(lines), true, lines.join(" / "));
  }
});

test("a reprint with a facsimile signature is still a reprint", async () => {
  const { result, searches } = await scan({ kind: "card", lines: ["TOPPS", "MICKEY MANTLE"], backLines: ["1952 TOPPS", "REPRINT", "FACSIMILE AUTOGRAPH", "311"] });
  assert.deepEqual(result.matches, []);
  assert.equal(result.unpinned, true);
  assert.equal(searches, 0);
});
