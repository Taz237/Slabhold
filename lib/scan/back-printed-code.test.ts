import assert from "node:assert/strict";
import { test } from "node:test";

import { loadChecklistsFor } from "@/lib/cards/checklist-load";
import { loadProductData } from "@/lib/cards/product-data";
import { SCAN_DIRECTORY } from "@/lib/players/scan-directory";
import { settleCapture } from "./alternates";
import { WIDE_BAKEOFF_CASES } from "./bakeoff-fixtures-wide";
import { PLAYER_LIST_BAKEOFF_CASES } from "./bakeoff-fixtures-players";
import { rankScanMatches, scanChecklistKey, type ScanMatch } from "./match";
import { scanReadFrom, type ScanCapture } from "./session";

/**
 * Missed scans whose backs already print the set and the card code.
 * Typed lines from those reads. Real checklist files. Nothing here is a network call.
 * A code the checklist gives to someone else stays open, and a stat line is never the player.
 */

const products = loadProductData();

async function scan(lines: string[], backLines: string[]): Promise<ScanMatch | undefined> {
  const capture: ScanCapture = { lines, backLines, image: null, kind: "card" };
  const read = scanReadFrom(settleCapture(capture, SCAN_DIRECTORY), SCAN_DIRECTORY);
  const key = scanChecklistKey(read, SCAN_DIRECTORY);
  const checklists = key ? await loadChecklistsFor(key) : [];
  return rankScanMatches(read, [], { directory: SCAN_DIRECTORY, products: await products, soldTitles: [], checklists }).matches[0];
}

const shown = (match: ScanMatch | undefined) => ({
  player: match?.playerName ?? "",
  year: match?.yearLabel ?? "",
  set: match?.setBrand ?? "",
  number: match?.cardNumber ?? "",
  parallel: match?.parallel ?? "",
  run: match?.serialRun ?? null,
});

const PHILON_FRONT = ["PHILA", "TOPPS CERTIFIED AUTO", "LABARON", "PHILON JR.", "76ers", "76ers"];
const PHILON_BACK = [
  "Lopps",
  "81CRA-LP",
  "81CRA-LP",
  "Career...",
  "25-26 ALABAMA",
  "YEAR School",
  "APPEARING ON THIS CARD.",
  "COLLEGE RECORD",
  "TOPPS GUARANTEES THE AUTHENTICITY OF THE AUTOGRAPH(S)",
  "HT: 6'4i WT: 177 DRAFT: 76ERS #1, 2026",
  "LABARON PHILON JR.",
  "ACQ: VIA DRAFT BORN: 11-24-05, MOBILE, AL",
  "® & © 2026 THE TOPPS COMPANY, INC. ALL RIGHTS RESERVED.",
];

test("Labaron Philon Jr.: the back prints 81CRA-LP, and that is his 2026-27 Topps code", async () => {
  const match = await scan(PHILON_FRONT, PHILON_BACK);
  assert.deepEqual(shown(match), {
    player: "Labaron Philon Jr.",
    year: "2026-27",
    set: "Topps",
    number: "81CRA-LP",
    parallel: "",
    run: null,
  });
});

test("the same back read once, and a front that saved the wrong code: still 81CRA-LP, never 81BR-19, WR-LP or LU", async () => {
  const once = PHILON_BACK.filter((line, index) => line !== "81CRA-LP" || index === PHILON_BACK.indexOf("81CRA-LP"));
  const wrFront = ["PHILA", "PHILA", "TOPPS CERTIFIED AUTOO", "LABARON", "PHILON JR", "76ers", "LABARON", "PHILON JR."];
  const luFront = ["PHILA", "TOPPS CERTIFIED AUTOGRAPH /SSU", "LABARON", "PHILON JR.", "PHILON JR.", "76ers"];
  for (const [lines, back] of [
    [PHILON_FRONT, once],
    [wrFront, once],
    [luFront, once],
  ] as const) {
    const card = shown(await scan([...lines], [...back]));
    assert.equal(card.player, "Labaron Philon Jr.");
    assert.equal(card.year, "2026-27");
    assert.equal(card.set, "Topps");
    assert.equal(card.number, "81CRA-LP");
  }
});

test("a code the checklist gives to someone else stays open, and is not replaced with one of his", async () => {
  const back = PHILON_BACK.map((line) => (line === "81CRA-LP" ? "81CRA-DP" : line));
  const match = await scan(PHILON_FRONT, back);
  const card = shown(match);
  assert.equal(card.player, "Labaron Philon Jr.");
  assert.equal(card.year, "2026-27");
  assert.equal(card.number, "");
  assert.notEqual(match?.sureness.number, "sure");
});

test("a made-up code on Philon's back stays open, and the 2026-27 year stays", async () => {
  const back = PHILON_BACK.map((line) => (line === "81CRA-LP" ? "23CRA-XX" : line));
  const match = await scan(PHILON_FRONT, back);
  const card = shown(match);
  assert.equal(card.player, "Labaron Philon Jr.");
  assert.equal(card.year, "2026-27");
  assert.equal(card.set, "Topps");
  assert.equal(card.number, "");
  assert.notEqual(match?.sureness.number, "sure");
});

test("a made-up code on a Wembanyama back stays open", async () => {
  const match = await scan(
    ["VICTOR WEMBANYAMA", "SPURS", "PRIZM"],
    ["22XYZ-VW", "2023-24 PANINI - PRIZM BASKETBALL", "© 2024 Panini America, Inc."],
  );
  const card = shown(match);
  assert.equal(card.player, "Victor Wembanyama");
  assert.equal(card.number, "");
  assert.notEqual(match?.sureness.number, "sure");
});

test("a bare H12 on a Topps back that is not Holiday stays open", async () => {
  const match = await scan(
    ["MIKE TROUT", "ANGELS", "TOPPS"],
    ["H12", "MIKE TROUT", "© 2012 THE TOPPS COMPANY, INC."],
  );
  const card = shown(match);
  assert.equal(card.player, "Mike Trout");
  assert.equal(card.set, "Topps");
  assert.equal(card.number, "");
  assert.notEqual(match?.sureness.number, "sure");
});

const ANTHONY_FRONT = ["38", "RC", "ANOHLNK"];
const ANTHONY_BACK = [
  "DCO-16",
  "ANTHONY",
  "ROMAN",
  "Boston Red Sox®",
  "outfielder",
  "Die-Cut Ornament Card",
  "from 2026 Topps Holiday",
  "Mega Baseball!",
  "® & © 2026 THE TOPPS COMPANY, INC. ALL RIGHTS RESERVED. TOPPS IS A REGISTERED TRADEMARK",
];

test("DCO-99 is not on the 2026 Holiday list: the number stays open and 2026 Topps Holiday stays", async () => {
  const back = ANTHONY_BACK.map((line) => (line === "DCO-16" ? "DCO-99" : line));
  const match = await scan(ANTHONY_FRONT, back);
  const card = shown(match);
  assert.equal(card.player, "Roman Anthony");
  assert.equal(card.year, "2026");
  assert.equal(card.set, "Topps Holiday");
  assert.equal(card.number, "");
  assert.notEqual(match?.sureness.number, "sure");
});

test("DCO-8 is Aaron Judge's code: on Anthony's back the number stays open and the year stays", async () => {
  const back = ANTHONY_BACK.map((line) => (line === "DCO-16" ? "DCO-8" : line));
  const match = await scan(ANTHONY_FRONT, back);
  const card = shown(match);
  assert.equal(card.player, "Roman Anthony");
  assert.equal(card.year, "2026");
  assert.equal(card.set, "Topps Holiday");
  assert.equal(card.number, "");
  assert.notEqual(match?.sureness.number, "sure");
});

const bakeoff = (name: string) => {
  const scanCase = [...WIDE_BAKEOFF_CASES, ...PLAYER_LIST_BAKEOFF_CASES].find((item) => item.name === name);
  if (!scanCase) throw new Error(name);
  return scan(scanCase.front, scanCase.back ?? []);
};

test("2026 Bowman U Chrome Wayne Knight keeps BCP-68 when only the 2025 list is loaded", async () => {
  for (const name of [
    "New product: Knight, 2026 Bowman U Chrome 1st Bowman /10, not in our list, SKU on the back",
    "New product: Knight, the front name unread, the position line above the name on the back",
  ]) {
    const card = shown(await bakeoff(name));
    assert.equal(card.player, "Wayne Knight", name);
    assert.equal(card.year, "2026", name);
    assert.equal(card.set, "Bowman U Chrome", name);
    assert.equal(card.number, "BCP-68", name);
  }
});

test("2026 Bowman U Chrome Arch Manning keeps BCP-16 when only the 2025 list is loaded", async () => {
  const card = shown(await bakeoff("College: Manning, Bowman U Chrome, school under the name"));
  assert.equal(card.player, "Arch Manning");
  assert.equal(card.year, "2026");
  assert.equal(card.set, "Bowman U Chrome");
  assert.equal(card.number, "BCP-16");
});

test("HC48 on a player who is not Kyle Schwarber stays open", async () => {
  const back = ANTHONY_BACK.map((line) => (line === "DCO-16" ? "HC48" : line));
  const match = await scan(ANTHONY_FRONT, back);
  const card = shown(match);
  assert.equal(card.player, "Roman Anthony");
  assert.equal(card.year, "2026");
  assert.equal(card.set, "Topps Holiday");
  assert.equal(card.number, "");
  assert.notEqual(match?.sureness.number, "sure");
});

test("DCO-8 stays Aaron Judge's number, and HC99 stays Xavier Edwards's", async () => {
  const judge = shown(
    await scan(
      ["AARON JUDGE", "YANKEES"],
      ["DCO-8", "AARON JUDGE", "OUTFIELD", "from 2026 Topps Holiday", "© 2026 THE TOPPS COMPANY, INC."],
    ),
  );
  assert.equal(judge.player, "Aaron Judge");
  assert.equal(judge.year, "2026");
  assert.equal(judge.set, "Topps Holiday");
  assert.equal(judge.number, "DCO-8");
  const edwards = shown(
    await scan(
      ["XAVIER EDWARDS", "MARLINS"],
      ["HC99", "XAVIER EDWARDS", "INFIELD", "HOLIDAY", "X@TOPPS", "© 2026 THE TOPPS COMPANY, INC."],
    ),
  );
  assert.equal(edwards.player, "Xavier Edwards");
  assert.equal(edwards.year, "2026");
  assert.equal(edwards.set, "Topps Holiday");
  assert.equal(edwards.number, "HC99");
});

test("HC99 with no copyright on Schwarber's Holiday back stays open", async () => {
  const match = await scan(
    ["KPHIS", "chrame", "ERPS", "Phillies", "KYLE SCHWARBER"],
    ["HOLIDAY", "HC99", "MAJOR LEAGUE BATTING RECORD", "PHILADELPHIA PHILLIES® • OF", "X@TOPPS"],
  );
  const card = shown(match);
  assert.equal(card.player, "Kyle Schwarber");
  assert.equal(card.set, "Topps Holiday");
  assert.equal(card.number, "");
  assert.notEqual(match?.sureness.number, "sure");
});

test("H12 with no copyright on Schwarber's Holiday back stays open", async () => {
  const match = await scan(
    ["KPHIS", "chrame", "ERPS", "Phillies", "KYLE SCHWARBER"],
    ["HOLIDAY", "H12", "MAJOR LEAGUE BATTING RECORD", "PHILADELPHIA PHILLIES® • OF", "X@TOPPS"],
  );
  const card = shown(match);
  assert.equal(card.player, "Kyle Schwarber");
  assert.equal(card.set, "Topps Holiday");
  assert.equal(card.number, "");
  assert.notEqual(match?.sureness.number, "sure");
});

test("BCP-91 with no year on Jenkins's Bowman Chrome back stays open", async () => {
  const match = await scan(
    ["BOWMAN CHROME", "1ST BOWMAN", "WALKER JENKINS", "MINNESOTA TWINS", "OF"],
    ["BCP-91", "WALKER JENKINS", "OUTFIELD"],
  );
  const card = shown(match);
  assert.equal(card.player, "Walker Jenkins");
  assert.equal(card.set, "Bowman Chrome");
  assert.equal(card.number, "");
  assert.notEqual(match?.sureness.number, "sure");
});

test("HC99 is Xavier Edwards's code: on Schwarber's Holiday back the number stays open and 2026 stays", async () => {
  const match = await scan(
    ["KPHIS", "chrame", "ERPS", "Phillies", "30/50", "KYLE SCHWARBER"],
    ["25 PHILLES", "24 PHILLIES", "HOLIDAY", "HC99", "MAJOR LEAGUE BATTING RECORD", "X@TOPPS", "© 2026 THE TOPPS COMPANY, INC."],
  );
  const card = shown(match);
  assert.equal(card.player, "Kyle Schwarber");
  assert.equal(card.year, "2026");
  assert.equal(card.set, "Topps Holiday");
  assert.equal(card.number, "");
  assert.equal(card.run, 50);
  assert.notEqual(match?.sureness.number, "sure");
});

test("Roman Anthony: the back names him, the set and DCO-16, which 2026 Topps Holiday lists", async () => {
  const card = shown(await scan(ANTHONY_FRONT, ANTHONY_BACK));
  assert.equal(card.player, "Roman Anthony");
  assert.equal(card.year, "2026");
  assert.equal(card.set, "Topps Holiday");
  assert.equal(card.number, "DCO-16");
  assert.equal(card.parallel, "");
});

test("the same Holiday back with no code read: the set is named, and the number stays open", async () => {
  const back = ANTHONY_BACK.filter((line) => line !== "DCO-16");
  const card = shown(await scan(["38", "RC", "REDS", "ANTHONY"], back));
  assert.equal(card.player, "Roman Anthony");
  assert.equal(card.year, "2026");
  assert.equal(card.set, "Topps Holiday");
  assert.equal(card.number, "");
});

test("Kyle Schwarber: HOLIDAY, HC48, chrome and /50 is 2026 Topps Holiday HC48, parallel open", async () => {
  const card = shown(
    await scan(
      ["KPHIS", "chrame", "ERPS", "Phillies", "30/50", "KYLE SCHWARBER"],
      [
        "25 PHILLES",
        "24 PHILLIES",
        "HOLIDAY",
        "HC48",
        "MAJOR LEAGUE BATTING RECORD",
        "PHILADELPHIA PHILLIES® • OF",
        "X@TOPPS",
      ],
    ),
  );
  assert.deepEqual(card, {
    player: "Kyle Schwarber",
    year: "2026",
    set: "Topps Holiday",
    number: "HC48",
    parallel: "",
    run: 50,
  });
});

test("MAJ. LEA. TOTALS is a stat line, never the player, and YR CLUB is not a set", async () => {
  const card = shown(
    await scan(
      ["Phillies", "KYLE", "SCHWARBER"],
      [
        "24_ PHILLIES",
        "MAJ. LEA. TOTALS",
        "23 PHILLIES",
        "22 PHILLIES",
        "YR CLUB",
        "MAJOR LEAGUE BATTING RECORD",
        "AB",
      ],
    ),
  );
  assert.equal(card.player, "Kyle Schwarber");
  assert.notEqual(card.player, "Maj. Lea. Totals");
  assert.equal(card.set, "");
  assert.notEqual(card.set, "Topps Stadium Club");
});

test("Aaron Jones: the name is printed, and 2017 Leaf is not loaded so the set and the code stay open", async () => {
  const card = shown(
    await scan(
      ["Keaf", "Ar. l.д", "DRAFT", "AARON JONES", "RUNNING BACK"],
      [
        "A-AJ1",
        "DRAFT",
        "The autograph on the front of this card is",
        "guaranteed authentic by Leaf Trading Cards.",
        "AARON JONES",
        "Jones, a 5'10\" and 215-pound running back for",
        "the UTEP Miners, is a native of El Paso, Texas,",
        "©2017 Leaf Trading Cards. Printed in the USA. This card is solely",
      ],
    ),
  );
  assert.equal(card.player, "Aaron Jones Sr.");
  assert.equal(card.set, "");
  assert.equal(card.number, "");
  assert.equal(card.year, "2017");
});
