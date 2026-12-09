import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { REPORT_REASONS, REPORT_REASON_CHOICES, reportInsert, validateReport } from "./report";

describe("the reasons a report sheet offers", () => {
  it("leaves out the listing reason while selling is on hold", () => {
    assert.deepEqual(
      REPORT_REASON_CHOICES.map((reason) => reason.label),
      ["Spam", "Harassment or bullying", "Hate speech", "Sexual content", "Violence or threats", "Scam or fraud", "Other"],
    );
  });

  it("is every other reason, in the same order", () => {
    assert.deepEqual(
      REPORT_REASON_CHOICES,
      REPORT_REASONS.filter((reason) => reason.id !== "misleading_listing"),
    );
  });

  it("keeps the listing reason known, so old reports still read and it can come back", () => {
    assert.ok(REPORT_REASONS.some((reason) => reason.id === "misleading_listing"));
    assert.equal(validateReport({ reason: "misleading_listing" }), null);
  });

  it("still saves a report with each reason offered", () => {
    for (const reason of REPORT_REASON_CHOICES) {
      const row = reportInsert({ reporterId: "a", targetType: "user", targetId: "b", reportedUserId: "b", reason: reason.id });
      assert.ok(!("error" in row), reason.id);
    }
  });

  it("is what the sheet draws", () => {
    const menu = readFileSync(join(process.cwd(), "components/safety-menu.tsx"), "utf8");
    assert.match(menu, /REPORT_REASON_CHOICES\.map\(/);
    assert.doesNotMatch(menu, /REPORT_REASONS\b/);
  });
});
