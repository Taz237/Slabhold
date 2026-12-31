import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createHeartLedger } from "./heart-ledger";

type Heart = { liked: boolean; count: number };
const OFF: Heart = { liked: false, count: 4 };
const save = (heart: Heart) => () => heart;

describe("hearts with saves on the way", () => {
  it("one tap that fails goes back to what was saved", () => {
    const hearts = createHeartLedger<Heart>();
    hearts.tap("p1", OFF);
    assert.equal(hearts.waiting("p1"), true);
    assert.deepEqual(hearts.answer("p1", null), OFF);
    assert.equal(hearts.waiting("p1"), false);
  });

  it("like then unlike, both failed: the heart ends off, not on", () => {
    const hearts = createHeartLedger<Heart>();
    hearts.tap("p1", OFF);
    // The second tap sees the heart already on. That was never saved.
    hearts.tap("p1", { liked: true, count: 5 });
    assert.equal(hearts.answer("p1", null), null, "the later tap decides");
    assert.deepEqual(hearts.answer("p1", null), OFF);
  });

  it("like saved, unlike failed: the heart ends on, with the server's count", () => {
    const hearts = createHeartLedger<Heart>();
    hearts.tap("p1", OFF);
    hearts.tap("p1", { liked: true, count: 5 });
    assert.equal(hearts.answer("p1", save({ liked: true, count: 9 })), null);
    assert.deepEqual(hearts.answer("p1", null), { liked: true, count: 9 });
  });

  it("like failed, unlike saved: off", () => {
    const hearts = createHeartLedger<Heart>();
    hearts.tap("p1", OFF);
    hearts.tap("p1", { liked: true, count: 5 });
    hearts.answer("p1", null);
    assert.deepEqual(hearts.answer("p1", save(OFF)), OFF);
  });

  it("keeps each heart apart, and starts clean once everything is answered", () => {
    const hearts = createHeartLedger<Heart>();
    hearts.tap("p1", OFF);
    hearts.tap("p2", { liked: true, count: 1 });
    assert.deepEqual(hearts.answer("p2", null), { liked: true, count: 1 });
    assert.equal(hearts.waiting("p1"), true);
    hearts.answer("p1", save({ liked: true, count: 5 }));
    hearts.tap("p1", { liked: true, count: 5 });
    assert.deepEqual(hearts.answer("p1", null), { liked: true, count: 5 });
    assert.equal(hearts.answer("nothing", null), null);
  });
});
