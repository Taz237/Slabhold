import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loadChecklistsFor } from "@/lib/cards/checklist-load";
import { loadProductData } from "@/lib/cards/product-data";
import { SCAN_DIRECTORY } from "@/lib/players/scan-directory";
import { rankScanMatches, type ScanMatch } from "./match";
import { scanReadFrom } from "./session";

/**
 * A print run alone names a version only on a card of the base set. Our lists are the base set's:
 * 2025 Absolute's one base /150 is Spectrum Orange, but a By Storm /150 is its Red.
 * Real product lists and checklists, made-up reads.
 */
type Card = { sport: string; year: string; set: string; maker: string; section?: string; number: string; player: string; run: number; back?: string[] };

async function scan({ sport, year, set, maker, section, number, player, run, back = [] }: Card): Promise<ScanMatch> {
  const front = [player.toUpperCase(), ...(section ? [section.toUpperCase()] : []), `07/${run}`];
  const lines = [/^\d+$/.test(number) ? `No. ${number}` : number, player.toUpperCase(), `${year} ${set.toUpperCase()}`, `© ${year.slice(0, 4)} ${maker}`, ...back];
  const read = scanReadFrom({ lines: front, backLines: lines, image: null, kind: "card" }, SCAN_DIRECTORY);
  const [products, checklists] = await Promise.all([loadProductData(), loadChecklistsFor({ years: [year], setBrand: set, sport })]);
  const top = rankScanMatches(read, [], { directory: SCAN_DIRECTORY, products, soldTitles: [], checklists }).matches[0];
  assert.ok(top, `${player} ${number}`);
  return top;
}

const ABSOLUTE = { sport: "Football", year: "2025", set: "Panini Absolute", maker: "PANINI" };
const CHROME_BK = { sport: "Basketball", year: "2024-25", set: "Topps Chrome", maker: "TOPPS" };
const CHROME_BB = { sport: "Baseball", year: "2026", set: "Topps Chrome", maker: "TOPPS" };
const PRIZM_BK = { sport: "Basketball", year: "2024-25", set: "Panini Prizm", maker: "PANINI" };

describe("a print run alone, on an insert or an autograph", () => {
  const OPEN: readonly Card[] = [
    // Panini's file: By Storm Spectrum Red is /150. The base set's /150 is Spectrum Orange.
    { ...ABSOLUTE, section: "By Storm", number: "1", player: "Ashton Jeanty", run: 150 },
    { ...ABSOLUTE, section: "By Storm", number: "1", player: "Ashton Jeanty", run: 50 },
    { ...CHROME_BK, section: "Chromographs", number: "C-AE", player: "Alex English", run: 150 },
    // Its number didn't read: the insert's name is on the card.
    { ...CHROME_BK, section: "451", number: "451-1", player: "Giannis Antetokounmpo", run: 150 },
    { ...CHROME_BB, section: "Ink Strokes", number: "IS-AB", player: "Alec Bohm", run: 250 },
    { ...PRIZM_BK, section: "Penmanship", number: "1", player: "Brandon Boston Jr.", run: 275 },
  ];
  for (const card of OPEN) {
    it(`${card.year} ${card.set} ${card.section} /${card.run}: asked, never named`, async () => {
      const top = await scan(card);
      assert.equal(top.playerName, card.player);
      assert.equal(top.parallel, "", `named ${top.parallel}`);
      assert.equal(top.sureness.parallel, "unsure");
      assert.equal(top.serialRun, card.run);
    });
  }
});

describe("a print run alone, on a base card", () => {
  const NAMED: readonly (Card & { parallel: string })[] = [
    { ...ABSOLUTE, number: "2", player: "", run: 190, parallel: "Purple Rain" },
    { ...CHROME_BK, number: "", player: "", run: 125, parallel: "Blue Sonar" },
    { ...CHROME_BK, number: "", player: "", run: 65, parallel: "Green Wave" },
    { ...CHROME_BB, number: "1", player: "", run: 30, parallel: "White Refractor" },
    { ...PRIZM_BK, number: "", player: "", run: 60, parallel: "Orange Wave" },
  ];
  for (const { parallel, ...wanted } of NAMED) {
    it(`${wanted.year} ${wanted.set} base /${wanted.run} is the ${parallel}`, async () => {
      const [file] = await loadChecklistsFor({ years: [wanted.year], setBrand: wanted.set, sport: wanted.sport });
      const base = file.sections.find((section) => section.name === "Base");
      assert.ok(base);
      const [number, player] = base.cards.find((card) => !wanted.number || card[0] === wanted.number) ?? base.cards[0];
      const top = await scan({ ...wanted, number, player });
      assert.equal(top.playerName, player);
      assert.equal(top.parallel, parallel);
      assert.equal(top.sureness.parallel, "likely");
    });
  }
});
