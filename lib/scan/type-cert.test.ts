import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import type { ScanMatch } from "./match";
import { applyTypedCert, certEntryOpen } from "./type-cert";

/**
 * Typing a slab cert when the label didn't read. No lookup of any grading company.
 */

const SLAB = {
  playerName: "Luka Doncic",
  grade: { company: "PSA", number: "10", qualifier: "", certNumber: "", authentic: false, autoGrade: "" },
} as Pick<ScanMatch, "grade">;

describe("type the cert number", () => {
  it("offers it on a slab whose cert wasn't read, and not on a raw card or a cert we already have", () => {
    assert.equal(certEntryOpen(SLAB), true);
    assert.equal(certEntryOpen({ grade: { ...SLAB.grade!, certNumber: "12345678" } }), false);
    assert.equal(certEntryOpen({ grade: null }), false);
    assert.equal(certEntryOpen(undefined), false);
  });

  it("saves the typed cert with the grader and grade the collector picks", () => {
    const next = applyTypedCert(SLAB as ScanMatch, { cert: "1234 5678", company: "PSA", grade: "10" });
    assert.ok(next?.grade);
    assert.equal(next.grade.certNumber, "12345678");
    assert.equal(next.grade.company, "PSA");
    assert.equal(next.grade.number, "10");
    assert.equal(applyTypedCert(SLAB as ScanMatch, { cert: "12", company: "PSA", grade: "10" }), null);
    assert.equal(applyTypedCert(SLAB as ScanMatch, { cert: "12345678", company: "", grade: "10" }), null);
    assert.equal(applyTypedCert(SLAB as ScanMatch, { cert: "12345678", company: "Other", grade: "10" }), null);
  });

  it("does not call out to a grading company", () => {
    for (const file of ["lib/scan/type-cert.ts", "components/scan/type-cert.tsx"]) {
      const src = readFileSync(file, "utf8");
      assert.doesNotMatch(src, /fetch\(|https?:|lookup/i, file);
    }
  });
});
