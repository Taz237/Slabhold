import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loadChecklistsFor } from "@/lib/cards/checklist-load";
import { loadProductData } from "@/lib/cards/product-data";
import { SCAN_DIRECTORY } from "@/lib/players/scan-directory";
import { rankScanMatches, withoutSetName, type ScanMatch } from "./match";
import { scanReadFrom } from "./session";

/**
 * Mosaic scans against the real lists and checklists. Made-up reads. A plain card's version goes by
 * what its sales call it: Panini's "Mosaic Red Seismic" is Red Seismic.
 */
async function scan(sport: string, year: string, player: string, number: string, printed: string, run: number): Promise<ScanMatch> {
  const [products, checklists] = await Promise.all([loadProductData(), loadChecklistsFor({ years: [year], setBrand: "Panini Mosaic", sport })]);
  const front = [player.toUpperCase(), "MOSAIC", ...(printed ? [printed] : []), `07/${run}`];
  const back = [...(number ? [`No. ${number}`] : []), player.toUpperCase(), `${year} PANINI - MOSAIC ${sport.toUpperCase()}`, `© ${year.slice(0, 4)} PANINI AMERICA`];
  const [top] = rankScanMatches(scanReadFrom({ lines: front, backLines: back, image: null, kind: "card" }, SCAN_DIRECTORY), [], { directory: SCAN_DIRECTORY, products, soldTitles: [], checklists }).matches;
  assert.ok(top);
  assert.equal(top.playerName, player);
  return top;
}

const NAMED: readonly [string, string, string, string, string, string, number, string][] = [
  ["a plain card", "Basketball", "2024-25", "Paolo Banchero", "1", "", 299, "Red Seismic"],
  ["a rookie card", "Basketball", "2024-25", "Reed Sheppard", "249", "", 299, "Red Seismic"],
  ["his NBA Debut, by its number", "Basketball", "2024-25", "Reed Sheppard", "252", "NBA DEBUT", 299, "NBA Debut Mosaic Red Seismic"],
  ["his NBA Debut, the words not read", "Basketball", "2024-25", "Reed Sheppard", "252", "", 299, "NBA Debut Mosaic Red Seismic"],
  ["his City Edition", "Basketball", "2024-25", "Reed Sheppard", "276", "CITY EDITION", 299, "City Edition Mosaic Red Seismic"],
  ["a rookie's own run", "Football", "2025", "Travis Hunter", "301", "", 29, "Red Wave"],
  ["a 2023 NFL Debut that says so", "Football", "2023", "Hendon Hooker", "1", "NFL DEBUT", 199, "NFL Debut Mosaic Orange"],
];

const OPEN: readonly [string, string, string, string, string, string, number][] = [
  // MOSAIC on the front is the set, not a clue: Green Sparkle and Mosaic Choice Black Gold are both /8.
  ["two versions at the run", "Football", "2024", "Kyler Murray", "1", "", 8],
  ["two versions at the run, Lucky Envelopes", "Basketball", "2023-24", "Matisse Thybulle", "1", "", 8],
  ["a 2023 number NFL Debut shares, the words not read", "Football", "2023", "Hendon Hooker", "1", "", 199],
  // He has a Rookies, an NBA Debut and a City Edition card. Nothing read says which.
  ["no card number and three cards of his", "Basketball", "2024-25", "Reed Sheppard", "", "", 299],
];

describe("Mosaic: the card number says which section's versions", () => {
  for (const [name, sport, year, player, number, printed, run, parallel] of NAMED) {
    it(`${name}: ${year} #${number} /${run} is the ${parallel}`, async () => {
      assert.equal((await scan(sport, year, player, number, printed, run)).parallel, parallel);
    });
  }
  it("only the set's own name comes off, and never when that makes it another version", () => {
    const named = (parallel: string, setBrand: string, others: string[]) =>
      withoutSetName({ parallel, sureness: "likely", serialRun: 99, options: [{ name: parallel, serialRun: 99 }], source: "run" }, others.map((name) => ({ name, serialRun: null })), setBrand).parallel;
    assert.equal(named("Mosaic Orange", "Panini Mosaic", ["Base", "Mosaic Orange", "Mosaic Red", "Mosaic Blue", "Blue Sparkle"]), "Orange");
    assert.equal(named("Bowman Logofractor", "Bowman", ["Base", "Bowman Logofractor", "League Logofractor"]), "Bowman Logofractor");
    assert.equal(named("Mosaic", "Panini Mosaic", ["Base"]), "Mosaic");
    assert.equal(named("NBA Debut Mosaic Blue", "Panini Mosaic", ["Base"]), "NBA Debut Mosaic Blue");
    assert.equal(named("Topps Refractor", "Topps Chrome", ["Base", "Refractor", "Topps Refractor", "Topps Green", "Topps Blue"]), "Topps Refractor");
    assert.equal(named("Green Hoops", "Hoops", ["Base"]), "Green Hoops");
  });
  for (const [name, sport, year, player, number, printed, run] of OPEN) {
    it(`${name}: asked, never named`, async () => {
      const top = await scan(sport, year, player, number, printed, run);
      assert.equal(top.parallel, "", `named ${top.parallel}`);
      assert.equal(top.sureness.parallel, "unsure");
    });
  }
});
