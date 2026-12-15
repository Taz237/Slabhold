import assert from "node:assert/strict";
import { test } from "node:test";

import { loadChecklistsFor } from "@/lib/cards/checklist-load";
import { loadProductData } from "@/lib/cards/product-data";
import { SCAN_DIRECTORY } from "@/lib/players/scan-directory";
import { settleCapture } from "./alternates";
import { lookupLiveSolds, type LiveSoldsDeps } from "./live-solds";
import { rankScanMatches, scanChecklistKey, type ScanMatch } from "./match";
import { scanReadFrom, type ScanCapture } from "./session";

/**
 * A basketball or hockey card that prints no season, only a © year: the season is the © year's or
 * the one before (© 2025 is 2024-25 or 2025-26). The checklists decide. One season fits: that one.
 * Both, neither, or no checklist: the year stays open. Typed lines, made-up certs.
 */

type Lines = { kind: "card" | "slab"; lines: string[]; backLines?: string[] | null };

/** The normal scan path: settled, read, matched with the real lists; then the same through the sold-price lookup. */
async function scan(over: Lines): Promise<{ top: ScanMatch; served: ScanMatch | undefined }> {
  const capture: ScanCapture = { backLines: null, image: null, ...over };
  const settled = settleCapture(capture, SCAN_DIRECTORY);
  const read = scanReadFrom(settled, SCAN_DIRECTORY);
  const key = scanChecklistKey(read, SCAN_DIRECTORY);
  const checklists = key ? await loadChecklistsFor(key) : [];
  const top = rankScanMatches(read, [], { directory: SCAN_DIRECTORY, products: await loadProductData(), soldTitles: [], checklists }).matches[0];
  assert.ok(top);
  const deps: LiveSoldsDeps = {
    directory: SCAN_DIRECTORY,
    products: loadProductData,
    checklists: (card) => loadChecklistsFor(card),
    cachedTitles: async () => [],
    quickCompCache: async () => null,
    liveSearch: async () => ({ ok: true, results: [], fetchedAt: "2026-11-16T12:00:00.000Z" }),
    storeQuickComp: async () => {},
  };
  const solds = await lookupLiveSolds({ capture: { lines: settled.lines, backLines: settled.backLines, kind: settled.kind }, rows: [] }, "fixture-user", deps);
  return { top, served: solds.matches[0] };
}

const raw = (backLines: string[], lines: string[] = []): Lines => ({ kind: "card", lines, backLines });
const CASTLE = ["234", "STEPHON CASTLE", "SAN ANTONIO SPURS", "PANINI - PRIZM BASKETBALL", "© 2025 Panini America, Inc. Printed in the USA."];

test("Castle Prizm #234, © 2025: 2024-25, the only season whose checklist has him there", async () => {
  const { top, served } = await scan(raw(CASTLE, ["PRIZM"]));
  assert.deepEqual([top.playerName, top.yearLabel, top.setBrand, top.cardNumber], ["Stephon Castle", "2024-25", "Panini Prizm", "234"]);
  assert.notEqual(top.sureness.year, "unsure");
  assert.equal(served?.yearLabel, "2024-25");
});

test("the same Castle back with a 23-24 stat line: 2024-25", async () => {
  const { top, served } = await scan(raw([...CASTLE.slice(0, 3), "23-24 SPURS 81 26.7 .428 4.1 14.7", ...CASTLE.slice(3)], ["PRIZM"]));
  assert.deepEqual([top.playerName, top.yearLabel, top.cardNumber], ["Stephon Castle", "2024-25", "234"]);
  assert.equal(served?.yearLabel, "2024-25");
});

test("Castle Prizm with no card # read, © 2025: 2024-25 or open, never 2025-26", async () => {
  const { top, served } = await scan(raw(CASTLE.slice(1, 4).concat("© 2025 Panini America, Inc.")));
  assert.equal(top.playerName, "Stephon Castle");
  assert.ok(top.yearLabel === "2024-25" || top.yearLabel === "", top.yearLabel);
  assert.ok(served?.yearLabel === "2024-25" || served?.yearLabel === "", served?.yearLabel);
});

test("Wembanyama Prizm #136, © 2024: 2023-24, where the checklist has him at #136", async () => {
  const { top, served } = await scan(raw(["136", "VICTOR WEMBANYAMA", "SAN ANTONIO SPURS", "PANINI - PRIZM BASKETBALL", "© 2024 Panini America, Inc."]));
  assert.deepEqual([top.playerName, top.yearLabel, top.setBrand, top.cardNumber], ["Victor Wembanyama", "2023-24", "Panini Prizm", "136"]);
  assert.equal(served?.yearLabel, "2023-24");
});

test("Castle Select #288, © 2025: neither season's checklist has him there, so the year stays open", async () => {
  const { top, served } = await scan(raw(["288", "STEPHON CASTLE", "SAN ANTONIO SPURS", "PANINI SELECT BASKETBALL", "© 2025 Panini America, Inc."]));
  assert.equal(top.playerName, "Stephon Castle");
  assert.equal(top.yearLabel, "");
  assert.equal(top.sureness.year, "unsure");
  assert.equal(served?.yearLabel ?? "", "");
});

test("a season is never one that starts after the © year", async () => {
  for (const lines of [raw(CASTLE), raw(["136", "VICTOR WEMBANYAMA", "PANINI - PRIZM BASKETBALL", "© 2024 Panini America, Inc."])]) {
    const { top } = await scan(lines);
    const copyright = Number(/© (\d{4})/.exec(lines.backLines!.join(" "))![1]);
    assert.ok(top.yearLabel === "" || Number(top.yearLabel.slice(0, 4)) <= copyright, top.yearLabel);
  }
});

test("unchanged: Doncic Prizm #280, © 2018 is 2018-19", async () => {
  const { top, served } = await scan(raw(["280", "LUKA DONCIC", "PANINI - PRIZM BASKETBALL", "© 2018 Panini America, Inc."]));
  assert.deepEqual([top.playerName, top.yearLabel, top.setBrand, top.cardNumber], ["Luka Doncic", "2018-19", "Panini Prizm", "280"]);
  assert.equal(top.sureness.year, "likely");
  assert.equal(served?.yearLabel, "2018-19");
});

test("hockey, Celebrini Upper Deck #201, © 2024 stays open: both seasons have a different player at #201", async () => {
  // 2023-24 Upper Deck #201 is Matthew Coronato. 2024-25 #201 is Zachary Bolduc.
  // Celebrini's Young Gun in that file is #451, so a © 2024 back with #201 names nobody's season.
  const { top } = await scan(raw(["#201", "MACKLIN CELEBRINI", "CENTER", "UPPER DECK SERIES 1 HOCKEY", "© 2024 The Upper Deck Company."]));
  assert.equal(top.playerName, "Macklin Celebrini");
  assert.equal(top.yearLabel, "");
  assert.equal(top.sureness.year, "unsure");
});

test("unchanged: WNBA, Caitlin Clark Prizm WNBA, © 2024 is 2024, not a two-year season", async () => {
  const { top } = await scan(raw(["CAITLIN CLARK", "INDIANA FEVER", "PANINI PRIZM WNBA", "© 2024"]));
  assert.equal(top.playerName, "Caitlin Clark");
  assert.equal(top.yearLabel, "2024");
});

test("unchanged: football with only a © year, Jaxson Dart Prizm, © 2025 is 2025", async () => {
  const { top } = await scan(raw(["JAXSON DART", "NEW YORK GIANTS", "PANINI - PRIZM FOOTBALL", "© 2025 Panini America, Inc."]));
  assert.equal(top.playerName, "Jaxson Dart");
  assert.equal(top.yearLabel, "2025");
  assert.equal(top.sureness.year, "likely");
});

test("unchanged: a card that prints its season keeps it, year sure", async () => {
  const { top } = await scan(raw([...CASTLE.slice(0, 3), "2024-25 PANINI - PRIZM BASKETBALL", CASTLE[4]], ["PRIZM"]));
  assert.deepEqual([top.yearLabel, top.sureness.year, top.cardNumber], ["2024-25", "sure", "234"]);
  // A printed season the © year's checklist would not pick: still the printed one.
  const later = await scan(raw(["234", "STEPHON CASTLE", "SAN ANTONIO SPURS", "2025-26 PANINI - PRIZM BASKETBALL", "© 2025 Panini America, Inc."]));
  assert.deepEqual([later.top.yearLabel, later.top.sureness.year], ["2025-26", "sure"]);
});

test("unchanged: slabs take the label's year", async () => {
  const { top } = await scan({ kind: "slab", lines: ["PSA", "2024 PANINI PRIZM", "STEPHON CASTLE", "#234", "GEM MT 10", "12345678"] });
  assert.deepEqual([top.playerName, top.yearLabel, top.cardNumber, top.sureness.year], ["Stephon Castle", "2024-25", "234", "sure"]);
  const luka = await scan({ kind: "slab", lines: ["PSA", "2018 PANINI PRIZM", "LUKA DONCIC", "#280", "GEM MT 10", "12345678"] });
  assert.deepEqual([luka.top.yearLabel, luka.top.sureness.year], ["2018-19", "sure"]);
});

test("hockey works the same way: Celebrini Upper Deck #451, © 2025 is 2024-25, where the checklist has him at #451", async () => {
  // 2025-26 Upper Deck lists him too, at #136: only 2024-25 has him at #451.
  const { top } = await scan(raw(["#451", "MACKLIN CELEBRINI", "CENTER", "UPPER DECK SERIES 2 HOCKEY", "© 2025 The Upper Deck Company."]));
  assert.equal(top.playerName, "Macklin Celebrini");
  assert.deepEqual([top.yearLabel, top.cardNumber, top.sureness.year], ["2024-25", "451", "likely"]);
});

test("stats that already cover the earlier season rule it out: the © year's season stays", async () => {
  // A 2024-25 stat line on a © 2025 back: the card is from the season after, never 2024-25.
  const { top } = await scan(raw(["234", "STEPHON CASTLE", "SAN ANTONIO SPURS", "2024-25 SPURS 81 26.7 .428 4.1 14.7", "PANINI - PRIZM BASKETBALL", "© 2025 Panini America, Inc."]));
  assert.notEqual(top.yearLabel, "2024-25");
});
