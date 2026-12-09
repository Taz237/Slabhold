import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

describe("the feed and the viewer", () => {
  it("leaves the feed with only the signed-out banner check", () => {
    const feed = readFileSync(join(process.cwd(), "components/feed-view.tsx"), "utf8");
    assert.doesNotMatch(feed, /MoversSignedIn|movingToday/);
    assert.match(feed, /\{user \? \(\s*<Composer[^]*?<SignedOutBanner \/>/);
  });
});
