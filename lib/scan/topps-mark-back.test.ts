import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loadChecklistsFor } from "@/lib/cards/checklist-load";
import type { TrawlSoldResult } from "@/lib/comps/types";
import { loadProductData } from "@/lib/cards/product-data";
import { SCAN_DIRECTORY } from "@/lib/players/scan-directory";
import type { BakeoffCase } from "./bakeoff-fixtures";
import { PHILON_OTHER_TITLES, TOPPS_BK_26, TOPPS_MARK_BAKEOFF_CASES } from "./bakeoff-fixtures-topps-mark";
import { checklistChoices, closestMatch, withPickedCard } from "./closest";
import { matchLine } from "./confirm";
import { lookupLiveSolds, type LiveSoldsDeps } from "./live-solds";
import { matchScan, scanChecklistKey, toppsMarkLine, type ScanMatch, type SoldTitle } from "./match";
import { nameKey } from "./player-lookup";
import { scanReadFrom, type ScanCapture } from "./session";

/**
 * The Nov 30 live scans, through the path the phone takes (matchScan) and the one the server takes
 * (lookupLiveSolds), with the store's own checklist files and no fixture rows. Nothing reaches
 * Trawl or eBay: the sold titles are fixtures of the player's OTHER cards.
 */

const [PHILON_BASE, PHILON_INSERT, LEBRON] = TOPPS_MARK_BAKEOFF_CASES;

const captureOf = (scan: BakeoffCase): ScanCapture => ({ lines: scan.front, backLines: scan.back, image: null, kind: "card" });

/** The phone's match: the catalog finds nothing, saved sold titles are the case's own, checklists are the store's. */
async function phone(capture: ScanCapture, titles: SoldTitle[] = []) {
  const loads: string[] = [];
  const result = await matchScan(scanReadFrom(capture, SCAN_DIRECTORY), {
    directory: SCAN_DIRECTORY,
    search: async () => [],
    products: loadProductData,
    soldTitles: async () => titles,
    checklists: async (card) => {
      loads.push(`${card.years.join("/")} ${card.setBrand}`);
      return loadChecklistsFor(card);
    },
    signal: new AbortController().signal,
  });
  return { top: result?.matches[0], matches: result?.matches ?? [], loads };
}

const shown = (match: ScanMatch | undefined) => (match ? `${match.playerName} · ${matchLine(match)}` : "(no match)");

function trawl(item: SoldTitle, index: number): TrawlSoldResult {
  return {
    title: item.title,
    sale_price: Number(item.price),
    shipping_price: null,
    currency: "USD",
    condition: "Ungraded",
    condition_raw: null,
    date_sold: "2026-11-28T18:00:00.000Z",
    buying_format: "Auction",
    item_id: `topps-mark-${index}`,
    item_link: `https://example.test/item/topps-mark-${index}`,
    image_url: null,
    details: { grading: { graded: false, grader: null, grade: null, condition: null } },
  };
}

/** The server's lookup: saved titles and live results are the case's own; checklists are the store's. */
async function server(scan: BakeoffCase, options: { saved?: SoldTitle[]; live?: SoldTitle[]; checklists?: boolean } = {}) {
  const searches: string[] = [];
  const stored: string[] = [];
  const deps: LiveSoldsDeps = {
    directory: SCAN_DIRECTORY,
    products: loadProductData,
    ...(options.checklists === false ? {} : { checklists: (card) => loadChecklistsFor(card) }),
    cachedTitles: async () => options.saved ?? [],
    quickCompCache: async () => null,
    liveSearch: async (query) => {
      searches.push(query);
      return { ok: true, results: (options.live ?? []).map(trawl), fetchedAt: "2026-11-30T16:00:00.000Z" };
    },
    storeQuickComp: async (identity) => void stored.push(`${identity.setBrand} #${identity.cardNumber}`),
  };
  const result = await lookupLiveSolds({ capture: { lines: scan.front, backLines: scan.back, kind: "card" }, rows: [] }, "user-1", deps);
  return { result, top: result.matches[0], searches, stored };
}

describe("a Topps mark stands in for a garbled © line", () => {
  it("reads the logo and its slips as a Topps mark, and never a sentence", () => {
    for (const line of ["TOPPS", "@TOPPS", "Xa @TOPPS", "XM @TOPPS", "Lopps", "OPPS", "LepPS", "LepPS →", "Lepps"]) assert.ok(toppsMarkLine(line), line);
    for (const line of ["", "277", "PTS/G", "He tops the league in steals.", "Topps of the class at Alabama", "STOPPS", "HOPPS", "LAKERS", "the Topps Company Inc"]) {
      assert.ok(!toppsMarkLine(line), line);
    }
  });

  it("loads the Topps checklists for the season the back points to: a 25-26 stat row, a /2026 run, the © year", () => {
    const key = (scan: BakeoffCase) => scanChecklistKey(scanReadFrom(captureOf(scan), SCAN_DIRECTORY), SCAN_DIRECTORY);
    assert.deepEqual(key(PHILON_BASE), { years: ["2026"], setBrand: "Topps", sport: "Basketball", family: "topps" });
    assert.deepEqual(key(LEBRON), { years: ["2026"], setBrand: "Topps", sport: "Basketball", family: "topps" });
    assert.deepEqual(key(PHILON_INSERT), { years: ["2026", "2025"], setBrand: "Topps", sport: "Basketball", family: "topps" });
  });

  it("the © year wins over the run and the stats, and the stats only count on a Topps back", () => {
    const key = (back: string[]) => scanChecklistKey(scanReadFrom({ lines: PHILON_BASE.front, backLines: back, image: null, kind: "card" }, SCAN_DIRECTORY), SCAN_DIRECTORY);
    assert.deepEqual(key([...PHILON_BASE.back!, "© 2027 THE TOPPS COMPANY, INC."])?.years, ["2027", "2026"]);
    // No Topps mark at all: nothing says who made it, so no checklist is guessed at.
    assert.equal(key(PHILON_BASE.back!.filter((line) => !toppsMarkLine(line))), null);
    // Another maker's name on the back: never a plain Topps back.
    assert.equal(key([...PHILON_BASE.back!, "PANINI AMERICA"]), null);
  });

  it("the store's 2026-27 Topps checklist still has every row the fixture copies", async () => {
    const [store] = await loadChecklistsFor({ years: ["2026-27"], setBrand: "Topps", sport: "Basketball" });
    assert.ok(store, "the store has 2026-27 Topps Basketball");
    for (const section of TOPPS_BK_26.sections) {
      const real = store.sections.find((item) => item.name === section.name);
      assert.ok(real, section.name);
      for (const [number, player] of section.cards) {
        assert.ok(real.cards.some(([realNumber, realPlayer]) => realNumber === number && nameKey(realPlayer) === nameKey(player)), `${section.name} ${number} ${player}`);
      }
    }
  });
});

describe("1. Philon base #277 Gold /50", () => {
  it("is 2026-27 Topps #277 off the checklist, sure, with the /50 golds to pick from", async () => {
    const { top, matches } = await phone(captureOf(PHILON_BASE));
    assert.equal(shown(top), "Labaron Philon Jr. · 2026-27 Topps #277");
    assert.equal(top?.sureness.number, "sure");
    assert.equal(top?.serialRun, 50);
    assert.equal(top?.cardChoices, undefined, "the # was read: nothing to pick");
    assert.ok(top?.parallelOptions.length && top.parallelOptions.every((option) => option.serialRun === 50 && /gold/i.test(option.name)), JSON.stringify(top?.parallelOptions));
    assert.ok(["", "Gold Rainbow"].includes(top?.parallel ?? ""), top?.parallel);
    assert.equal(matches.length, 1);
  });

  it("sold titles of his other cards never move it: not #22, not NL-22, on the phone or the server", async () => {
    const { matches } = await phone(captureOf(PHILON_BASE), PHILON_OTHER_TITLES);
    assert.deepEqual(matches.map((match) => match.cardNumber), ["277"]);
    const live = await server(PHILON_BASE, { saved: PHILON_OTHER_TITLES, live: PHILON_OTHER_TITLES });
    assert.deepEqual(live.result.matches.map((match) => match.cardNumber), ["277"]);
    // None of those sales is #277: nothing is priced from them.
    assert.notEqual(live.result.comp.status, "ok");
    assert.deepEqual(live.stored, []);
  });

  it("prices only from sales of #277", async () => {
    const own: SoldTitle[] = [
      { title: "2026-27 Topps Labaron Philon Jr. #277 Gold Rainbow /50 RC 76ers", price: 60, soldAt: "2026-11-27" },
      { title: "2026-27 Topps Basketball Labaron Philon Jr #277 Gold Rainbow /50 Rookie", price: 64, soldAt: "2026-11-28" },
    ];
    const live = await server(PHILON_BASE, { live: [...PHILON_OTHER_TITLES, ...own] });
    assert.equal(live.top?.cardNumber, "277");
    // Ten sales came back; only the two of #277 are counted.
    assert.equal(live.result.comp.status, "ok");
    if (live.result.comp.status === "ok") assert.equal(live.result.comp.nSales, 2);
  });
});

describe("2. Philon insert 16/99, no card # read", () => {
  it("is 2026-27 Topps with the # open and his 2026-27 Topps cards to pick from", async () => {
    const { top } = await phone(captureOf(PHILON_INSERT), PHILON_OTHER_TITLES);
    assert.equal(shown(top), "Labaron Philon Jr. · 2026-27 Topps");
    assert.equal(top?.cardNumber, "");
    assert.equal(top?.parallel, "", "no parallel off another card's sold titles");
    assert.equal(top?.serialRun, 99);
    const numbers = (top?.cardChoices ?? []).map((choice) => choice.cardNumber);
    assert.equal(numbers[0], "277", "his base card first");
    for (const number of ["NL-22", "NS-22", "RC-22", "EX-22", "TJ-22"]) assert.ok(numbers.includes(number), number);
    assert.equal(new Set(numbers).size, numbers.length);
    assert.equal(top?.cardChoices?.find((choice) => choice.cardNumber === "NL-22")?.insertName, "No Limit");
  });

  it("the pick list names each insert, and a pick reads the same scan as that card", async () => {
    const capture = captureOf(PHILON_INSERT);
    const { matches } = await phone(capture, PHILON_OTHER_TITLES);
    const pick = checklistChoices(matches);
    assert.ok(pick);
    assert.equal(pick.read, "2026-27 Topps");
    const rows = pick.cards.map((card) => matchLine(closestMatch(card)));
    assert.ok(rows.includes("2026-27 Topps #277"), rows.join(" | "));
    assert.ok(rows.includes("2026-27 Topps No Limit #NL-22"), rows.join(" | "));
    const card = pick.cards.find((item) => item.cardNumber === "NS-22")!;
    const again = await phone(withPickedCard(capture, card), PHILON_OTHER_TITLES);
    assert.equal(shown(again.top), "Labaron Philon Jr. · 2026-27 Topps New School #NS-22");
    assert.equal(again.top?.serialRun, 99);
    assert.equal(again.top?.cardChoices, undefined);
    assert.ok(!again.matches.some((match) => match.cardNumber === "NL-22"));
  });

  it("the server never searches or prices while the # is open: no NL-22 on top, no sales of another card", async () => {
    const live = await server(PHILON_INSERT, { saved: PHILON_OTHER_TITLES, live: PHILON_OTHER_TITLES });
    assert.equal(live.top?.cardNumber, "");
    assert.ok(live.top?.cardChoices?.length);
    assert.equal(live.result.comp.status, "none");
    assert.deepEqual(live.searches, [], "no sold search is spent before the card is picked");
    assert.deepEqual(live.stored, []);
  });
});

describe("3. LeBron Gold 0295/2026", () => {
  it("is 2026-27 Topps #57 Gold /2026: a run that is the year is base-only, and 1622 is never the card #", async () => {
    const { top, matches } = await phone(captureOf(LEBRON));
    assert.equal(shown(top), "LeBron James · 2026-27 Topps #57");
    assert.equal(top?.sureness.number, "sure");
    assert.ok(!matches.some((match) => match.cardNumber === "1622"));
    assert.equal(top?.serialRun, 2026);
    assert.equal(top?.serialNo, "295");
    assert.equal(top?.parallel, "Gold");
    assert.equal(top?.cardChoices, undefined, "the # is settled: nothing to pick");
  });

  it("the same with the © line read (two years of Topps products list him): the /2026 run still names the flagship base card", async () => {
    const back = [...LEBRON.back!.filter((line) => line !== "1622"), "®, TM & © 2026 The Topps Company, Inc. All rights reserved."];
    const { top } = await phone({ ...captureOf(LEBRON), backLines: back });
    assert.equal(shown(top), "LeBron James · 2026-27 Topps #57");
  });

  it("a run that is not a year never names the base card: /99 leaves his cards to pick from", async () => {
    const back = LEBRON.back!.map((line) => (line === "0295/2026" ? "16/99" : line === "1622" ? "the 24-25 season" : line));
    const { top } = await phone({ ...captureOf(LEBRON), backLines: [...back, "®, TM & © 2026 The Topps Company, Inc. All rights reserved."] });
    assert.notEqual(top?.cardNumber, "57", shown(top));
  });

  it("a bare number that is his on the checklist is the card #", async () => {
    const back = LEBRON.back!.map((line) => (line === "1622" ? "57" : line));
    const { top } = await phone({ ...captureOf(LEBRON), backLines: back });
    assert.equal(shown(top), "LeBron James · 2026-27 Topps #57");
    assert.equal(top?.sureness.number, "sure");
  });

  it("a # the back prints with No. that is not his: never his base #57 on the run alone, and never shown with no set", async () => {
    // Was "2026-27 #1622" with no set. A # with no set names no card (the Dec 11 "2026-27 #1"), so it
    // is now the one Topps set that lists him, the # open, his cards to pick (draft-pick-number.test.ts).
    const back = LEBRON.back!.map((line) => (line === "1622" ? "No. 1622" : line));
    const { top } = await phone({ ...captureOf(LEBRON), backLines: back });
    assert.equal(top?.cardNumber, "", "1622 is not his card, and the /2026 run never overrules a printed #");
    assert.equal(top?.setBrand, "Topps");
    assert.ok(top?.cardChoices?.length);
  });
});

describe("sold titles fill a card # only when the checklist agrees", () => {
  // The scan as it was live: no year or set read at all (the Topps mark missed too).
  const blind: BakeoffCase = { ...PHILON_BASE, back: ["Career", "277", "50/50", "22.0", "PTS/G"] };

  it("titles name 2026-27 Topps #22: the checklist is loaded, 22 is not his, and nothing is priced", async () => {
    const live = await server(blind, { live: PHILON_OTHER_TITLES });
    assert.ok(!live.result.matches.some((match) => match.cardNumber === "22"), live.result.matches.map(shown).join(" | "));
    assert.equal(live.top?.cardNumber, "", shown(live.top));
    assert.notEqual(live.result.comp.status, "ok");
    assert.deepEqual(live.stored, []);
  });

  it("the phone does the same with saved titles", async () => {
    const { top, loads } = await phone(captureOf(blind), PHILON_OTHER_TITLES);
    assert.deepEqual(loads, ["2026-27 Topps"]);
    assert.equal(top?.cardNumber, "", shown(top));
    assert.ok(top?.cardChoices?.length);
  });

  it("with no checklist to ask, sold titles still name the card as before", async () => {
    const live = await server(blind, { live: PHILON_OTHER_TITLES, checklists: false });
    assert.ok(live.result.matches.length > 0);
    assert.ok(live.top?.cardNumber, "unchanged where the store has no file to check against");
  });
});
