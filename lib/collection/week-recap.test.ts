import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { RECAP_READ_DAYS, recapCutoff, recapReadFrom, weekRecap, type RecapDay } from "./week-recap";

const END = "2026-11-28";
const START = "2026-11-21";

function day(cardId: string, date: string, median: number | null, partial: Partial<RecapDay> = {}): RecapDay {
  return { cardId, date, median, nSales: 5, selfReported: false, status: "ok", held: true, ...partial };
}

/** One card on the two days the week compares. */
function pair(cardId: string, from: number, to: number, partial: Partial<RecapDay> = {}): RecapDay[] {
  return [day(cardId, START, from, partial), day(cardId, END, to, partial)];
}

describe("weekRecap", () => {
  it("adds up the week's change over cards priced on both days", () => {
    const recap = weekRecap([...pair("a", 100, 130), ...pair("b", 50, 45), ...pair("c", 20, 20)], END);
    assert.ok(recap);
    assert.equal(recap.startDate, START);
    assert.equal(recap.endDate, END);
    assert.equal(recap.delta, 25);
    assert.equal(recap.base, 170);
    assert.equal(recap.up, 1);
    assert.equal(recap.down, 1);
    assert.equal(recap.cards, 3);
    assert.equal(recap.priced, 3);
    assert.ok(Math.abs((recap.pct as number) - (25 / 170) * 100) < 1e-9);
    assert.deepEqual(recap.topUp, { cardId: "a", from: 100, to: 130, delta: 30, pct: 30 });
    assert.deepEqual(recap.topDown, { cardId: "b", from: 50, to: 45, delta: -5, pct: -10 });
  });

  it("never counts a change from fewer than 2 sales, on either day", () => {
    const rows = [
      ...pair("solid", 100, 110),
      day("thin-now", START, 100),
      day("thin-now", END, 200, { nSales: 1 }),
      day("thin-then", START, 100, { nSales: 1 }),
      day("thin-then", END, 200),
      day("unknown", START, 100, { nSales: null }),
      day("unknown", END, 200),
    ];
    const recap = weekRecap(rows, END);
    assert.ok(recap);
    assert.equal(recap.delta, 10);
    assert.equal(recap.priced, 1);
    assert.deepEqual(recap.moves.map((move) => move.cardId), ["solid"]);
  });

  it("leaves out self-reported sales, unmatched values, sold cards and bases under $1", () => {
    const rows = [
      ...pair("self", 100, 200, { selfReported: true }),
      ...pair("unmatched", 100, 200, { status: "low_confidence" }),
      day("sold", START, 100),
      day("sold", END, 200, { held: false }),
      ...pair("penny", 0.5, 5),
      ...pair("ok", 10, 12),
    ];
    const recap = weekRecap(rows, END);
    assert.ok(recap);
    assert.deepEqual(recap.moves.map((move) => move.cardId), ["ok"]);
    // The sold card is not in the collection any more.
    assert.equal(recap.cards, 4);
  });

  it("a card added this week is a baseline, never a gain", () => {
    const recap = weekRecap([...pair("old", 40, 40), day("new", END, 500)], END);
    assert.ok(recap);
    assert.equal(recap.delta, 0);
    assert.equal(recap.cards, 2);
    assert.equal(recap.topUp, null);
    assert.equal(recap.topDown, null);
  });

  it("works with one card", () => {
    const recap = weekRecap(pair("only", 20, 25), END);
    assert.ok(recap);
    assert.equal(recap.delta, 5);
    assert.equal(recap.topUp?.cardId, "only");
    assert.equal(recap.topDown, null);
  });

  it("ranks 50 cards and keeps the biggest mover each way", () => {
    const rows: RecapDay[] = [];
    for (let i = 1; i <= 50; i += 1) rows.push(...pair(`card-${i}`, 100, i % 2 ? 100 + i : 100 - i));
    const recap = weekRecap(rows, END);
    assert.ok(recap);
    assert.equal(recap.up, 25);
    assert.equal(recap.down, 25);
    assert.equal(recap.topUp?.cardId, "card-49");
    assert.equal(recap.topDown?.cardId, "card-50");
    assert.equal(recap.moves.length, 50);
  });

  it("ends on the newest saved day up to the cutoff, and ignores a day after it", () => {
    const rows = [...pair("a", 100, 110), day("a", "2026-11-29", 999)];
    assert.equal(weekRecap(rows, END)?.delta, 10);
  });

  it("uses a day up to 2 older when a nightly save was missed", () => {
    const rows = [day("a", "2026-11-19", 100), day("a", "2026-11-27", 120)];
    const recap = weekRecap(rows, END);
    assert.ok(recap);
    assert.equal(recap.endDate, "2026-11-27");
    assert.equal(recap.startDate, "2026-11-19");
    assert.equal(recap.delta, 20);
  });

  it("is null without a day to end on or a day a week before it", () => {
    assert.equal(weekRecap([], END), null);
    assert.equal(weekRecap([day("a", END, 100)], END), null);
    assert.equal(weekRecap([day("a", "2026-11-25", 100), day("a", END, 120)], END), null);
    assert.equal(weekRecap([day("a", START, 100), day("a", "2026-11-24", 120)], END), null);
  });

  it("reads back far enough for the oldest day it may use", () => {
    assert.equal(recapCutoff("2026-11-29"), END);
    assert.equal(recapReadFrom(END), "2026-11-17");
    assert.equal(RECAP_READ_DAYS, 11);
  });
});
