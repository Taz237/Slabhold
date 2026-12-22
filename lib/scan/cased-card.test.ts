import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SCAN_DIRECTORY } from "@/lib/players/scan-directory";
import { loadChecklistsFor } from "@/lib/cards/checklist-load";
import { loadProductData } from "@/lib/cards/product-data";
import { needsBackStep, withBack } from "./back-step";
import { lookupLiveSolds, type LiveSoldsDeps } from "./live-solds";
import { rankScanMatches, scanChecklistKey } from "./match";
import { scanReadFrom, withGradeLine, withVersionLine, type ScanCapture } from "./session";

/**
 * A slab whose grading label didn't read: its lines are the card's own print. It is read as the card
 * it is, in its case, and the back is asked for. It is never a raw card: its grade is always asked.
 */

const slab = (lines: string[], backLines: string[] | null = null): ScanCapture => ({ lines, backLines, image: null, kind: "slab" });

async function scan(capture: ScanCapture) {
  const read = scanReadFrom(capture, SCAN_DIRECTORY);
  const key = scanChecklistKey(read, SCAN_DIRECTORY);
  return rankScanMatches(read, [], { directory: SCAN_DIRECTORY, products: null, soldTitles: [], checklists: key ? await loadChecklistsFor(key) : [] });
}

const BACK = [
  "No. 248",
  "178/249",
  "JADEN HARDY",
  "MAVERICKS",
  "Unlike most rookies, Hardy enters the league with pro experience",
  "2022-23 PANINI - DONRUSS OPTIC BASKETBALL",
  "© 2023 Panini America, Inc.",
];

describe("a slab whose label didn't read", () => {
  it("shows the player the card prints, with the rest open and the grade asked", async () => {
    const result = await scan(slab(["RC", "SACRAMENTO", "NIQUE CLIFFORD*"]));
    const [top] = result.matches;
    assert.equal(top?.playerName, "Nique Clifford");
    assert.deepEqual([top.yearLabel, top.setBrand, top.cardNumber, top.parallel], ["", "", "", ""]);
    assert.deepEqual([top.grade?.company, top.grade?.number], ["", ""]);
  });

  it("asks for the back once, from the camera too: the phone never asks for a slab's back", async () => {
    const front = slab(["SACRAMENTO", "NIQUE CLIFFORD"]);
    const result = await scan(front);
    assert.equal(needsBackStep(front, result, "camera"), true);
    assert.equal(needsBackStep(front, result, "library"), true);
    assert.equal(needsBackStep({ ...front, backAsked: true }, result, "camera"), false);
    assert.equal(needsBackStep(withBack(front, slab(["No. 1"])), result, "camera"), false);
  });

  it("the back pins the card, and it is still a slab", async () => {
    const [top] = (await scan(slab(["2022 DONRUSS OPTIC"], BACK))).matches;
    assert.deepEqual([top.playerName, top.yearLabel, top.setBrand, top.cardNumber], ["Jaden Hardy", "2022-23", "Donruss Optic", "248"]);
    assert.notEqual(top.grade, null);
    assert.equal(top.grade?.company, "");
  });

  it("a logo on the front alone is not the set: it stays open until the back says it", async () => {
    const [top] = (await scan(slab(["TOPPS", "MIKE TROUT", "ANGELS"]))).matches;
    assert.equal(top?.playerName, "Mike Trout");
    assert.equal(top.setBrand, "");
  });

  it("a jersey number is never the grade, before or after the grader is picked", async () => {
    const front = slab(["10", "SACRAMENTO", "NIQUE CLIFFORD"]);
    assert.equal((await scan(front)).matches[0]?.grade?.number, "");
    const picked = (await scan(withGradeLine(front, "PSA"))).matches[0];
    assert.deepEqual([picked?.playerName, picked?.grade?.company, picked?.grade?.number], ["Nique Clifford", "PSA", ""]);
  });

  it("the grade and the version picked on the sheet stick, and the card stays the same", async () => {
    const both = slab(["2022 DONRUSS OPTIC"], BACK);
    const graded = withGradeLine(both, "PSA 9");
    const [top] = (await scan(withVersionLine(graded, "PURPLE STARS"))).matches;
    assert.deepEqual([top.playerName, top.cardNumber, top.grade?.company, top.grade?.number], ["Jaden Hardy", "248", "PSA", "9"]);
    assert.equal(top.parallel, "Purple Stars");
    assert.equal(top.sureness.parallel, "sure");
  });

  it("the version is asked before anything is priced, Base first: never Base on our say-so", async () => {
    const vintage = slab(["KEN GRIFFEY JR."], ["No. 1", "KEN GRIFFEY JR.", "SEATTLE MARINERS", "1989 UPPER DECK", "© 1989 The Upper Deck Company"]);
    for (const front of [slab(["2022 DONRUSS OPTIC"], BACK), slab(["2022 DONRUSS OPTIC"], BACK.filter((line) => line !== "178/249")), vintage]) {
      const [top] = (await scan(withGradeLine(front, "PSA 9"))).matches;
      assert.ok(top.playerName && top.cardNumber);
      assert.equal(top.parallel, "");
      assert.ok(top.serialRun != null || top.parallelOptions[0]?.name === "Base", JSON.stringify(top.parallelOptions));
      assert.equal(top.sureness.parallel, "unsure");
    }
  });

  it("the picture match's grade goes on it", async () => {
    const [top] = (await scan({ ...slab(["2022 DONRUSS OPTIC"], BACK), slabRead: { company: "PSA", grade: "8", cert: "" } })).matches;
    assert.deepEqual([top.playerName, top.grade?.company, top.grade?.number], ["Jaden Hardy", "PSA", "8"]);
  });

  it("words off a sale screen are nobody's name", async () => {
    const top = (await scan(slab(["10:48", "VITAL CARDS", "+ Follow", "Daily Ranking", "Gallery", "Comes Alive", "could we throw some psa up", "#32 Friday", "Bid $1"]))).matches[0];
    assert.equal(top?.playerName ?? "", "");
  });
});

describe("a part of the label among the card's words", () => {
  const OPTIC = ["238", "PUKA NACUA", "RAMS", "2023 PANINI - DONRUSS OPTIC FOOTBALL", "© 2023 Panini America, Inc."];
  const PRIZM = ["No. 228", "JABARI SMITH JR.", "ROCKETS", "2022-23 PANINI - PRIZM BASKETBALL", "© 2023 Panini America, Inc."];
  const cases: [string, string[], string[] | null][] = [
    ["RED STARS is never Red", ["PUKA NACUA", "#238", "RED STARS"], OPTIC],
    ["PURPLE STARS is never Purple", ["2023 DONRUSS OPTIC", "PURPLE STARS"], OPTIC],
    ["PURPLE STARS with no back is never Purple", ["2023 DONRUSS OPTIC", "PURPLE STARS", "10", "RATED ROOKIE", "RAMS"], null],
    ["RED ICE is never Red", ["JABARI SMITH JR.", "RED ICE"], PRIZM],
    ["RED with STARS covered is never Red", ["2023 DONRUSS OPTIC", "RED"], OPTIC],
    ["DOWNTOWN is never a parallel", ["2023 DONRUSS OPTIC", "DOWNTOWN"], OPTIC],
  ];
  for (const [name, front, back] of cases) {
    it(`${name}: the version is asked`, async () => {
      const result = await scan(withGradeLine(slab(front, back), "PSA 10"));
      for (const match of result.matches) assert.deepEqual([match.parallel, match.sureness.parallel, match.serialRun], ["", "unsure", null]);
    });
  }

  it("a pick is never overruled by a finish word the card prints", async () => {
    const trout = slab(["MIKE TROUT", "12/50"], ["27", "MIKE TROUT", "REFRACTOR", "2023 TOPPS CHROME BASEBALL", "© 2023 THE TOPPS COMPANY"]);
    assert.equal((await scan(withVersionLine(trout, "PURPLE"))).matches[0]?.parallel, "Purple");
    assert.equal((await scan(withVersionLine(trout, "BASE"))).matches[0]?.parallel, "Base");
    const green = slab(["JALEN GREEN"], ["No. 10", "JALEN GREEN", "ROCKETS", "PRIZM", "2022-23 PANINI - SELECT BASKETBALL", "© 2023 Panini America, Inc."]);
    assert.equal((await scan(withVersionLine(green, "SILVER"))).matches[0]?.parallel, "Silver");
  });
});

describe("nothing is searched or priced until the version is picked", () => {
  function harness() {
    const queries: string[] = [];
    const sale = (id: string) => ({
      title: "2022-23 Donruss Optic Jaden Hardy #248 Purple Stars /249 PSA 9",
      sale_price: 40,
      shipping_price: 0,
      currency: "USD",
      condition: "Graded",
      condition_raw: null,
      date_sold: "2026-11-10T18:00:00.000Z",
      buying_format: "Auction",
      item_id: id,
      item_link: "",
      image_url: null,
      details: { grading: { graded: true, grader: "PSA", grade: "9", condition: null } },
    });
    const deps: LiveSoldsDeps = {
      directory: SCAN_DIRECTORY,
      products: loadProductData,
      checklists: (key) => loadChecklistsFor(key),
      cachedTitles: async () => [],
      quickCompCache: async () => null,
      liveSearch: async (query) => {
        queries.push(query);
        return { ok: true, results: [sale("a"), sale("b"), sale("c")], fetchedAt: "2026-11-16T12:00:00.000Z" };
      },
      storeQuickComp: async () => {},
    };
    return { deps, queries };
  }

  for (const [name, back] of [["numbered", BACK], ["unnumbered", BACK.filter((line) => line !== "178/249")]] as const) {
    it(`a ${name} card: sales never name it, and a pick lets the search run`, async () => {
      const front = withGradeLine(slab(["JADEN HARDY"], [...back]), "PSA 9");
      const { deps, queries } = harness();
      const open = await lookupLiveSolds({ capture: front, rows: [] }, "fixture-user", deps);
      assert.deepEqual([open.comp.status, open.matches[0]?.parallel, queries.length], ["version", "", 0]);
      const picked = await lookupLiveSolds({ capture: withVersionLine(front, "PURPLE STARS"), rows: [] }, "fixture-user", deps);
      assert.equal(picked.matches[0]?.parallel, "Purple Stars");
      assert.ok(queries.length > 0);
    });
  }
});

describe("a card already known, or a slab only the picture match saw, keeps its rules", () => {
  const TROUT = { playerName: "Mike Trout", sport: "Baseball", yearLabel: "2023", setBrand: "Topps Chrome", setKnown: true, cardNumber: "27" };

  it("a told card keeps its set and asks for no back", async () => {
    const told: ScanCapture = { ...slab(["MIKE TROUT", "ANGELS"]), named: TROUT };
    const result = await scan(told);
    assert.equal(result.matches[0]?.setBrand, "Topps Chrome");
    assert.equal(needsBackStep(told, result, "camera"), false);
  });

  it("the camera said card and the picture match said slab: the version is still asked", async () => {
    const seen: ScanCapture = { ...slab(["PUKA NACUA", "RED STARS", "RAMS"]), kind: "card", slabRead: { company: "PSA", grade: "10", cert: "" } };
    const result = await scan(seen);
    assert.equal(result.matches[0]?.parallel ?? "", "");
    assert.equal(result.labelUnread, undefined);
  });
});

describe("a slab whose label read is untouched", () => {
  it("reads from the label, and never asks for the back", async () => {
    const front = slab(["2023 PRIZM", "#136", "VICTOR WEMBANYAMA", "GEM MT", "PINK ICE", "10"]);
    const result = await scan(front);
    assert.equal(scanReadFrom(front, SCAN_DIRECTORY).kind, "slab");
    assert.equal(result.matches[0]?.cardNumber, "136");
    assert.equal(needsBackStep(front, { ...result, matches: [{ ...result.matches[0], cardNumber: "" }] }, "camera"), false);
  });

  it("a year, set and player with the grade lost to glare is still a label", () => {
    assert.equal(scanReadFrom(slab(["2023 PANINI PRIZM", "VICTOR WEMBANYAMA", "SILVER"]), SCAN_DIRECTORY).kind, "slab");
  });

  it("a grader and a grade with no year keeps the label's rules", () => {
    assert.equal(scanReadFrom(slab(["PSA", "STEPHEN CURRY", "#77", "MINT 9"]), SCAN_DIRECTORY).kind, "slab");
  });
});
