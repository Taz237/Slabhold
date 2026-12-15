import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CONFIRM_COPY,
  confirmMatch,
  gradeLabel,
  initialChoice,
  maskCert,
  matchLine,
  promoteMatch,
  readyToSave,
  scanPreviewAllowed,
  scannerEnabled,
} from "./confirm";
import type { ScanMatch } from "./match";

/** Made-up matches. The cert is not a real one. */
function match(partial: Partial<ScanMatch> = {}): ScanMatch {
  return {
    catalogId: "wemby-prizm",
    playerName: "Victor Wembanyama",
    sport: "Basketball",
    yearLabel: "2023-24",
    setBrand: "Panini Prizm",
    cardNumber: "136",
    parallel: "",
    serialRun: null,
    serialNo: "",
    isRookie: true,
    isAuto: false,
    grade: null,
    score: 80,
    sureness: { player: "sure", year: "likely", set: "likely", number: "unsure", parallel: "unsure" },
    parallelOptions: [
      { name: "Base", serialRun: null },
      { name: "Silver", serialRun: null },
      { name: "Purple", serialRun: 99 },
    ],
    ...partial,
  };
}

describe("matchLine and labels", () => {
  it("reads year, set and number, skipping blanks", () => {
    assert.equal(matchLine(match()), "2023-24 Panini Prizm #136");
    assert.equal(matchLine(match({ cardNumber: "" })), "2023-24 Panini Prizm");
    assert.equal(matchLine(match({ yearLabel: "", setBrand: "" })), "#136");
  });

  it("names the grade, Authentic and a qualifier", () => {
    const base = { company: "PSA", number: "10", qualifier: "", certNumber: "", authentic: false, autoGrade: "" };
    assert.equal(gradeLabel(base), "PSA 10");
    assert.equal(gradeLabel({ ...base, number: "9", qualifier: "OC" }), "PSA 9 OC");
    assert.equal(gradeLabel({ ...base, number: "", authentic: true }), "PSA Authentic");
    assert.equal(gradeLabel({ ...base, company: "" }), null);
    assert.equal(gradeLabel(null), null);
  });

  it("shows only the last 4 of a cert", () => {
    assert.equal(maskCert("45678912"), "••••8912");
    assert.equal(maskCert("123"), "••••");
    assert.equal(maskCert(""), "");
  });
});

describe("initialChoice", () => {
  it("starts on the scan's parallel when it has one", () => {
    assert.deepEqual(initialChoice(match({ parallel: "Silver" })), { name: "Silver", serialRun: null });
  });

  it("keeps the run the checklist gives the parallel", () => {
    assert.deepEqual(initialChoice(match({ parallel: "Purple", serialRun: 99 })), { name: "Purple", serialRun: 99 });
  });

  it("starts with nothing picked when the parallel is open", () => {
    assert.equal(initialChoice(match()), null);
  });
});

describe("confirmMatch", () => {
  it("makes a picked parallel sure", () => {
    const result = confirmMatch(match(), { name: "Silver", serialRun: null }, "");
    assert.ok("match" in result);
    assert.equal(result.match.parallel, "Silver");
    assert.equal(result.match.sureness.parallel, "sure");
  });

  it("leaves the parallel open when nothing is picked, so Add card asks", () => {
    const result = confirmMatch(match(), null, "");
    assert.ok("match" in result);
    assert.equal(result.match.parallel, "");
    assert.equal(result.match.sureness.parallel, "unsure");
  });

  it("takes the run from the picked parallel and checks the number against it", () => {
    const ok = confirmMatch(match(), { name: "Purple", serialRun: 99 }, " 12 ");
    assert.ok("match" in ok);
    assert.equal(ok.match.serialRun, 99);
    assert.equal(ok.match.serialNo, "12");
    const bad = confirmMatch(match(), { name: "Purple", serialRun: 99 }, "120");
    assert.deepEqual(bad, { error: "Your number must be between 1 and 99." });
  });

  it("drops a serial number when the picked parallel isn't numbered", () => {
    const result = confirmMatch(match({ serialNo: "12" }), { name: "Silver", serialRun: null }, "12");
    assert.ok("match" in result);
    assert.equal(result.match.serialRun, null);
    assert.equal(result.match.serialNo, "");
  });

  it("keeps a print run read off the card when the picked version has none", () => {
    const card = match({
      playerName: "Josh Allen",
      sport: "Football",
      yearLabel: "2025",
      setBrand: "Panini Revolution",
      cardNumber: "16",
      parallel: "",
      serialRun: 10,
      serialNo: "4",
      isRookie: false,
    });
    const kept = confirmMatch(card, { name: "Sunburst", serialRun: null }, "4");
    assert.ok("match" in kept);
    assert.equal(kept.match.parallel, "Sunburst");
    assert.equal(kept.match.serialRun, 10);
    assert.equal(kept.match.serialNo, "4");
    assert.equal(kept.match.sureness.parallel, "sure");

    const base = confirmMatch(card, { name: "Base", serialRun: null }, "4");
    assert.ok("match" in base);
    assert.equal(base.match.serialRun, null, "Base never inherits a run");
    assert.equal(base.match.serialNo, "");

    const bad = confirmMatch(card, { name: "Sunburst", serialRun: null }, "12");
    assert.deepEqual(bad, { error: "Your number must be between 1 and 10." });

    const gold = confirmMatch(card, { name: "Gold", serialRun: 10 }, "4");
    assert.ok("match" in gold);
    assert.equal(gold.match.parallel, "Gold");
    assert.equal(gold.match.serialRun, 10);
    assert.equal(gold.match.serialNo, "4");
  });
});

describe("readyToSave", () => {
  const full = match({ parallel: "Silver", sureness: { player: "sure", year: "sure", set: "sure", number: "sure", parallel: "sure" } });

  it("is ready when every field Add card needs is filled", () => {
    assert.equal(readyToSave(full), true);
  });

  it("is not ready with an open parallel, a missing number or a bad year", () => {
    assert.equal(readyToSave({ ...full, parallel: "" }), false);
    assert.equal(readyToSave({ ...full, cardNumber: "" }), false);
    assert.equal(readyToSave({ ...full, yearLabel: "2023-25" }), false);
    assert.equal(readyToSave({ ...full, setBrand: " " }), false);
    assert.equal(readyToSave({ ...full, playerName: "" }), false);
  });

  it("is not ready when a slab's grader has no grade", () => {
    const graded = { company: "PSA", number: "", qualifier: "", certNumber: "1", authentic: false, autoGrade: "" };
    assert.equal(readyToSave({ ...full, grade: graded }), false);
    assert.equal(readyToSave({ ...full, grade: { ...graded, number: "10" } }), true);
  });
});

describe("promoteMatch", () => {
  it("moves the picked row to the top and keeps the rest in order", () => {
    const rows = [match({ catalogId: "a" }), match({ catalogId: "b" }), match({ catalogId: "c" })];
    assert.deepEqual(promoteMatch(rows, 2).map((row) => row.catalogId), ["c", "a", "b"]);
    assert.deepEqual(promoteMatch(rows, 0).map((row) => row.catalogId), ["a", "b", "c"]);
    assert.deepEqual(promoteMatch(rows, 9).map((row) => row.catalogId), ["a", "b", "c"]);
  });
});

describe("flags", () => {
  it("turns the scanner on only for exactly 1", () => {
    assert.equal(scannerEnabled({ NEXT_PUBLIC_SCANNER: "1" }), true);
    assert.equal(scannerEnabled({ NEXT_PUBLIC_SCANNER: "true" }), false);
    assert.equal(scannerEnabled({}), false);
  });

  it("shows the fixture preview outside production, or with the flag on", () => {
    assert.equal(scanPreviewAllowed({ NEXT_PUBLIC_VERCEL_ENV: "preview" }), true);
    assert.equal(scanPreviewAllowed({}), true);
    assert.equal(scanPreviewAllowed({ NEXT_PUBLIC_VERCEL_ENV: "production" }), false);
    assert.equal(scanPreviewAllowed({ NEXT_PUBLIC_VERCEL_ENV: "production", NEXT_PUBLIC_SCANNER: "1" }), true);
  });
});

describe("copy", () => {
  it("is plain and short, with no exclamation marks or the word free", () => {
    for (const text of Object.values(CONFIRM_COPY)) {
      assert.equal(/!/.test(text), false, text);
      assert.equal(/\bfree\b/i.test(text), false, text);
    }
    assert.equal(CONFIRM_COPY.title, "Is this your card?");
    assert.equal(CONFIRM_COPY.add, "Yes, add it");
    assert.equal(CONFIRM_COPY.editDetails, "Edit details");
  });
});
