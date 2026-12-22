import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatVisit, liveTrusted, openVisit, parseVisit, sinceVisit, visitDayName, visitKey } from "./since-visit";
import type { RecapDay } from "./week-recap";

const day = (cardId: string, date: string, median: number | null, partial: Partial<RecapDay> = {}): RecapDay => ({
  cardId,
  date,
  median,
  nSales: 4,
  selfReported: false,
  status: "ok",
  held: true,
  ...partial,
});
const when = { base: "2026-12-19", today: "2026-12-22" };

describe("remembering the last visit", () => {
  it("compares with nothing on a first visit, then with the last day it was opened", () => {
    const first = openVisit(null, "2026-12-19");
    assert.deepEqual(first, { day: "2026-12-19", base: null });
    const next = openVisit(first, "2026-12-22");
    assert.deepEqual(next, { day: "2026-12-22", base: "2026-12-19" });
    assert.deepEqual(openVisit(next, "2026-12-22"), next, "opening it again today keeps the same answer");
  });

  it("starts over when the clock went backwards or storage is junk", () => {
    assert.deepEqual(openVisit({ day: "2027-01-01", base: "2026-12-01" }, "2026-12-22"), { day: "2026-12-22", base: null });
    for (const junk of [null, "", "soon", "2026-1-1|x"]) assert.equal(parseVisit(junk), null, String(junk));
    assert.deepEqual(parseVisit("2026-12-22|nope"), { day: "2026-12-22", base: null });
  });

  it("round-trips two dates and nothing else, per account", () => {
    const record = { day: "2026-12-22", base: "2026-12-19" };
    assert.equal(formatVisit(record), "2026-12-22|2026-12-19");
    assert.deepEqual(parseVisit(formatVisit(record)), record);
    assert.notEqual(visitKey("a"), visitKey("b"));
  });

  it("names the day the way people say it", () => {
    assert.equal(visitDayName("2026-12-21", "2026-12-22"), "yesterday");
    assert.equal(visitDayName("2026-12-19", "2026-12-22"), "Saturday");
    assert.equal(visitDayName("2026-12-16", "2026-12-22"), "Wednesday");
    assert.equal(visitDayName("2026-12-15", "2026-12-22"), "Dec 15", "a week ago today would read as today");
    assert.equal(visitDayName("2026-12-30", "2027-01-10"), "Dec 30, 2026");
  });
});

describe("what moved since the last visit", () => {
  it("adds up only cards priced both then and now, biggest change first", () => {
    const got = sinceVisit(
      [day("a", "2026-12-19", 44), day("b", "2026-12-19", 10), day("c", "2026-12-19", 20)],
      new Map([["a", 48], ["b", 9.5], ["c", 20], ["new", 500]]),
      when,
    );
    assert.equal(got?.since, "Saturday");
    assert.equal(got?.delta, 3.5, "a card added since is never a gain");
    assert.equal(got?.compared, 3);
    assert.deepEqual(got?.moves.map((move) => [move.cardId, move.delta]), [["a", 4], ["b", -0.5]]);
  });

  it("uses the last save at or before that day, up to 2 days back, never one after it", () => {
    const live = new Map([["a", 50]]);
    assert.equal(sinceVisit([day("a", "2026-12-17", 40), day("a", "2026-12-18", 45), day("a", "2026-12-20", 49)], live, when)?.delta, 5);
    assert.equal(sinceVisit([day("a", "2026-12-16", 40)], live, when), null);
  });

  it("leaves out prices the weekly recap would not trust", () => {
    const live = new Map([["a", 50]]);
    for (const bad of [{ nSales: 1 }, { nSales: null }, { selfReported: true }, { status: "stale" }, { held: false }, { median: 0.4 }, { median: null }]) {
      assert.equal(sinceVisit([day("a", "2026-12-19", 40, bad)], live, when), null, JSON.stringify(bad));
    }
  });

  it("holds today's price to the same rules", () => {
    const ok = { status: "ok" as const, median: 50, low: 40, high: 60, nSales: 3, matchedAt: null };
    assert.equal(liveTrusted(50, ok), 50);
    assert.equal(liveTrusted(null, ok), null);
    assert.equal(liveTrusted(50, { ...ok, nSales: 1 }), null);
    assert.equal(liveTrusted(50, { ...ok, status: "stale" }), null);
    assert.equal(liveTrusted(50, { ...ok, sales: [{ price: 50, source: "self" }] }), null);
    assert.equal(liveTrusted(50, undefined), null);
  });

  it("ignores a difference under a cent, and reports a quiet stretch as compared with no moves", () => {
    const got = sinceVisit([day("a", "2026-12-19", 44.001)], new Map([["a", 44]]), when);
    assert.deepEqual([got?.moves.length, got?.delta, got?.compared], [0, 0, 1]);
  });
});
