import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SportsCard } from "@/lib/types";
import { cardStamp, checkedSinceEdit, openVisit, parseVisit, pricesToSave, sinceVisit, trustedCents, visitDayName, visitKey, type LivePrice, type Look } from "./since-visit";

const T = Date.parse("2026-12-19T15:00:00Z");
const look = (day: string, prices: Look["prices"] = {}, at = T): Look => ({ day, at, prices });
const live = (rows: Record<string, [number, string?, boolean?]>) =>
  new Map<string, LivePrice>(Object.entries(rows).map(([id, [cents, stamp = "s", fresh = true]]) => [id, { cents, stamp, fresh }]));
const TODAY = "2026-12-22";

describe("remembering the last look", () => {
  it("compares with nothing the first time, then with the last look before today, all day", () => {
    const first = openVisit(null, look("2026-12-19", { a: [4400, "s"] }));
    assert.equal(first.base, null);
    const next = openVisit(first, look(TODAY, { a: [4800, "s"] }));
    assert.deepEqual(next.base, look("2026-12-19", { a: [4400, "s"] }));
    const again = openVisit(next, look(TODAY, { a: [4900, "s"] }));
    assert.deepEqual(again.base, next.base, "opening it again today keeps the same answer");
    assert.deepEqual(openVisit(again, look("2026-12-23")).base?.prices, { a: [4900, "s"] }, "tomorrow compares with today's last look");
  });

  it("starts over when the clock went backwards or storage is junk", () => {
    assert.equal(openVisit({ ...look("2027-01-01"), base: look("2026-12-01") }, look(TODAY)).base, null);
    for (const junk of [null, "", "soon", "{}", "[]", '{"day":"x","at":1,"prices":{}}', "2026-12-22|2026-12-19"]) assert.equal(parseVisit(junk), null, String(junk));
    const messy = parseVisit(JSON.stringify({ day: TODAY, at: T, prices: { a: [4400, "s"], b: ["x"], c: [-1, "s"] }, base: 4 }));
    assert.deepEqual(messy, { ...look(TODAY, { a: [4400, "s"] }), base: null });
  });

  it("is kept per account", () => {
    assert.notEqual(visitKey("a"), visitKey("b"));
  });

  it("names the day the way people say it", () => {
    assert.equal(visitDayName("2026-12-21", TODAY), "yesterday");
    assert.equal(visitDayName("2026-12-19", TODAY), "Saturday");
    assert.equal(visitDayName("2026-12-15", TODAY), "Dec 15", "a week ago today would read as today");
    assert.equal(visitDayName("2026-12-30", "2027-01-10"), "Dec 30, 2026");
  });
});

describe("what moved since then", () => {
  const base = look("2026-12-19", { a: [4400, "s"], b: [1000, "s"], c: [2000, "s"] });

  it("lists moves by dollars, and a card added since is never a gain", () => {
    const got = sinceVisit(base, live({ b: [950], a: [4800], c: [2000], fresh: [50000] }), TODAY);
    assert.equal(got?.since, "Saturday");
    assert.deepEqual(got?.moves.map((move) => [move.cardId, move.from, move.to, move.delta]), [["a", 44, 48, 4], ["b", 10, 9.5, -0.5]]);
  });

  it("never calls an edited card a price move", () => {
    assert.equal(sinceVisit(base, live({ a: [40000, "psa10"] }), TODAY), null);
  });

  it("an edit that still shows the old card's price is never remembered as the new card, so its next price is no gain", () => {
    const saved = { a: [4400, "raw"] } as const;
    // Edited to PSA 10: Collection still shows $44 until the new lookup lands.
    const during = pricesToSave(live({ a: [4400, "psa10", false] }), saved);
    assert.deepEqual(during, saved);
    assert.equal(sinceVisit(look("2026-12-21", during), live({ a: [40000, "psa10"] }), TODAY), null, "next day, at $400");
    // Once looked up as the new card, it is remembered as that.
    assert.deepEqual(pricesToSave(live({ a: [40000, "psa10"] }), during), { a: [40000, "psa10"] });
  });

  it("an edit undone minutes later is no move: not on screen, and not the next day", () => {
    const yesterday = look("2026-12-21", { a: [4400, "raw"] });
    // raw to PSA 10, priced at $400, then back to raw: $400 is still showing.
    const undone = live({ a: [40000, "raw", false] });
    assert.equal(sinceVisit(yesterday, undone, TODAY), null);
    const saved = pricesToSave(undone, yesterday.prices);
    assert.deepEqual(saved, yesterday.prices);
    assert.deepEqual(pricesToSave(undone, saved), yesterday.prices, "however many times it is opened meanwhile");
    assert.deepEqual(sinceVisit(look(TODAY, saved), live({ a: [4400, "raw"] }), "2026-12-23")?.moves, []);
  });

  it("a failed lookup after a corrected name is no gain when the right price lands", () => {
    // The old price was kept, and the failed lookup counted as a check.
    const saved = pricesToSave(live({ a: [4400, "fixed-name"] }), { a: [4400, "wrong-name"] });
    assert.deepEqual(saved, { a: [4400, "wrong-name"] });
    assert.equal(sinceVisit(look("2026-12-21", saved), live({ a: [40000, "fixed-name"] }), TODAY), null);
  });

  it("a new card waits for its own lookup", () => {
    assert.deepEqual(pricesToSave(live({ a: [4400, "s", false], b: [900, "s"] }), { b: [1000, "s"] }), { b: [900, "s"] });
    assert.equal(checkedSinceEdit("2026-12-20T00:00:00Z", "2026-12-19T00:00:00Z"), true);
    assert.equal(checkedSinceEdit("2026-12-18T00:00:00Z", "2026-12-19T00:00:00Z"), false);
    assert.equal(checkedSinceEdit(null, "2026-12-19T00:00:00Z"), false);
    assert.equal(checkedSinceEdit("2026-12-20T00:00:00Z", ""), true);
  });

  it("says which cards show the same price as then", () => {
    assert.deepEqual(sinceVisit(base, live({ a: [4400], b: [1000, "edited"] }), TODAY), { since: "Saturday", moves: [], held: ["a"] });
  });

  it("has nothing to say on a first visit", () => {
    assert.equal(sinceVisit(null, live({ a: [4800] }), TODAY), null);
  });

  it("holds the price on screen to the weekly recap's rules", () => {
    const ok = { status: "ok" as const, median: 50, low: 40, high: 60, nSales: 3, matchedAt: null };
    assert.equal(trustedCents(50.255, ok), 5026);
    for (const [shown, value] of [
      [null, ok],
      [0.5, ok],
      [50, { ...ok, nSales: 1 }],
      [50, { ...ok, status: "stale" as const }],
      [50, { ...ok, sales: [{ price: 50, source: "self" }] }],
      [50, undefined],
    ] as const) assert.equal(trustedCents(shown, value as never), null);
  });
});

describe("which card a price was for", () => {
  const card = { playerName: "Jordan Love", year: 2020, yearLabel: "", setBrand: "Prizm", cardNumber: "302", noNumber: false, parallel: "Base", serialRun: null, isAuto: false, isRelic: false, conditionType: "raw", grade: "Raw", gradeQualifier: "", sport: "Football" } as unknown as SportsCard;

  it("changes with any detail that changes the price, and not with the rest", () => {
    const stamp = cardStamp(card);
    for (const edit of [{ conditionType: "graded", grade: "PSA 10" }, { parallel: "Silver" }, { cardNumber: "303" }, { setBrand: "Optic" }, { serialRun: 99 }, { isAuto: true }]) {
      assert.notEqual(cardStamp({ ...card, ...edit } as SportsCard), stamp, JSON.stringify(edit));
    }
    for (const edit of [{ notes: "hi" }, { purchasePrice: 5 }, { isPublic: true }, { photoDataUrl: "x" }, { category: "pc" }]) {
      assert.equal(cardStamp({ ...card, ...edit } as SportsCard), stamp, JSON.stringify(edit));
    }
  });
});
