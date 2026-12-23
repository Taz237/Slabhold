import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { heat, ownerLine, percents, pickPairs, recapLine, resultLine, runOrder, shiftDay, sideFigure, streakOf, tapeRows, timeLeft, toFaceCard, weekOf, type FaceCard, type Matchup } from "./game";

export function face(n: number, owner = n, extra: Partial<FaceCard> = {}): FaceCard {
  return { id: `card-${n}`, href: `/u/p${owner}/cards/${n}`, player: `Player ${n}`, yearLabel: "2024", setName: "Prizm", cardNumber: String(n), parallel: "Base", serialRun: null, isRookie: false, isAuto: false, isRelic: false, grade: "", accent: "#888888", imageUrl: "x.jpg", owner: { id: `owner-${owner}`, username: `p${owner}` }, ...extra };
}

describe("face-off: the day's pairs", () => {
  const cards = Array.from({ length: 40 }, (_, n) => face(n, n % 8, { serialRun: n % 4 === 0 ? 10 : null, isAuto: n % 4 === 0 }));

  it("five pairs, ten different cards, never one collector against themselves", () => {
    for (let n = 0; n < 200; n += 1) {
      const pairs = pickPairs(cards, shiftDay("2026-01-01", n), new Set());
      assert.equal(pairs.length, 5);
      assert.equal(new Set(pairs.flat().map((card) => card.id)).size, 10);
      const owners = new Map<string, number>();
      for (const [a, b] of pairs) {
        assert.notEqual(a.owner.id, b.owner.id);
        assert.equal(heat(a), heat(b), "same level");
        for (const card of [a, b]) owners.set(card.owner.id, (owners.get(card.owner.id) ?? 0) + 1);
      }
      assert.ok(Math.max(...owners.values()) <= 2);
      const heats = pairs.map(([a, b]) => heat(a) + heat(b));
      assert.deepEqual(heats, [...heats].sort((x, y) => x - y), "the biggest pair is last");
    }
  });

  it("is the same all day and different the next", () => {
    const ids = (day: string) => pickPairs(cards, day, new Set()).flat().map((card) => card.id).join();
    assert.equal(ids("2026-12-23"), ids("2026-12-23"));
    assert.notEqual(ids("2026-12-23"), ids("2026-12-24"));
  });

  it("rests cards that just played, but plays them again rather than run short", () => {
    const resting = new Set(cards.slice(0, 20).map((card) => card.id));
    assert.ok(pickPairs(cards, "2026-12-23", resting).flat().every((card) => !resting.has(card.id)));
    assert.equal(pickPairs(cards.slice(0, 20), "2026-12-23", resting).length, 5);
  });

  it("makes what it can from a tiny pool, and nothing from one collector", () => {
    assert.equal(pickPairs([face(1), face(2), face(3)], "2026-12-23", new Set()).length, 1);
    assert.equal(pickPairs([face(1, 1), face(2, 1), face(3, 1)], "2026-12-23", new Set()).length, 0);
    assert.deepEqual(pickPairs([], "2026-12-23", new Set()), []);
  });
});

describe("face-off: honest results", () => {
  it("counts under five votes, percents from five, always adding to 100", () => {
    assert.equal(sideFigure({ a: 3, b: 1 }, "a"), "3");
    assert.equal(sideFigure({ a: 4, b: 1 }, "a"), "80%");
    for (let a = 0; a <= 30; a += 1) for (let b = 0; b <= 30; b += 1) {
      const split = percents({ a, b });
      assert.equal(split.a + split.b, 100);
    }
  });

  it("never says collectors agree when nobody else voted", () => {
    assert.equal(resultLine({ a: 1, b: 0 }, "a"), "First pick in. Now see who agrees");
    assert.equal(resultLine({ a: 1, b: 1 }, "a"), "Split so far, one each");
    assert.equal(resultLine({ a: 3, b: 1 }, "b"), "You're on your own so far");
    assert.equal(resultLine({ a: 3, b: 1 }, "a"), "3 of 4 picked this one");
    assert.equal(resultLine({ a: 5, b: 5 }, "a"), "Dead even");
    assert.equal(resultLine({ a: 9, b: 1 }, "b"), "Bold pick. Few went with that one");
    assert.equal(resultLine({ a: 26, b: 74 }, "a"), "The crowd went the other way");
    assert.equal(resultLine({ a: 45, b: 55 }, "a"), "Close, but the crowd went the other way");
    assert.equal(resultLine({ a: 101, b: 100 }, "a"), "You're ahead by a hair");
    assert.equal(resultLine({ a: 4, b: 1 }, "a"), "Most picks are with you");
    assert.equal(ownerLine({ a: 0, b: 0 }, "a"), "Your card is up. No picks yet");
    assert.equal(ownerLine({ a: 1, b: 3 }, "a"), "Your card is up. It's behind, 1 of 4");
  });

  it("the recap counts only pairs somebody else voted on", () => {
    const pair = (mine: "a" | "b" | null, a: number, b: number): Matchup => ({ id: `${mine}${a}${b}`, slot: 1, a: face(1), b: face(2), mine, owned: null, votes: { a, b } });
    assert.equal(recapLine([pair("a", 1, 0)]), "You're first in today");
    assert.equal(recapLine([pair("a", 3, 1), pair("b", 3, 1), pair("a", 1, 0)]), "You're with the crowd on 1 of 2");
    assert.equal(recapLine([pair("a", 3, 1), pair("a", 2, 1)]), "You called every one so far");
    assert.equal(recapLine([pair("a", 2, 2), pair("b", 3, 3)]), "All tied up so far");
    assert.equal(recapLine([pair("a", 2, 2), pair("b", 3, 1)]), "You're with the crowd on 0 of 1");
    assert.equal(recapLine([pair(null, 3, 1)]), "That's today's five");
  });
});

describe("face-off: streaks, the tape and the clock", () => {
  it("a streak survives until today ends, and a missed day ends it", () => {
    assert.equal(streakOf(["2026-12-22", "2026-12-21"], "2026-12-23"), 2);
    assert.equal(streakOf(["2026-12-23", "2026-12-22", "2026-12-20"], "2026-12-23"), 2);
    assert.equal(streakOf(["2026-12-21"], "2026-12-23"), 0);
    assert.equal(streakOf(["2027-01-01", "2026-12-31"], "2027-01-01"), 2);
    assert.deepEqual(weekOf(["2026-12-23"], "2026-12-23").map((day) => day.letter + (day.played ? "*" : "")).join(""), "TFSSMTW*");
  });

  it("the tape skips lines neither card has", () => {
    assert.deepEqual(tapeRows(face(1, 1, { serialRun: 25 }), face(2)), [{ label: "Year", a: "2024", b: "2024" }, { label: "Print run", a: "/25", b: "" }]);
    assert.equal(tapeRows(face(1, 1, { serialRun: 1, grade: "PSA 10", isAuto: true }), face(2)).length, 3);
  });

  it("the clock never goes below zero", () => {
    assert.equal(timeLeft("2026-12-24T05:00:00Z", Date.parse("2026-12-23T22:48:00Z")), "6h 12m");
    assert.equal(timeLeft("2026-12-24T05:00:00Z", Date.parse("2026-12-24T06:00:00Z")), "0m");
  });

  it("Winner stays deals eleven different cards and no photo means no stage", () => {
    const run = runOrder(Array.from({ length: 30 }, (_, n) => face(n, n, { player: `P${n % 3}` })), "seed");
    assert.equal(new Set(run.map((card) => card.id)).size, 11);
    assert.ok(run.every((card, index) => index === 0 || card.player !== run[index - 1].player));
    assert.equal(toFaceCard({ ...face(1), imageUrl: null } as never), null);
  });
});
