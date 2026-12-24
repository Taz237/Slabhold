import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { FaceCard, Side, Votes } from "./game";
import { callsOf, cardOfTheDay, ownWin, pairLine, parseDay, resultsHeadline, resultsPath, resultsTeaser, weekday, winnerOf, type DayResults, type ResultPair } from "./results";

const card = (n: number) => ({ id: `c${n}`, player: `Player ${n}`, href: `/c${n}`, imageUrl: "x.jpg" }) as unknown as FaceCard;
const pair = (slot: number, votes: Votes, extra: { mine?: Side; owned?: Side } = {}): ResultPair => ({ id: `m${slot}`, slot, a: card(slot * 2 - 1), b: card(slot * 2), votes, mine: extra.mine ?? null, owned: extra.owned ?? null });
const day = (...matchups: ResultPair[]): DayResults => ({ day: "2026-12-23", latest: true, viewerId: "v", matchups });

describe("Face-off results", () => {
  it("a pair counts from three picks, and a tie has no winner", () => {
    assert.equal(winnerOf({ a: 2, b: 0 }), null);
    assert.equal(winnerOf({ a: 2, b: 1 }), "a");
    assert.equal(winnerOf({ a: 2, b: 2 }), null);
    assert.equal(winnerOf({ a: 1, b: 4 }), "b");
  });

  it("calls count only pairs that counted, the same as the Players board", () => {
    const pairs = [pair(1, { a: 3, b: 1 }, { mine: "a" }), pair(2, { a: 3, b: 1 }, { mine: "b" }), pair(3, { a: 1, b: 0 }, { mine: "a" }), pair(4, { a: 2, b: 2 }, { mine: "a" }), pair(5, { a: 9, b: 0 })];
    assert.deepEqual(callsOf(pairs), { called: 1, counted: 2 });
  });

  it("the card of the day took the most votes, and by more when it's level", () => {
    const top = cardOfTheDay([pair(1, { a: 5, b: 4 }), pair(2, { a: 1, b: 5 }), pair(3, { a: 2, b: 0 })]);
    assert.equal(top?.pair[top.side].player, "Player 4");
    assert.equal(cardOfTheDay([pair(1, { a: 1, b: 1 })]), null);
  });

  it("leads with your card when it won, never when it lost", () => {
    const won = day(pair(1, { a: 8, b: 3 }, { owned: "a" }), pair(2, { a: 3, b: 0 }, { mine: "a" }));
    assert.deepEqual(resultsHeadline(won), { title: "Your Player 1 won", detail: "8 of 11 picks. You called it" });
    const lost = day(pair(1, { a: 3, b: 8 }, { owned: "a" }));
    assert.equal(ownWin(lost.matchups), null);
    assert.deepEqual(resultsHeadline(lost), { title: "Wednesday's results", detail: "December 23" });
  });

  it("says how many you called", () => {
    const three = { a: 3, b: 0 };
    assert.equal(resultsHeadline(day(pair(1, three, { mine: "a" }), pair(2, three, { mine: "b" }))).title, "You called 1 of 2");
    assert.equal(resultsHeadline(day(pair(1, three, { mine: "a" }), pair(2, three, { mine: "a" }))).title, "You called both");
    assert.equal(resultsHeadline(day(pair(1, three, { mine: "b" }), pair(2, three, { mine: "b" }))).title, "The crowd fooled you");
  });

  it("says what happened to each pair", () => {
    assert.deepEqual(pairLine(pair(1, { a: 3, b: 1 }, { mine: "a" })), { winner: "Player 1", result: "won", mine: "You called it" });
    assert.deepEqual(pairLine(pair(1, { a: 3, b: 1 }, { mine: "b" })), { winner: "Player 1", result: "won", mine: "You went the other way" });
    assert.deepEqual(pairLine(pair(1, { a: 1, b: 0 }, { mine: "a" })), { winner: "", result: "Too few picks to call", mine: "You picked Player 1" });
    assert.deepEqual(pairLine(pair(1, { a: 0, b: 0 }, { owned: "b" })), { winner: "", result: "No picks", mine: "Your card" });
    assert.deepEqual(pairLine(pair(1, { a: 2, b: 2 })), { winner: "", result: "Dead even", mine: "" });
  });

  it("points at the results only when a pair counted, with the winner first", () => {
    assert.equal(resultsTeaser(day(pair(1, { a: 1, b: 1 })), "2026-12-24"), null);
    const plain = resultsTeaser(day(pair(1, { a: 1, b: 4 })), "2026-12-24");
    assert.deepEqual([plain?.title, plain?.detail, plain?.art.map((item) => item.player)], ["Yesterday's results are in", "Player 2 took the day", ["Player 2", "Player 1"]]);
    const mine = resultsTeaser(day(pair(1, { a: 1, b: 4 }, { owned: "b" })), "2026-12-24");
    assert.deepEqual([mine?.title, mine?.detail], ["Your Player 2 won", "4 of 5 picks yesterday"]);
  });

  it("just past midnight the last finished day isn't yesterday, so it goes by its name", () => {
    const late = resultsTeaser(day(pair(1, { a: 1, b: 4 }, { mine: "b" })), "2026-12-25");
    assert.deepEqual([late?.title, late?.detail], ["You called it", "Wednesday's results are in"]);
    assert.equal(resultsTeaser(day(pair(1, { a: 1, b: 4 }, { owned: "b" })), "2026-12-25")?.detail, "4 of 5 picks on Wednesday");
  });

  it("takes real days only", () => {
    assert.equal(parseDay("2026-12-23"), "2026-12-23");
    for (const bad of ["2026-13-01", "2026-02-30", "yesterday", "2026-12-23x", undefined, "../x"]) assert.equal(parseDay(bad), null, String(bad));
    assert.equal(resultsPath("2026-12-23"), "/face-off/results/2026-12-23");
    assert.equal(weekday("2026-12-23"), "Wednesday");
  });
});
