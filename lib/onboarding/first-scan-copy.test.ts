import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { FIRST_SCAN_COPY } from "@/components/onboarding/first-run-setup";
import { FIRST_SCAN_BANNER_COPY } from "@/components/home/first-scan-banner";
import { HOME_BROWSE_COPY } from "@/components/home/home-browse";
import { FIRST_CARD_WELCOME_COPY } from "@/components/first-card-welcome";
import { FIRST_PICKUP_COPY } from "@/components/card-added-panel";
import { FIRST_SCAN_BODY, FIRST_SCAN_TITLE } from "@/lib/push/first-scan";

const copy = [
  ...Object.values(FIRST_SCAN_COPY),
  ...Object.values(FIRST_SCAN_BANNER_COPY),
  ...Object.values(HOME_BROWSE_COPY),
  ...Object.values(FIRST_CARD_WELCOME_COPY),
  ...Object.values(FIRST_PICKUP_COPY),
  FIRST_SCAN_TITLE,
  FIRST_SCAN_BODY,
];

describe("first-scan copy", () => {
  it("never says best, free, AI, number one, flip or mail", () => {
    for (const text of copy) {
      assert.doesNotMatch(text, /\b(best|free|ai|number one|flip\w*|mail)\b/i, text);
      assert.doesNotMatch(text, /!/, `no exclamation marks: ${text}`);
    }
  });

  it("uses the exact words we asked for", () => {
    assert.equal(`${FIRST_SCAN_COPY.title}. ${FIRST_SCAN_COPY.body}`, "Scan your first card. See what it sold for.");
    assert.equal(FIRST_SCAN_BANNER_COPY.text, "Got your cards handy? Scan your first one.");
    assert.equal(HOME_BROWSE_COPY.leaderboard, "See what collectors are adding");
    assert.equal(FIRST_PICKUP_COPY.title, "Nice pickup");
  });
});
