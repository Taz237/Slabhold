import assert from "node:assert/strict";
import { test } from "node:test";

import { checklistFilesFor, loadChecklistsFor } from "@/lib/cards/checklist-load";
import { loadProductData } from "@/lib/cards/product-data";
import { SCAN_DIRECTORY } from "@/lib/players/scan-directory";
import { settleCapture } from "./alternates";
import { rankScanMatches, scanChecklistKey, type ScanMatch } from "./match";
import { scanReadFrom, type ScanCapture } from "./session";

/**
 * A6: the set logo didn't read, but the back prints a BCP- prospect code and the player.
 * Bowman products print BCP- codes. The set is the one checklist with this player at that code.
 * A © year limits the search to that year and the one before. With no year, one set in one year
 * still names both. Two that fit, none, or a code that is someone else's: the set stays open.
 * Typed lines, real checklist files.
 */

type Lines = { kind?: "card" | "slab"; lines: string[]; backLines?: string[] | null };

async function scan(over: Lines): Promise<ScanMatch | undefined> {
  const capture: ScanCapture = { backLines: null, image: null, kind: "card", ...over };
  const read = scanReadFrom(settleCapture(capture, SCAN_DIRECTORY), SCAN_DIRECTORY);
  const key = scanChecklistKey(read, SCAN_DIRECTORY);
  const checklists = key ? await loadChecklistsFor(key) : [];
  return rankScanMatches(read, [], { directory: SCAN_DIRECTORY, products: await loadProductData(), soldTitles: [], checklists }).matches[0];
}

const card = (match: ScanMatch | undefined) => [match?.playerName, match?.yearLabel, match?.setBrand, match?.cardNumber];
const topps = (year: string) => `© ${year} THE TOPPS COMPANY, INC. ALL RIGHTS RESERVED.`;
const anthony = (code: string, front: string[] = ["ROMAN ANTHONY", "BOSTON RED SOX", "OF"], year = "2023"): Lines => ({
  lines: front,
  backLines: [code, "ROMAN ANTHONY", "OUTFIELD", topps(year)],
});

test("no logo read, BCP-220 and © 2023: only 2023 Bowman Chrome has Roman Anthony there, so the set is Bowman Chrome", async () => {
  const top = await scan(anthony("BCP-220"));
  assert.deepEqual(card(top), ["Roman Anthony", "2023", "Bowman Chrome", "BCP-220"]);
  assert.deepEqual(top?.sureness, { player: "sure", year: "likely", set: "likely", number: "sure", parallel: "unsure" });
});

test("no logo read, BCP-71 and © 2023: Bowman and Bowman Sapphire both list him, so the set stays open", async () => {
  const top = await scan(anthony("BCP-71"));
  assert.deepEqual(card(top), ["Roman Anthony", "2023", "", "BCP-71"]);
  assert.equal(top?.sureness.set, "unsure");
});

test("glare on the logo (1ST B0WMAN) with his real code: the set is Bowman Chrome", async () => {
  const top = await scan(anthony("BCP-220", ["1ST B0WMAN", "R0MAN ANTH0NY", "B0ST0N RED S0X", "OF"]));
  assert.deepEqual(card(top), ["Roman Anthony", "2023", "Bowman Chrome", "BCP-220"]);
});

test("a Sapphire Edition shares the code: still Bowman Chrome, as when the logo reads", async () => {
  const top = await scan({ lines: ["JJ WETHERHOLT", "ST. LOUIS CARDINALS"], backLines: ["BCP-241", "JJ WETHERHOLT", "INF-3B", topps("2025")] });
  assert.deepEqual(card(top), ["JJ Wetherholt", "2025", "Bowman Chrome", "BCP-241"]);
});

// --- stays open ---

test("the bake-off's glare case (BCP-142, a code no checklist has him at): the set stays open", async () => {
  const top = await scan(anthony("BCP-142", ["1ST B0WMAN", "R0MAN ANTH0NY", "B0ST0N RED S0X", "OF"]));
  assert.deepEqual(card(top), ["Roman Anthony", "2023", "", "BCP-142"]);
  assert.equal(top?.sureness.set, "unsure");
});

test("a code that is another player's (BCP-221): the set stays open", async () => {
  const top = await scan(anthony("BCP-221"));
  assert.deepEqual(card(top), ["Roman Anthony", "2023", "", "BCP-221"]);
});

test("his code, but only in the year before the ©: the set stays open", async () => {
  const top = await scan(anthony("BCP-220", undefined, "2024"));
  assert.equal(top?.playerName, "Roman Anthony");
  assert.equal(top?.setBrand, "");
});

test("no year anywhere, and the code is his in one set and one year: Bowman Chrome, 2023", async () => {
  const top = await scan({ lines: ["ROMAN ANTHONY", "BOSTON RED SOX", "OF"], backLines: ["BCP-220", "ROMAN ANTHONY", "OUTFIELD"] });
  assert.deepEqual(card(top), ["Roman Anthony", "2023", "Bowman Chrome", "BCP-220"]);
});

test("another kind of letter code with no set read (CAE-6): unchanged, the set stays open", async () => {
  const top = await scan({ lines: ["AARON JUDGE", "NEW YORK YANKEES"], backLines: ["CAE-6", "AARON JUDGE", "OUTFIELD", topps("2024")] });
  assert.deepEqual(card(top), ["Aaron Judge", "2024", "", "CAE-6"]);
});

// --- unchanged ---

test("the logo read as Bowman Chrome: unchanged", async () => {
  const top = await scan(anthony("BCP-220", ["BOWMAN CHROME", "ROMAN ANTHONY", "BOSTON RED SOX", "OF"]));
  assert.deepEqual(card(top), ["Roman Anthony", "2023", "Bowman Chrome", "BCP-220"]);
  assert.equal(top?.insertName, "Chrome Prospects");
});

test("the logo read as Bowman with a code that is not his there: the set stays Bowman, and the number stays open", async () => {
  const top = await scan(anthony("BCP-220", ["BOWMAN", "ROMAN ANTHONY", "BOSTON RED SOX", "OF"]));
  assert.deepEqual(card(top), ["Roman Anthony", "2023", "Bowman", ""]);
  assert.notEqual(top?.sureness.number, "sure");
});

test("a paper prospect code with no logo (BP-71): unchanged, Bowman", async () => {
  const top = await scan(anthony("BP-71"));
  assert.deepEqual(card(top), ["Roman Anthony", "2023", "Bowman", "BP-71"]);
});

test("a slab is never given its set this way", async () => {
  const top = await scan({ kind: "slab", lines: ["PSA", "ROMAN ANTHONY", "#BCP-220", "GEM MT 10", "12345678"] });
  assert.equal(top?.setBrand ?? "", "");
});

test("the Bowman family load: every Bowman product for the years, in the card's sport, never another maker's", () => {
  const files = checklistFilesFor({ years: ["2023", "2022"], setBrand: "Bowman", sport: "Baseball", family: "bowman" });
  assert.deepEqual([...files].sort(), [
    "2022-baseball-bowman",
    "2022-baseball-bowman-chrome",
    "2022-baseball-bowman-chrome-sapphire",
    "2022-baseball-bowman-draft",
    "2022-baseball-bowman-draft-sapphire",
    "2022-baseball-bowman-s-best",
    "2022-baseball-bowman-sapphire",
    "2022-baseball-bowman-sterling",
    "2023-baseball-bowman",
    "2023-baseball-bowman-chrome",
    "2023-baseball-bowman-chrome-sapphire",
    "2023-baseball-bowman-draft",
    "2023-baseball-bowman-s-best",
    "2023-baseball-bowman-sapphire",
    "2023-baseball-bowman-sterling",
  ]);
  assert.deepEqual(checklistFilesFor({ years: [], setBrand: "Bowman", sport: "Baseball", family: "bowman" }), []);
});
