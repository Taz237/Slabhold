import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loadChecklistsFor } from "@/lib/cards/checklist-load";
import type { ChecklistProduct } from "@/lib/cards/checklists";
import { SCAN_DIRECTORY } from "@/lib/players/scan-directory";
import { fittingRows, nearChecklistPlayer, playerRows, rowsByPrintedCode, seasonStamp, statLineName } from "./checklist-finish";
import { rankScanMatches, scanChecklistKey, type ScanMatch, type ScanMatchResult } from "./match";
import { readRawCardText } from "./raw-text";
import { scanReadFrom } from "./session";

/**
 * Fix 14: when the card is in our checklists, the scan finishes it. Every back here is made up to
 * look like a real missed scan (no collector's scan is in this file). The checklists are the store's
 * own files; a few rules are also checked on small made-up checklists. Nothing is fetched.
 */

async function scan(front: string[], back: string[] | null): Promise<ScanMatchResult> {
  const read = scanReadFrom({ lines: front, backLines: back, image: null, kind: "card" }, SCAN_DIRECTORY);
  const key = scanChecklistKey(read, SCAN_DIRECTORY);
  const checklists = key ? await loadChecklistsFor(key) : [];
  return rankScanMatches(read, [], { directory: SCAN_DIRECTORY, products: null, soldTitles: [], checklists });
}
async function top(front: string[], back: string[] | null): Promise<ScanMatch> {
  const match = (await scan(front, back)).matches[0];
  assert.ok(match, "the scan shows a card");
  return match;
}
const card = (match: ScanMatch) => [match.playerName, match.yearLabel, match.setBrand, match.cardNumber];
const choices = (match: ScanMatch) => (match.cardChoices ?? []).map((choice) => choice.cardNumber);

const TOPPS = (year: number) => `© ${year} THE TOPPS COMPANY, INC.`;
const PANINI = (year: number) => `© ${year} Panini America, Inc.`;

describe("1. the player and the checklist fill in the rest", () => {
  it("2024 Panini Rookies & Stars Theo Johnson: his one card there is #191, filled in as likely", async () => {
    const match = await top(["THEO JOHNSON", "GIANTS", "ROOKIES & STARS"], ["THEO JOHNSON", "TIGHT END", "2024 PANINI - ROOKIES & STARS FOOTBALL", PANINI(2024)]);
    assert.deepEqual(card(match), ["Theo Johnson", "2024", "Panini Rookies and Stars", "191"]);
    assert.equal(match.sureness.number, "likely", "the card didn't print it: likely, never sure");
  });

  it("2025 Topps Chrome Aaron Schunk: the base #238, since the back says nothing of an autograph (RA-AS is his signed card)", async () => {
    const match = await top(["AARON SCHUNK", "ROCKIES", "TOPPS CHROME"], ["AARON SCHUNK", "INFIELD", TOPPS(2025)]);
    assert.deepEqual(card(match), ["Aaron Schunk", "2025", "Topps Chrome", "238"]);
    assert.equal(match.sureness.number, "likely");
  });

  it("the same Schunk card with the autograph notice on its back: RA-AS", async () => {
    const match = await top(["AARON SCHUNK", "ROCKIES", "TOPPS CHROME"], ["AARON SCHUNK", "INFIELD", "TOPPS CERTIFIED AUTOGRAPH ISSUE", TOPPS(2025)]);
    assert.equal(match.cardNumber, "RA-AS");
  });

  it("2024 Bowman Chrome Pete Crow-Armstrong: three of his cards fit, so they are a short pick list and none is picked", async () => {
    const match = await top(["PETE CROW-ARMSTRONG", "CHICAGO CUBS", "BOWMAN CHROME"], ["PETE CROW-ARMSTRONG", "OUTFIELD", TOPPS(2024)]);
    assert.deepEqual(card(match), ["Pete Crow-Armstrong", "2024", "Bowman Chrome", ""]);
    assert.equal(match.sureness.number, "unsure");
    // His My 1st Bowman Autograph is left off: the back has no autograph notice.
    assert.deepEqual(choices(match), ["45", "BA-20", "M1B-14"]);
  });

  it("2023 Panini Optic Jaxon Smith-Njigba: his base card and his three inserts, never his autographs or relics", async () => {
    const match = await top(["JAXON SMITH-NJIGBA", "SEAHAWKS", "OPTIC", "RATED ROOKIE"], ["JAXON SMITH-NJIGBA", "WIDE RECEIVER", "2023 PANINI - DONRUSS OPTIC FOOTBALL", PANINI(2023)]);
    assert.deepEqual(card(match), ["Jaxon Smith-Njigba", "2023", "Donruss Optic", ""]);
    assert.deepEqual(choices(match), ["293", "15", "20", "14"]);
  });

  it("2024-25 Panini Prizm Stephen Curry: his #134 first among the cards that fit, nothing picked, no signed card offered", async () => {
    const match = await top(["STEPHEN CURRY", "WARRIORS", "PRIZM"], ["STEPHEN CURRY", "GUARD", "2024-25 PANINI - PRIZM BASKETBALL", PANINI(2025)]);
    assert.deepEqual(card(match), ["Stephen Curry", "2024-25", "Panini Prizm", ""]);
    assert.equal(choices(match)[0], "134");
    assert.ok(!choices(match).includes("2"), "Prizmatrix Signatures #2 is signed: the back didn't say so");
  });

  it("must stay unsure: 2014 Topps Allen & Ginter has no Keenan Allen card, so nothing is filled and nothing offered", async () => {
    const match = await top(["KEENAN ALLEN", "ALLEN & GINTER"], ["KEENAN ALLEN", TOPPS(2014)]);
    assert.equal(match.cardNumber, "");
    assert.equal(match.sureness.number, "unsure");
    assert.deepEqual(choices(match), []);
  });
});

describe("1. the fit rules, on a made-up checklist", () => {
  const product: ChecklistProduct = {
    sport: "Football",
    yearLabel: "2030",
    product: "Test Product",
    source: "made up",
    read: "2030-01-01",
    teams: ["Test City Hawks", "Other Town Bears"],
    sections: [
      { name: "Base", cards: [["10", "Sam Example", 0]], versions: [["Base", null], ["Gold", 10]] },
      { name: "Shine", cards: [["S-4", "Sam Example", 0]], versions: [["Shine", null], ["Red", 25]] },
      { name: "Shine Autographs", cards: [["SA-SE", "Sam Example", 0]] },
      { name: "Old Team", cards: [["OT-1", "Sam Example", 1]] },
    ],
  };
  const rows = playerRows([product], "Sam Example");
  const facts = { run: null, isAuto: false, isRelic: false, backRead: true, cardText: "" };

  it("two cards fit: both are offered and neither is picked", () => {
    assert.deepEqual(fittingRows(rows, { ...facts, teamName: "Hawks" }).map((row) => row.number), ["10", "S-4"]);
  });

  it("the print run, the team and the insert name each narrow it to one", () => {
    assert.deepEqual(fittingRows(rows, { ...facts, teamName: "Hawks", run: 25 }).map((row) => row.number), ["S-4"]);
    assert.deepEqual(fittingRows(rows, { ...facts, teamName: "Bears" }).map((row) => row.number), ["OT-1"]);
    assert.deepEqual(fittingRows(rows, { ...facts, teamName: "Hawks", cardText: "SAM EXAMPLE SHINE" }).map((row) => row.number), ["S-4"]);
  });

  it("signed: only the signed section; no back scanned: a signed card can't be ruled out", () => {
    assert.deepEqual(fittingRows(rows, { ...facts, isAuto: true }).map((row) => row.number), ["SA-SE"]);
    assert.ok(fittingRows(rows, { ...facts, backRead: false }).some((row) => row.number === "SA-SE"));
  });

  it("nothing fits: nothing", () => {
    assert.deepEqual(fittingRows(rows, { ...facts, run: 99, teamName: "Bears" }).map((row) => row.number), ["OT-1"]);
    assert.deepEqual(fittingRows(rows, { ...facts, isAuto: true, teamName: "Bears" }), []);
  });
});

describe("2. a # that is someone else's card", () => {
  it("2025 Panini Prizm baseball #299 is Ethan Salas's: on a Junior Caminero card it is dropped for his own #183", async () => {
    const match = await top(["JUNIOR CAMINERO", "RAYS", "PRIZM"], ["NO. 299", "JUNIOR CAMINERO", "2025 PANINI - PRIZM BASEBALL", PANINI(2025)]);
    assert.deepEqual(card(match), ["Junior Caminero", "2025", "Panini Prizm", "183"]);
    assert.equal(match.sureness.number, "likely");
  });

  it("#185 is Thomas Saggese's: on a Bobby Witt Jr. card the # is open and his cards are offered", async () => {
    const match = await top(["BOBBY WITT JR.", "ROYALS", "PRIZM"], ["NO. 185", "BOBBY WITT JR.", "2025 PANINI - PRIZM BASEBALL", PANINI(2025)]);
    assert.equal(match.cardNumber, "");
    assert.deepEqual(choices(match), ["160", "8", "7"]);
  });

  it("2025 Select baseball #18 isn't Luisangel Acuna's base card but is his Phenomenon insert: that insert", async () => {
    const match = await top(["LUISANGEL ACUNA", "METS", "SELECT"], ["NO. 18", "LUISANGEL ACUNA", "2025 PANINI - SELECT BASEBALL", PANINI(2025)]);
    assert.equal(match.cardNumber, "18");
    assert.equal(match.insertName, "Phenomenon");
  });

  it("a # the checklist has nobody at is left as the card printed it", async () => {
    const match = await top(["JUNIOR CAMINERO", "RAYS", "PRIZM"], ["NO. 999", "JUNIOR CAMINERO", "2025 PANINI - PRIZM BASEBALL", PANINI(2025)]);
    assert.equal(match.cardNumber, "999");
  });
});

describe("3. insert codes", () => {
  const philon = (code: string, front: string[] = []) => top(["LABARON PHILON JR.", "76ERS", ...front], [code, "LABARON PHILON JR.", TOPPS(2026)]);

  it("2026-27 Topps Labaron Philon Jr.: 81BR-19, 81cra lp, WR LP and LU - LP are his cards, case, spaces and dashes aside", async () => {
    for (const [printed, number] of [["81BR-19", "81BR-19"], ["81cra lp", "81CRA-LP"], ["WR LP", "WR-LP"], ["LU - LP", "LU-LP"]]) {
      const match = await philon(printed);
      assert.deepEqual(card(match), ["Labaron Philon Jr.", "2026-27", "Topps", number], printed);
      assert.equal(match.sureness.number, "sure", `${printed}: the card printed it`);
    }
  });

  it("2020 Donruss Justin Jefferson RGK-JUJ: the checklist's Rookie Gridiron Kings Autographs #13", async () => {
    const match = await top(
      ["JUSTIN JEFFERSON", "VIKINGS", "DONRUSS", "ROOKIE GRIDIRON KINGS"],
      ["RGK-JUJ", "JUSTIN JEFFERSON", "2020 PANINI - DONRUSS FOOTBALL", "CONGRATULATIONS! YOU HAVE RECEIVED AN AUTOGRAPHED CARD", PANINI(2020)],
    );
    assert.deepEqual(card(match), ["Justin Jefferson", "2020", "Panini Donruss", "13"]);
    assert.equal(match.insertName, "Rookie Gridiron Kings Autographs");
  });

  it("a code is only ever one of his own: another player's code names nothing", () => {
    const product: ChecklistProduct = {
      sport: "Basketball", yearLabel: "2030-31", product: "Test", source: "made up", read: "2030-01-01", teams: ["Hawks"],
      sections: [{ name: "Woven Relics", cards: [["WR-SE", "Sam Example", 0], ["WR-OP", "Other Person", 0]] }],
    };
    const rows = playerRows([product], "Sam Example");
    assert.deepEqual(rowsByPrintedCode(["WR OP"], rows), []);
    assert.deepEqual(rowsByPrintedCode(["WR SE"], rows).map((found) => found.row.number), ["WR-SE"]);
  });
});

describe("4. a misread name", () => {
  it("JUXON SMITH-NJIGHA on a 2023 Optic is Jaxon Smith-Njigba, the one close name on that checklist (likely)", async () => {
    const match = await top(["JUXON SMITH-NJIGHA", "SEAHAWKS", "OPTIC", "RATED ROOKIE"], ["JUXON SMITH-NJIGHA", "WIDE RECEIVER", "2023 PANINI - DONRUSS OPTIC FOOTBALL", PANINI(2023)]);
    assert.equal(match.playerName, "Jaxon Smith-Njigba");
    assert.equal(match.sureness.player, "likely");
    assert.equal(match.cardNumber, "");
  });

  it("must stay unsure: a name too far from anyone on the checklist is left as printed, and nothing is filled", async () => {
    const match = await top(["ZEBULON QUARTERMAINE", "SEAHAWKS", "OPTIC"], ["ZEBULON QUARTERMAINE", "WIDE RECEIVER", "2023 PANINI - DONRUSS OPTIC FOOTBALL", PANINI(2023)]);
    assert.notEqual(match.playerName, "Jaxon Smith-Njigba");
    assert.equal(match.cardNumber, "");
    assert.deepEqual(choices(match), []);
  });

  it("must stay unsure: two players as close as each other is nobody", () => {
    const product: ChecklistProduct = {
      sport: "Football", yearLabel: "2030", product: "Test", source: "made up", read: "2030-01-01", teams: ["Hawks"],
      sections: [{ name: "Base", cards: [["1", "Jaxon Smithers", 0], ["2", "Jaxen Smithers", 0]] }],
    };
    assert.equal(nearChecklistPlayer("Jaxin Smithers", [product]), null);
    assert.equal(nearChecklistPlayer("Jaxon Smithars", [{ ...product, sections: [{ name: "Base", cards: [["1", "Jaxon Smithers", 0]] }] }]), "Jaxon Smithers");
  });
});

describe("5. the set and year off the back", () => {
  it("\"from 2026 Topps Holiday\" is the 2026 Topps Holiday set, and his cards there are offered", async () => {
    const match = await top(["AARON JUDGE", "YANKEES"], ["AARON JUDGE", "from 2026 Topps Holiday", TOPPS(2026)]);
    assert.deepEqual([match.yearLabel, match.setBrand], ["2026", "Topps Holiday"]);
    assert.ok(choices(match).length >= 2);
  });

  it("2025 Panini Origins: the year comes off a garbled © line", async () => {
    for (const legal of ["@2025 Panini America, Inc.", "©2O25 Panlni Amerlca, Inc."]) {
      const match = await top(["BO NIX", "BRONCOS", "ORIGINS"], ["BO NIX", "QUARTERBACK", legal]);
      assert.deepEqual([match.yearLabel, match.setBrand], ["2025", "Panini Origins"], legal);
      assert.ok(choices(match).includes("48"), legal);
    }
  });

  it("a garbled © on a bio sentence is not a year", () => {
    assert.equal(readRawCardText(["He hit 2O25 feet of homers for Panini fans in total"], SCAN_DIRECTORY, { side: "back" }).copyrightYear, "");
  });

  it("common misspellings: OPTLC and PANLNI are Optic and Panini", async () => {
    const match = await top(["JAXON SMITH-NJIGBA", "SEAHAWKS", "OPTLC"], ["JAXON SMITH-NJIGBA", "WIDE RECEIVER", "2023 PANLNI", PANINI(2023)]);
    assert.match(match.setBrand, /Optic/);
    assert.equal(match.yearLabel, "2023");
  });
});

describe("6. a stats row is not a player", () => {
  it("stat headers, team codes and numbers are never a name", () => {
    for (const line of ["OBP SLG OPS", "NYM TOT", "SB BB SO", "COL 151 .289", "162 34 101"]) assert.equal(statLineName(line), true, line);
    for (const line of ["JUAN SOTO", "BO NIX", "CJ STROUD", "JA MORANT", "AARON SCHUNK"]) assert.equal(statLineName(line), false, line);
  });

  it("2025 Topps Stadium Club: the back's stat rows aren't read as the name", async () => {
    const back = ["AB HR RBI", "OBP SLG OPS", "SB BB SO", "NYM TOT", TOPPS(2025)];
    assert.equal(readRawCardText(back, SCAN_DIRECTORY, { side: "back" }).printedName, "");
    const match = await top(["JUAN SOTO", "METS", "STADIUM CLUB"], back);
    assert.equal(match.playerName, "Juan Soto");
    assert.equal(match.setBrand, "Topps Stadium Club");
  });
});

describe("7. a season stamp is not a print run", () => {
  it("2025/26, 2025 then /26, and 25/26 on a © 2025 card are the season", async () => {
    assert.equal(seasonStamp("2025", "26"), true);
    assert.equal(seasonStamp("25", "26"), true);
    assert.equal(seasonStamp("25", "50"), false);
    assert.equal(readRawCardText(["VICTOR WEMBANYAMA", "2025/26"], SCAN_DIRECTORY, { side: "front" }).serial, null);
    assert.equal(readRawCardText(["VICTOR WEMBANYAMA", "2025", "/26"], SCAN_DIRECTORY, { side: "front" }).serial, null);
    for (const stamp of [["2025", "/26"], ["25/26"]]) {
      const match = await top(["VICTOR WEMBANYAMA", "SPURS", "TOPPS", ...stamp], ["VICTOR WEMBANYAMA", TOPPS(2025)]);
      assert.equal(match.serialRun, null, stamp.join(" "));
      assert.equal(match.runRead, undefined, stamp.join(" "));
    }
  });

  it("a real serial still reads: 25/50, and /26 on its own", () => {
    assert.deepEqual(readRawCardText(["VICTOR WEMBANYAMA", "25/50"], SCAN_DIRECTORY, { side: "front" }).serial, { number: "25", run: "50" });
    assert.deepEqual(readRawCardText(["VICTOR WEMBANYAMA", "/26"], SCAN_DIRECTORY, { side: "front" }).serial, { number: "", run: "26" });
  });
});

describe("2b. the player's name comes from the front (fix 14b, miss #82)", () => {
  /**
   * Made up to look like the real miss: a 2021-22 Prizm Draft Picks On Campus card. The store's file
   * has Joel Embiid at #15 (On Campus). One made-up base row puts Hakeem Olajuwon at #265, so the
   * trap is real: if his name in the bio became the player, #15 would be dropped for his #265.
   */
  const LEGAL = ["2021-22 PANINI - PRIZM DRAFT PICKS BASKETBALL", PANINI(2021)];
  async function draftPicks(front: string[], back: string[]): Promise<ScanMatch> {
    const read = scanReadFrom({ lines: front, backLines: [...back, ...LEGAL], image: null, kind: "card" }, SCAN_DIRECTORY);
    const key = scanChecklistKey(read, SCAN_DIRECTORY);
    assert.ok(key);
    const lists = (await loadChecklistsFor(key)).map((product) => ({
      ...product,
      teams: [...product.teams, "Houston Rockets"],
      sections: product.sections.map((section) =>
        section.name === "Base" ? { ...section, cards: [...section.cards, ["265", "Hakeem Olajuwon", product.teams.length] as [string, string, number]] } : section,
      ),
    }));
    const match = rankScanMatches(read, [], { directory: SCAN_DIRECTORY, products: null, soldTitles: [], checklists: lists }).matches[0];
    assert.ok(match);
    return match;
  }

  it("front JOEL EMBIID (or read a letter off), back No. 15 and a sentence about Hakeem Olajuwon: Joel Embiid #15, nothing filled with #265", async () => {
    for (const back of [
      ["No. 15", "HAKEEM OLAJUWON", "Embiid studied tapes of Hakeem Olajuwon as a kid."],
      ["No. 15", "Embiid studied tapes of Hakeem Olajuwon as a kid."],
    ]) {
      for (const name of ["JOEL EMBIID", "JOEL EMBIlD"]) {
        const match = await draftPicks([name, "KANSAS", "ON CAMPUS"], back);
        assert.deepEqual(card(match), ["Joel Embiid", "2021-22", "Prizm Draft Picks", "15"], `${name}: ${back.join(" / ")}`);
        assert.equal(match.sureness.number, "sure");
      }
    }
  });

  it("the real miss #82 lines: a garbled front, EMBIID then JOEL on the back, and a bio line ending \"Hakeem Olajuwon.\": Joel Embiid #15", async () => {
    const match = await draftPicks(
      ["ON CAMPUS", "AMAI", "TOELEMBIID"],
      ["No. 15", "PRIZM", "EMBIID", "JOEL", "Embiid began playing basketball at 16 years old.", "skill set that conjured images of NBA legend", "Hakeem Olajuwon."],
    );
    assert.deepEqual(card(match), ["Joel Embiid", "2021-22", "Prizm Draft Picks", "15"]);
    assert.notEqual(match.cardNumber, "265");
  });

  it("two name lines on the back (EMBIID JOEL, and HAKEEM OLAJUWON on its own line): the one the garbled front holds wins", async () => {
    const match = await draftPicks(["ON CAMPUS", "AMAI", "TOELEMBIID"], ["No. 15", "PRIZM", "HAKEEM OLAJUWON", "EMBIID", "JOEL"]);
    assert.deepEqual(card(match), ["Joel Embiid", "2021-22", "Prizm Draft Picks", "15"]);
  });

  it("the front names one player and the back's bio names another the front doesn't support: the front's player stays", async () => {
    const match = await top(["PRIZM", "JOE BURROW", "BENGALS", "QB"], ["No. 62", "Burrow grew up watching", "Peyton Manning.", "PEYTON MANNING", "2025 PANINI - PRIZM FOOTBALL", PANINI(2025)]);
    assert.equal(match.playerName, "Joe Burrow");
    assert.equal(match.cardNumber, "62");
  });

  it("the front has no readable name: the back's name is used", async () => {
    const match = await top(["PRIZM", "RC"], ["No. 332", "JAXSON DART", "QUARTERBACK", "2025 PANINI - PRIZM FOOTBALL", PANINI(2025)]);
    assert.deepEqual(card(match), ["Jaxson Dart", "2025", "Panini Prizm", "332"]);
  });
});

describe("2c. the back confirms a close front name (fix 14c, misses #8, #26 and #46)", () => {
  // Made up from the real lines: the front's nameplate is a letter or two off, the back prints the name exactly.
  it("front OXAVIER LEGETTE, back XAVIER LEGETTE: Xavier Legette, sure", async () => {
    const match = await top(["SCORE", "OXAVIER LEGETTE", "PANTHERS", "RC"], ["XAVIER LEGETTE •", "NO. IGG-XLE", "WIDE RECEIVER", "2025 PANINI - SCORE FOOTBALL", PANINI(2025)]);
    assert.equal(match.playerName, "Xavier Legette");
    assert.equal(match.sureness.player, "sure");
  });

  it("front IVJ EDCECOMBE, back VJ then EDGECOMBE: VJ Edgecombe, sure", async () => {
    const match = await top(["IMMACULATE", "IVJ EDCECOMBE", "76ERS"], ["VJ", "EDGECOMBE", "GUARD", "2025-26 PANINI - IMMACULATE BASKETBALL", PANINI(2025)]);
    assert.equal(match.playerName, "VJ Edgecombe");
    assert.equal(match.sureness.player, "sure");
  });

  it("front HEENAN ALLEN, back KEENAN ALLEN: Keenan Allen, sure", async () => {
    const match = await top(["BOWMAN", "HEENAN ALLEN", "CHARGERS", "WR"], ["KEENAN ALLEN", "WIDE RECEIVER", "SAN DIEGO CHARGERS", TOPPS(2014)]);
    assert.equal(match.playerName, "Keenan Allen");
    assert.equal(match.sureness.player, "sure");
  });
});
