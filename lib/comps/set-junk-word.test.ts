import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { titleLooksExcluded } from "./match";

describe("the set junk word (fix 9)", () => {
  it("keeps a single card whose title says base set", () => {
    assert.equal(titleLooksExcluded("2023 Prizm #12 base set PSA 10"), false);
    assert.equal(titleLooksExcluded("2023 Prizm Wembanyama #136 from the base set"), false);
    assert.equal(titleLooksExcluded("2023 Prizm Wembanyama #136 Set Break"), false);
  });

  it("still rejects complete sets, team sets and set of", () => {
    assert.equal(titleLooksExcluded("2023 Prizm complete set"), true);
    assert.equal(titleLooksExcluded("Giants team set"), true);
    assert.equal(titleLooksExcluded("set of 3"), true);
  });

  it("matches the phrases in any case and only as whole phrases", () => {
    assert.equal(titleLooksExcluded("2023 PRIZM COMPLETE SET"), true);
    assert.equal(titleLooksExcluded("Giants Team  Set"), true);
    assert.equal(titleLooksExcluded("Wembanyama Rookie SET OF 2"), true);
    assert.equal(titleLooksExcluded("2023 Prizm Wembanyama #136 Sunset"), false);
    assert.equal(titleLooksExcluded("2023 Prizm Wembanyama #136 offset"), false);
    assert.equal(titleLooksExcluded("2023 Prizm Wembanyama #136 teamset"), false);
  });

  it("other junk words still reject a title", () => {
    assert.equal(titleLooksExcluded("2023 Prizm base set lot"), true);
  });
});
