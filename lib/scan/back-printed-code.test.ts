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

async function scan(lines: string[], backLines: string[], backAlternates: string[][] | null = null): Promise<ScanMatch | undefined> {
  const capture: ScanCapture = { lines, backLines, image: null, kind: "card", backAlternates };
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

/**
 * The 11 bake-off scans as they were first written, with made-up codes. No checklist gives the code
 * to that player for that year and set: it is another player's, or nobody's (2025 Bowman Chrome
 * starts at BCP-153). `holder` is who the set's own checklist has at the code, "" for nobody.
 */
const TOPPS_2024 = "© 2024 THE TOPPS COMPANY, INC. ALL RIGHTS RESERVED.";
const TOPPS_2025 = "© 2025 THE TOPPS COMPANY, INC. ALL RIGHTS RESERVED.";
const BOWMAN_CHROME_TM = "TOPPS AND BOWMAN CHROME ARE REGISTERED TRADEMARKS OF THE TOPPS COMPANY, INC.";
const MADE_UP_CODES: { player: string; year: string; set: string; code: string; holder: string; front: string[]; back: string[]; backAlternates?: string[][] }[] = [
  {
    player: "Walker Jenkins", year: "2024", set: "Bowman Chrome", code: "BCP-91", holder: "",
    front: ["BOWMAN CHROME", "1ST BOWMAN", "WALKER JENKINS", "MINNESOTA TWINS", "OF"],
    back: ["BCP-91", "WALKER JENKINS", "OUTFIELD", "HT: 6'3\" WT: 210", "BATS: LEFT THROWS: RIGHT", TOPPS_2024],
  },
  {
    player: "Walker Jenkins", year: "2024", set: "Bowman", code: "BCP-91", holder: "James Wood",
    front: ["1ST BOWMAN", "WALKER JENKINS", "MINNESOTA TWINS", "OF"],
    back: ["BCP-91", "WALKER JENKINS", "OUTFIELD", TOPPS_2024],
  },
  {
    player: "Max Clark", year: "2024", set: "Bowman Chrome", code: "BCP-88", holder: "",
    front: ["BOWMAN CHROME", "1ST BOWMAN", "MAX CLARK", "DETROIT TIGERS", "OF", "122/499"],
    back: ["BCP-88 REFRACTOR", "MAX CLARK", "OUTFIELD", TOPPS_2024],
  },
  {
    player: "Ethan Salas", year: "2024", set: "Bowman", code: "BP-103", holder: "Enmanuel Tejeda",
    front: ["BOWMAN", "1ST BOWMAN", "ETHAN SALAS", "SAN DIEGO PADRES", "C"],
    back: ["ETHAN SALAS", "C-1B", "BP-103", "SAN DIEGO PADRES", "HT: 6-2 WT: 185", TOPPS_2024],
  },
  {
    player: "Ethan Salas", year: "2024", set: "Bowman", code: "BP-103", holder: "Enmanuel Tejeda",
    front: ["BOWMAN", "1ST BOWMAN", "ETHAN SALAS", "SAN DIEGO PADRES", "C"],
    back: ["ETHAN SALAS", "8P-1O3", "SAN DIEGO PADRES", TOPPS_2024],
    backAlternates: [[], ["BP-103", "BP-1O3"], [], []],
  },
  {
    player: "Jac Caglianone", year: "2025", set: "Bowman", code: "BP-41", holder: "Mitch Jebb",
    front: ["BOWMAN", "1ST BOWMAN", "JAC CAGLIANONE", "KANSAS CITY ROYALS"],
    back: ["JAC CAGLIANONE", "SS-38", "BP-41", "KANSAS CITY ROYALS", TOPPS_2025],
  },
  {
    player: "Charlie Condon", year: "2025", set: "Bowman", code: "BP-5", holder: "Franyerber Montilla",
    front: ["BOWMAN", "1ST BOWMAN", "CHARLIE CONDON", "COLORADO ROCKIES", "3B/OF"],
    back: ["BP-5", "CHARLIE CONDON", "THIRD BASE", TOPPS_2025],
  },
  {
    player: "Charlie Condon", year: "2025", set: "Bowman Chrome", code: "BCP-12", holder: "",
    front: ["BOWMAN CHROME", "1ST", "CHARLIE CONDON"],
    back: ["BCP-12", "CHARLIE CONDON", "OUTFIELD", "HT: 6-6 WT: 216 BATS: RIGHT THROWS: RIGHT", "YR CLUB G AB R H HR RBI AVG", "GEORGIA", "24 60 229 84 99 37 78 .433", TOPPS_2025, BOWMAN_CHROME_TM],
  },
  {
    player: "James Wood", year: "2024", set: "Topps Update", code: "US1", holder: "Juan Soto",
    front: ["TOPPS", "JAMES WOOD", "WASHINGTON NATIONALS", "OF", "RC"],
    back: ["US1", "JAMES WOOD", "OUTFIELD", "2024 TOPPS UPDATE SERIES", TOPPS_2024],
  },
  {
    player: "Sebastian Walcott", year: "2025", set: "Bowman Chrome", code: "BCP-41", holder: "",
    front: ["BOWMAN CHROME", "1ST", "SEBASTIAN WALCOTT", "TEXAS", "RANGERS"],
    back: ["BCP-41", "SEBASTIAN WALCOTT", "TEXAS", "RANGERS", TOPPS_2025, BOWMAN_CHROME_TM],
  },
  {
    player: "Bryce Rainer", year: "2025", set: "Bowman Chrome", code: "BCP-41", holder: "",
    front: ["BOWMAN CHROME", "1ST", "BRYCE RAINER"],
    back: ["BCP-41", "BRYCE RAINER", "SHORTSTOP", TOPPS_2025, BOWMAN_CHROME_TM],
  },
];

MADE_UP_CODES.forEach((item) => {
  const owner = item.holder ? `${item.holder}'s` : "nobody's";
  test(`${item.player}, ${item.year} ${item.set} ${item.code}${item.backAlternates ? " (from the next readings)" : ""}: the code is ${owner}, so the number stays open and the player stays`, async () => {
    const files = await loadChecklistsFor({ years: [item.year], setBrand: item.set, sport: "Baseball" });
    assert.ok(files.length > 0);
    const holders = files.flatMap((file) => file.sections.flatMap((section) => section.cards.filter(([number]) => number === item.code).map(([, player]) => player)));
    if (item.holder) assert.ok(holders.includes(item.holder), holders.join(", "));
    else assert.deepEqual(holders, []);
    assert.ok(!holders.includes(item.player));

    const match = await scan(item.front, item.back, item.backAlternates);
    const card = shown(match);
    assert.equal(card.player, item.player);
    assert.equal(card.year, item.year);
    assert.equal(card.set, item.set);
    assert.equal(card.number, "");
    assert.notEqual(match?.sureness.number, "sure");
  });
});

/** Joel Embiid, 2021-22 Prizm Draft Picks. The bio names Hakeem Olajuwon, sometimes on a line of its own. */
const EMBIID_BIOS = [
  ["Before college he studied tape of Hakeem Olajuwon", "and borrowed the footwork."],
  ["Before college he studied tape of", "Hakeem Olajuwon", "and borrowed the footwork."],
  ["LIKE HAKEEM OLAJUWON"],
];
const EMBIID_NAMES = [["EMBIID", "JOEL"], ["EMBIID, JOEL"]];
const EMBIID_FRONTS = [["PRIZM", "JOEL EMBIID", "KANSAS"], ["PRIZM", "KANSAS"], ["PRIZM"], ["JOEL EMBIID"]];
const PANINI_2021 = "© 2021 Panini America, Inc. Printed in the USA.";
/** Every way those lines came back: the name on one line or two, each bio, each front. */
const embiidScans = (...product: string[]) =>
  EMBIID_FRONTS.flatMap((front) => EMBIID_NAMES.flatMap((name) => EMBIID_BIOS.map((bio) => ({ front, back: ["No. 15", ...name, ...bio, ...product, PANINI_2021] }))));

test("No. 15, EMBIID, JOEL and a bio that names Hakeem Olajuwon: Joel Embiid, never Olajuwon", async () => {
  for (const { front, back } of embiidScans("2021 PANINI - PRIZM DRAFT PICKS")) {
    const card = shown(await scan(front, back));
    assert.equal(card.player, "Joel Embiid", JSON.stringify({ front, back }));
    assert.equal(card.number, "15", JSON.stringify({ front, back }));
  }
});

test("2021 PANINI - PRIZM DRAFT PICKS, read right, as ORAFT, or wrapped: Prizm Draft Picks, never plain Panini Prizm", async () => {
  for (const product of [["2021 PANINI - PRIZM DRAFT PICKS"], ["2021 PANINI - PRIZM ORAFT PICKS"], ["2021 PANINI - PRIZM DRAFT PICKS BASKETBALL"], ["2021 PANINI - PRIZM", "DRAFT PICKS"]]) {
    for (const { front, back } of embiidScans(...product)) {
      const card = shown(await scan(front, back));
      assert.equal(card.player, "Joel Embiid", JSON.stringify({ front, back }));
      assert.equal(card.set, "Prizm Draft Picks", JSON.stringify({ front, back }));
      assert.equal(card.year, "2021-22", JSON.stringify({ front, back }));
    }
  }
});

test("a Prizm product line cut off inside DRAFT PICKS proves neither set: the set stays open", async () => {
  for (const line of ["2021 PANINI - PRIZM DRAFT", "2021 PANINI - PRIZM ORAFT", "2021 PANINI - PRIZM D PICKS"]) {
    for (const { front, back } of embiidScans(line)) {
      const card = shown(await scan(front, back));
      assert.equal(card.player, "Joel Embiid", JSON.stringify({ front, back }));
      assert.equal(card.set, "", JSON.stringify({ front, back }));
    }
  }
});

test("a bio about draft picks, or a draft line, on a plain Prizm back is still Panini Prizm", async () => {
  for (const line of ["PHILADELPHIA HELD THREE DRAFT PICKS THAT YEAR", "DRAFTED: 76ERS #3, 2014"]) {
    const card = shown(await scan(["PRIZM", "JOEL EMBIID", "76ERS"], ["No. 141", "JOEL EMBIID", line, "2020-21 PANINI - PRIZM BASKETBALL", "© 2020 Panini America, Inc."]));
    assert.equal(card.set, "Panini Prizm", line);
    assert.equal(card.number, "141", line);
  }
});

/** The number with the set's own checklist, and with none loaded: neither may show the code. */
async function numbersRead(front: string[], back: string[]): Promise<string[]> {
  const read = scanReadFrom(settleCapture({ lines: front, backLines: back, image: null, kind: "card" }, SCAN_DIRECTORY), SCAN_DIRECTORY);
  const bare = rankScanMatches(read, [], { directory: SCAN_DIRECTORY, products: await products, soldTitles: [], checklists: [] }).matches[0];
  const match = await scan(front, back);
  assert.equal(match?.playerName, "Roman Anthony");
  assert.equal(bare?.playerName, "Roman Anthony");
  return [match!.cardNumber, bare!.cardNumber];
}

test("DEBUT - 8/13/2024 is a date: DEBUT-8 is never the card number, and the number printed beside it still is", async () => {
  for (const line of ["DEBUT - 8/13/2024", "DEBUT-8/13/2024", "MLB DEBUT – 8/13/2024", "DEBUT - 8"]) {
    for (const front of [["TOPPS CHROME", "ROMAN ANTHONY"], ["ROMAN ANTHONY"]]) {
      assert.deepEqual(await numbersRead(front, ["ROMAN ANTHONY", "OUTFIELD", line, TOPPS_2025]), ["", ""], line);
    }
  }
  assert.deepEqual(await numbersRead(["BOWMAN CHROME", "ROMAN ANTHONY"], ["BCP-167", "ROMAN ANTHONY", "OUTFIELD", "DEBUT - 8/13/2024", TOPPS_2025]), ["BCP-167", "BCP-167"]);
});

test("RED SOX #T-90 is a tied draft pick: T-90 is never the card number, and the number printed beside it still is", async () => {
  for (const line of ["RED SOX #T-90", "DRAFTED: RED SOX #T-90, 2022", "RED SOX # T-90", "RED SOX T-90", "#T-90"]) {
    for (const front of [["TOPPS CHROME", "ROMAN ANTHONY"], ["ROMAN ANTHONY"]]) {
      assert.deepEqual(await numbersRead(front, ["ROMAN ANTHONY", "OUTFIELD", line, TOPPS_2025]), ["", ""], line);
    }
  }
  assert.deepEqual(await numbersRead(["BOWMAN CHROME", "ROMAN ANTHONY"], ["BCP-167", "ROMAN ANTHONY", "OUTFIELD", "RED SOX #T-90", TOPPS_2025]), ["BCP-167", "BCP-167"]);
});

/** Aaron Schunk, a Topps card whose back is a stat table. "YR CLUB" is a column header, never Stadium Club. */
const SCHUNK_STATS = ["YR CLUB", "24 ROCKIES", "MAJ. LEA. TOTALS", "MAJOR LEAGUE BATTING RECORD"];

test("Aaron Schunk with TOPPS CHROME printed, or CHROME and the Topps name: Topps Chrome, never Stadium Club", async () => {
  for (const [front, back] of [
    [["TOPPS CHROME", "AARON SCHUNK", "ROCKIES"], SCHUNK_STATS],
    [["Chrome", "AARON SCHUNK", "ROCKIES"], ["AARON SCHUNK", ...SCHUNK_STATS, TOPPS_2025]],
  ]) {
    const card = shown(await scan(front, back));
    assert.equal(card.player, "Aaron Schunk");
    assert.equal(card.set, "Topps Chrome");
  }
});

test("Aaron Schunk with the one word Chrome and no maker printed: the set stays open, never Stadium Club", async () => {
  for (const front of [["Chrome", "AARON SCHUNK", "ROCKIES"], ["Chrome", "AARON SCHUNK"], ["AARON SCHUNK", "ROCKIES", "7/99"]]) {
    for (const stats of [SCHUNK_STATS, ["YR", "CLUB", "24 ROCKIES", "MAJ. LEA. TOTALS"], ["YR CLUB G AB", "24 ROCKIES 39 96", "MAJ. LEA. TOTALS"]]) {
      const card = shown(await scan(front, ["AARON SCHUNK", ...stats]));
      assert.equal(card.player, "Aaron Schunk", JSON.stringify({ front, stats }));
      assert.equal(card.set, "", JSON.stringify({ front, stats }));
    }
  }
});

test("Schunk's card with his name unread: a stat line never stands in for him, and only a set printed in full is kept", async () => {
  const lone = shown(await scan(["Chrome", "ROCKIES", "RC"], SCHUNK_STATS));
  assert.equal(lone.player, "");
  assert.equal(lone.set, "");
  const full = shown(await scan(["TOPPS CHROME", "ROCKIES", "RC"], [...SCHUNK_STATS, TOPPS_2025]));
  assert.equal(full.player, "");
  assert.equal(full.set, "Topps Chrome");
  assert.equal(full.year, "2025");
  const noYear = shown(await scan(["TOPPS CHROME", "ROCKIES", "RC"], SCHUNK_STATS));
  assert.equal(noYear.set, "Topps Chrome");
  assert.equal(noYear.year, "");
});

test("a real Bowman Chrome prospect code reads its own section's versions: Refractor /499 is named, two versions at /150 stay open", async () => {
  const clark = await scan(["BOWMAN CHROME", "1ST BOWMAN", "MAX CLARK", "DETROIT TIGERS", "OF", "122/499"], ["BCP-195 REFRACTOR", "MAX CLARK", "OUTFIELD", TOPPS_2024]);
  assert.deepEqual(shown(clark), { player: "Max Clark", year: "2024", set: "Bowman Chrome", number: "BCP-195", parallel: "Refractor", run: 499 });
  const jenkins = await scan(["BOWMAN CHROME", "1ST BOWMAN", "WALKER JENKINS", "MINNESOTA TWINS", "OF", "12/150"], ["BCP-204", "WALKER JENKINS", "OUTFIELD", TOPPS_2024]);
  assert.equal(jenkins?.cardNumber, "BCP-204");
  assert.equal(jenkins?.parallel, "");
  assert.deepEqual(jenkins?.parallelOptions.map((option) => option.name), ["Blue Refractor", "Reptilian Blue Refractor"]);
});
