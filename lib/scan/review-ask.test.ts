import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ScanCompResult, SoldsState } from "./comp";
import { PREVIEW_SOLDS, PREVIEW_SOLDS_LOOKING, PREVIEW_SOLDS_NONE } from "./preview-fixtures";
import { showsRealSolds } from "./review-ask";

const done = (comp: ScanCompResult): SoldsState => ({ status: "done", comp, query: null });

describe("showsRealSolds: when the scan result sheet may ask for a review", () => {
  it("is true once the sheet holds real sold prices", () => {
    assert.equal(showsRealSolds(PREVIEW_SOLDS), true);
  });

  it("is false while looking, with no sales, and for every state that shows no price", () => {
    assert.equal(showsRealSolds(undefined), false);
    assert.equal(showsRealSolds(PREVIEW_SOLDS_LOOKING), false);
    assert.equal(showsRealSolds(PREVIEW_SOLDS_NONE), false);
    assert.equal(showsRealSolds(done({ status: "none", searched: true })), false);
    assert.equal(showsRealSolds(done({ status: "unavailable" })), false);
    assert.equal(showsRealSolds(done({ status: "version" })), false);
    assert.equal(
      showsRealSolds(done({ status: "ok", sales: [], nSales: 0, medianCents: null, lowCents: null, highCents: null, trend: null, asOf: null, source: "live" })),
      false,
    );
  });
});
