import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { sportKind } from "./sport-object";

describe("the object that stands for a sport", () => {
  it("knows the five big ones, and never shows a football for soccer", () => {
    assert.equal(sportKind("Football"), "football");
    assert.equal(sportKind("Basketball"), "basketball");
    assert.equal(sportKind("WNBA"), "basketball");
    assert.equal(sportKind("Baseball"), "baseball");
    assert.equal(sportKind("Hockey"), "hockey");
    assert.equal(sportKind("Soccer"), "soccer");
    assert.equal(sportKind("Fútbol"), "soccer");
  });

  it("uses a fan of cards for everything else", () => {
    for (const sport of ["Golf", "Racing", "Other", ""]) assert.equal(sportKind(sport), "cards", sport);
  });
});
