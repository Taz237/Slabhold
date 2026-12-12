import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loadChecklistsFor } from "@/lib/cards/checklist-load";
import type { TrawlSoldResult } from "@/lib/comps/types";
import { loadProductData } from "@/lib/cards/product-data";
import { SCAN_DIRECTORY } from "@/lib/players/scan-directory";
import type { BakeoffCase } from "./bakeoff-fixtures";
import { DRAFT_PICK_BAKEOFF_CASES, PHILON_HOOPS_TITLES, TOPPS_MARK_BAKEOFF_CASES } from "./bakeoff-fixtures-topps-mark";
import { checklistChoices } from "./closest";
import { matchLine } from "./confirm";
import { lookupLiveSolds, type LiveSoldsDeps } from "./live-solds";
import { matchScan, type ScanMatch, type SoldTitle } from "./match";
import { readRawCardText } from "./raw-text";
import { scanReadFrom, type ScanCapture } from "./session";

/**
 * The Dec 11 miss: a raw 2026-27 Topps Labaron Philon Jr. #277 in black, 50/50 (a Target Black
 * Friday exclusive). The back showed 277, the Topps logo and 50/50. The scan came back
 * "2026-27 #1" with no set, "2026-27 Hoops" under it, and no versions to pick.
 *
 * Modeled reads of that back (the phone's own lines were not kept): see DRAFT_PICK_BAKEOFF_CASES.
 * Nothing here reaches Trawl or eBay.
 */

const [SPLIT, GARBLED, LOGO_ONLY, NO_277, PRINTED, PRINTED_SPLIT, PRINTED_GARBLED, PRINTED_CUT] = DRAFT_PICK_BAKEOFF_CASES;
/** Every read with the 277 on it: the modeled ones, and the back as the collector read it off the card. */
const WITH_277 = [SPLIT, GARBLED, LOGO_ONLY, PRINTED, PRINTED_SPLIT, PRINTED_GARBLED, PRINTED_CUT];
const hoopsOrBowman = (match: ScanMatch) => /^(?:nba )?(?:hoops|bowman)\b/i.test(match.setBrand);
const [PHILON_BASE, , LEBRON] = TOPPS_MARK_BAKEOFF_CASES;

const captureOf = (scan: BakeoffCase): ScanCapture => ({ lines: scan.front, backLines: scan.back, image: null, kind: "card" });

/** The phone's match, with the store's own checklist and product files. */
async function phone(capture: ScanCapture, titles: SoldTitle[] = []) {
  const result = await matchScan(scanReadFrom(capture, SCAN_DIRECTORY), {
    directory: SCAN_DIRECTORY,
    search: async () => [],
    products: loadProductData,
    soldTitles: async () => titles,
    checklists: async (card) => loadChecklistsFor(card),
    signal: new AbortController().signal,
  });
  return { top: result?.matches[0], matches: result?.matches ?? [] };
}

const shown = (match: ScanMatch | undefined) => (match ? `${match.playerName} · ${matchLine(match)}` : "(no match)");
const all = (matches: readonly ScanMatch[]) => matches.map(shown).join(" | ");

function trawl(item: SoldTitle, index: number): TrawlSoldResult {
  return {
    title: item.title,
    sale_price: Number(item.price),
    shipping_price: null,
    currency: "USD",
    condition: "Ungraded",
    condition_raw: null,
    date_sold: "2026-12-05T18:00:00.000Z",
    buying_format: "Auction",
    item_id: `draft-pick-${index}`,
    item_link: `https://example.test/item/draft-pick-${index}`,
    image_url: null,
    details: { grading: { graded: false, grader: null, grade: null, condition: null } },
  };
}

/** The server's lookup, with the store's checklists and the case's titles saved and live. */
async function server(scan: BakeoffCase) {
  const deps: LiveSoldsDeps = {
    directory: SCAN_DIRECTORY,
    products: loadProductData,
    checklists: (card) => loadChecklistsFor(card),
    cachedTitles: async () => scan.titles ?? [],
    quickCompCache: async () => null,
    liveSearch: async () => ({ ok: true, results: (scan.titles ?? []).map(trawl), fetchedAt: "2026-12-11T16:00:00.000Z" }),
    storeQuickComp: async () => undefined,
  };
  return lookupLiveSolds({ capture: { lines: scan.front, backLines: scan.back, kind: "card" }, rows: [] }, "user-1", deps);
}

const back = (lines: string[]) => readRawCardText(lines, SCAN_DIRECTORY, { side: "back" });

describe("1. where he was drafted is never the card #", () => {
  it("the pick and its draft year on a line of their own: 277 is the card #, never 1", () => {
    assert.equal(back(SPLIT.back!).cardNumber, "277");
    assert.equal(back(GARBLED.back!).cardNumber, "277");
    assert.equal(back(["277", "DRAFTED: 76ERS", "#1, 2026", "© 2026 THE TOPPS COMPANY, INC."]).cardNumber, "277");
    assert.equal(back(["277", "76ERS #1-2026", "© 2026 THE TOPPS COMPANY, INC."]).cardNumber, "277");
  });

  it("the line as the card prints it (DRAFTED: 76ERS #1, 2026 ACQUIRED: VIA DRAFT), whole, split, garbled or cut off", () => {
    for (const scan of [PRINTED, PRINTED_SPLIT, PRINTED_GARBLED, PRINTED_CUT]) assert.equal(back(scan.back!).cardNumber, "277", scan.name);
    // The pick, its year, then the next label: never a card #, with or without the 277 read.
    assert.equal(back(["76ERS #1, 2026 ACQUIRED: VIA DRAFT", "© 2026 The Topps Company, Inc."]).cardNumber, "");
    assert.equal(back(["#1, 2026 ACQ: VIA DRAFT", "© 2026 The Topps Company, Inc."]).cardNumber, "");
    // His weight, his games, the points in his bio and the season in it are not the card # either.
    const read = back(PRINTED.back!);
    for (const not of ["177", "33", "35", "16", "50", "1"]) assert.notEqual(read.cardNumber, not);
    assert.deepEqual(read.serial, { number: "50", run: "50" });
  });

  it("the 50/50 serial and the stat row are never the card # either", () => {
    const read = back(SPLIT.back!);
    assert.deepEqual(read.serial, { number: "50", run: "50" });
    assert.notEqual(read.cardNumber, "50");
    assert.notEqual(read.cardNumber, "33");
  });

  it("a card # the back prints is still read: with No., with #, beside a year that is the set's", () => {
    assert.equal(back(["No. 231", "ZACCHARIE RISACHER", "FORWARD", "2024-25 NBA HOOPS"]).cardNumber, "231");
    assert.equal(back(["#280", "LUKA DONCIC", "© 2018 Panini America, Inc."]).cardNumber, "280");
    assert.equal(back(["#12 2024 PANINI - PRIZM FOOTBALL", "© 2024 Panini America, Inc."]).cardNumber, "12");
    // A set's name ends in DRAFT: the # under it is the card's, not a pick.
    assert.equal(back(["2023 BOWMAN DRAFT", "#12", "© 2023 THE TOPPS COMPANY, INC."]).cardNumber, "12");
    // "NO. 27 AARON JUDGE #32 OVERALL" still reads card # 27.
    assert.equal(back(["NO. 27 AARON JUDGE #32 OVERALL"]).cardNumber, "27");
  });

  it("a sold title is not a card back: its # is read as before", () => {
    assert.equal(readRawCardText(["Labaron Philon Jr #277, 2026"], SCAN_DIRECTORY).cardNumber, "277");
  });
});

describe("2. the Philon black 50/50: 2026-27 Topps #277, every time", () => {
  for (const scan of WITH_277) {
    it(`${scan.name}`, async () => {
      const { top, matches } = await phone(captureOf(scan), scan.titles);
      assert.equal(shown(top), "Labaron Philon Jr. · 2026-27 Topps #277", all(matches));
      assert.equal(top?.sureness.number, "sure");
      assert.equal(top?.serialRun, 50);
      assert.equal(top?.serialNo, "50");
      assert.equal(top?.cardChoices, undefined, "the # is settled: nothing to pick");
    });
  }

  it("never #1, and never a row without its set", async () => {
    for (const scan of DRAFT_PICK_BAKEOFF_CASES) {
      const { matches } = await phone(captureOf(scan), scan.titles);
      assert.ok(matches.length > 0, scan.name);
      assert.ok(!matches.some((match) => match.cardNumber === "1"), `${scan.name}: ${all(matches)}`);
      for (const match of matches) assert.ok(match.setBrand, `${scan.name}: a row with no set: ${all(matches)}`);
    }
  });

  it("the server reads it the same way, and never prices it from Hoops sales", async () => {
    for (const scan of WITH_277) {
      const live = await server(scan);
      assert.equal(shown(live.matches[0]), "Labaron Philon Jr. · 2026-27 Topps #277", `${scan.name}: ${all(live.matches)}`);
      // A Hoops row may stay, last and marked. Its sales never price the Topps card.
      for (const match of live.matches.filter(hoopsOrBowman)) assert.equal(match.otherBrand, true, `${scan.name}: ${all(live.matches)}`);
      assert.notEqual(live.comp.status, "ok", "none of those sales is #277");
    }
  });

  it("the Nov 30 gold read is unchanged", async () => {
    const { top } = await phone(captureOf(PHILON_BASE), PHILON_BASE.titles);
    assert.equal(shown(top), "Labaron Philon Jr. · 2026-27 Topps #277");
  });
});

describe("3. a Topps checklist lists him at the # and year read: Hoops and Bowman last, marked, never on top", () => {
  it("Hoops sold titles never put a Hoops row over the Topps card: it is kept, last, and marked", async () => {
    for (const scan of WITH_277) {
      const { matches } = await phone(captureOf(scan), scan.titles);
      assert.equal(shown(matches[0]), "Labaron Philon Jr. · 2026-27 Topps #277", `${scan.name}: ${all(matches)}`);
      assert.equal(matches[0].otherBrand, undefined);
      const others = matches.filter(hoopsOrBowman);
      for (const match of others) assert.equal(match.otherBrand, true, `${scan.name}: ${all(matches)}`);
      // Last: no Topps row under a Hoops or Bowman one.
      assert.deepEqual(matches.slice(matches.length - others.length), others, `${scan.name}: ${all(matches)}`);
      for (const match of matches) assert.ok(match.setBrand, `${scan.name}: a row with no set: ${all(matches)}`);
    }
  });

  it("the same with only the Topps logo read, garbled (no © line): Hoops and Bowman last and marked, a Panini card never", async () => {
    const titles: SoldTitle[] = [
      ...PHILON_HOOPS_TITLES,
      { title: "2025-26 Panini Prizm Labaron Philon Jr. Silver /50", price: 30, soldAt: "2026-12-01" },
      { title: "2025-26 Bowman U Chrome Labaron Philon Jr /50 Gold", price: 25, soldAt: "2026-12-01" },
    ];
    const { matches } = await phone({ ...captureOf(LOGO_ONLY), backLines: LOGO_ONLY.back!.map((line) => (line === "XM @TOPPS" ? "Lopps" : line)) }, titles);
    assert.equal(shown(matches[0]), "Labaron Philon Jr. · 2026-27 Topps #277", all(matches));
    assert.ok(!matches.some((match) => /panini|prizm/i.test(match.setBrand)), all(matches));
    for (const match of matches) assert.equal(Boolean(match.otherBrand), hoopsOrBowman(match), all(matches));
    const firstOther = matches.findIndex(hoopsOrBowman);
    assert.ok(firstOther === -1 || matches.slice(firstOther).every(hoopsOrBowman), all(matches));
  });

  it("no stricter rule: a real Hoops card (#232 on the Hoops list, a Topps © line, no set read) is not turned into Topps", async () => {
    const { top, matches } = await phone({ lines: ["LABARON PHILON JR.", "PHILADELPHIA 76ERS", "RC"], backLines: ["232", "LABARON PHILON JR.", "GUARD", "© 2026 THE TOPPS COMPANY, INC."], image: null, kind: "card" }, PHILON_HOOPS_TITLES);
    assert.ok(!/^topps\b/i.test(top?.setBrand ?? ""), all(matches));
    assert.ok(!matches.some((match) => match.otherBrand), `nothing is marked when no Topps list has him at the #: ${all(matches)}`);
  });

  it("TOPPS read on the front (the set as printed): Hoops is still never offered", async () => {
    const { matches } = await phone({ ...captureOf(SPLIT), lines: ["TOPPS", ...SPLIT.front] }, SPLIT.titles);
    assert.equal(shown(matches[0]), "Labaron Philon Jr. · 2026-27 Topps #277", all(matches));
    assert.ok(!matches.some((match) => /hoops/i.test(match.setBrand)), all(matches));
  });

  it("a card that reads HOOPS is still Hoops: the rule only runs one way", async () => {
    const { top } = await phone(
      { lines: ["HOOPS", "LABARON PHILON JR.", "PHILADELPHIA 76ERS", "RC"], backLines: ["232", "LABARON PHILON JR.", "GUARD", "© 2026 THE TOPPS COMPANY, INC."], image: null, kind: "card" },
      PHILON_HOOPS_TITLES,
    );
    assert.equal(top?.setBrand, "Hoops", shown(top));
  });
});

describe("4 and 5. black /50 is not on our list: 2026-27 Topps #277, and the version is asked", () => {
  it("the parallel stays open, never a gold, with the list's /50 versions to pick from", async () => {
    for (const scan of [SPLIT, GARBLED, LOGO_ONLY]) {
      const { top } = await phone(captureOf(scan), scan.titles);
      assert.equal(top?.parallel, "", `${scan.name}: ${top?.parallel}`);
      assert.equal(top?.sureness.parallel, "unsure");
      assert.ok(top?.parallelOptions.length, "Which version? has choices");
      assert.ok(top?.parallelOptions.every((option) => option.serialRun === 50), JSON.stringify(top?.parallelOptions));
      // The full list for the picker: every version of the base card we know.
      for (const name of ["Gold Rainbow", "Black", "Rainbow Foilboard"]) assert.ok(top?.versions?.some((option) => option.name === name), name);
    }
  });

  it("the photo's black border never names a parallel at /50 (our Black is /75)", async () => {
    const { top } = await phone({ ...captureOf(SPLIT), border: "black" }, SPLIT.titles);
    assert.equal(shown(top), "Labaron Philon Jr. · 2026-27 Topps #277");
    assert.equal(top?.parallel, "");
  });

  it("the store's list still has no black /50 for the base card (add it only from a listed source)", async () => {
    const products = await loadProductData();
    const topps = products.find((product) => product.sport === "Basketball" && product.yearLabel === "2026-27" && product.product === "Topps");
    assert.ok(topps);
    const base = topps.parallels.filter((row) => row.subset === "Base");
    assert.ok(!base.some((row) => /black/i.test(row.name) && row.serialRun === 50), "black /50 was added: name its source in SOURCES.md and update this test");
  });
});

describe("the # didn't read at all: 2026-27 Topps with the # open, his cards to pick", () => {
  it("#1 is not his card there, so it is dropped: never '2026-27 #1'", async () => {
    const { top, matches } = await phone(captureOf(NO_277), NO_277.titles);
    assert.equal(shown(top), "Labaron Philon Jr. · 2026-27 Topps", all(matches));
    assert.equal(top?.cardNumber, "");
    assert.equal(top?.serialRun, 50);
    const pick = checklistChoices(matches);
    assert.ok(pick);
    assert.equal(pick.cards[0].cardNumber, "277", "his base card first");
  });

  it("a # printed with No. that is not his either (LeBron, No. 1622): the one Topps set that lists him, the # open", async () => {
    const lines = LEBRON.back!.map((line) => (line === "1622" ? "No. 1622" : line));
    const { top } = await phone({ ...captureOf(LEBRON), backLines: lines });
    assert.equal(shown(top), "LeBron James · 2026-27 Topps");
    assert.ok(top?.cardChoices?.some((choice) => choice.cardNumber === "57"));
  });

  it("a # that is his is kept: #277 printed with a # stays #277", async () => {
    const { top } = await phone({ ...captureOf(SPLIT), backLines: SPLIT.back!.map((line) => (line === "277" ? "#277" : line)) }, SPLIT.titles);
    assert.equal(shown(top), "Labaron Philon Jr. · 2026-27 Topps #277");
  });
});
