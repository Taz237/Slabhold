import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { peekScan, readScanMatch, saveScan, saveScanMissFinish, takeScanMissFinish } from "@/lib/capture";
import { newScanId } from "@/lib/scan/handoff";
import { hitHandoff } from "./hit-handoff";
import { stageHit } from "./stage";

const card = {
  id: "c", ownerId: "o", owner: { username: "o", displayName: "O" }, playerName: "Test Player", sport: "Basketball", yearLabel: "2024-25", setBrand: "Test Set", cardNumber: "12",
  parallel: "Gold", serialRun: 10, isRookie: false, isAuto: false, isRelic: false, grade: "", gradeQualifier: "", imageUrl: null,
};
const had = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");

describe("handing a hit to Add card", () => {
  beforeEach(() => {
    const kept = new Map<string, string>();
    Object.defineProperty(globalThis, "sessionStorage", {
      configurable: true,
      value: {
        getItem: (key: string) => kept.get(key) ?? null,
        setItem: (key: string, value: string) => void kept.set(key, value),
        removeItem: (key: string) => void kept.delete(key),
      },
    });
  });
  afterEach(() => {
    if (had) Object.defineProperty(globalThis, "sessionStorage", had);
    else delete (globalThis as { sessionStorage?: unknown }).sessionStorage;
  });

  it("never puts an earlier scan's photo on the claimed card", () => {
    saveScan("data:image/jpeg;base64,old");
    const id = newScanId();
    stageHit(hitHandoff(card, id), null);
    assert.equal(peekScan(), null);
    assert.equal(readScanMatch(id)?.playerName, "Test Player");
  });
  it("carries this card's photo, and drops an earlier scan's miss", () => {
    saveScanMissFinish("{}");
    stageHit(hitHandoff(card, newScanId()), "data:image/jpeg;base64,new");
    assert.equal(peekScan(), "data:image/jpeg;base64,new");
    assert.equal(takeScanMissFinish(), null);
  });
});
