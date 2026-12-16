import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ScanMatch } from "./match";
import { correctionFeedback, notThisClosest } from "./not-this-card";

/**
 * "Not this card?" records a correction with the fields scan_feedback already has.
 * Fixtures only. No network and no database.
 */

const CARD = {
  playerName: "Joel Embiid",
  sport: "Basketball",
  yearLabel: "2019-20",
  setBrand: "Panini Prizm",
  cardNumber: "15",
  parallel: "Blue",
  grade: { company: "PSA", number: "10", qualifier: "", certNumber: "999", authentic: false, autoGrade: "" },
} as Pick<ScanMatch, "playerName" | "sport" | "yearLabel" | "setBrand" | "cardNumber" | "parallel" | "grade">;

const STORED = ["hash", "playerName", "sport", "yearLabel", "setBrand", "cardNumber", "parallel", "gradeCompany", "grade", "source", "wasCorrected", "confidence"];

describe("a correction for Not this card", () => {
  it("uses only the fields scan_feedback already stores, and marks it a correction", () => {
    const row = correctionFeedback({ hash: "a1b2c3d4e5f60718", match: CARD, confidence: "High" });
    assert.ok(row);
    assert.deepEqual(Object.keys(row).sort(), [...STORED].sort());
    assert.equal(row.wasCorrected, true);
    assert.equal(row.source, "pick_list");
    assert.equal(row.hash, "a1b2c3d4e5f60718");
    assert.deepEqual([row.playerName, row.yearLabel, row.setBrand, row.cardNumber, row.parallel], ["Joel Embiid", "2019-20", "Panini Prizm", "15", "Blue"]);
    assert.equal(row.gradeCompany, "PSA");
    assert.equal(row.grade, "10");
    assert.equal("certNumber" in row, false);
  });

  it("stores nothing when the photo has no fingerprint", () => {
    assert.equal(correctionFeedback({ hash: null, match: CARD, confidence: null }), null);
    assert.equal(correctionFeedback({ hash: "nope", match: CARD, confidence: null }), null);
  });

  it("opens the pick list from the cards on the result, with nothing pre-picked", () => {
    const matches = [
      { ...CARD, catalogId: null, serialRun: null, serialNo: "", isRookie: false, isAuto: false, score: 1, sureness: { player: "sure", year: "sure", set: "sure", number: "sure", parallel: "sure" }, parallelOptions: [] },
      { ...CARD, playerName: "Joel Embiid", setBrand: "Donruss Optic", cardNumber: "77", catalogId: null, serialRun: null, serialNo: "", isRookie: false, isAuto: false, score: 1, sureness: { player: "sure", year: "sure", set: "sure", number: "sure", parallel: "sure" }, parallelOptions: [] },
    ] as ScanMatch[];
    const sheet = notThisClosest(matches);
    assert.equal(sheet.closest.correct, true);
    assert.equal(sheet.closest.cards.length, 2);
    assert.deepEqual(sheet.closest.confirmed, [false, false]);
    assert.equal(sheet.read.player, "Joel Embiid");
    assert.equal(sheet.read.number, "15");
  });
});
