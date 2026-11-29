import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { requiresAccount } from "../auth/route-access";
import { ROBOTS_DISALLOW, robotsBlocks, robotsFile } from "./robots-rules";

describe("robots rules", () => {
  it("blocks the pages named in the task", () => {
    for (const path of [
      "/settings",
      "/settings/privacy",
      "/messages",
      "/messages/someone",
      "/notifications",
      "/api/card-values",
      "/api/cron/push-sweep",
    ]) {
      assert.equal(robotsBlocks(path), true, path);
    }
  });

  it("blocks every signed-in-only page", () => {
    const signedIn = [
      "/collection",
      "/portfolio",
      "/cards/new",
      "/cards/abc",
      "/cards/abc/edit",
      "/compose",
      "/scan",
      "/scan/preview",
      "/more",
      "/achievements",
      "/profile",
      "/profile/followers",
      "/profile/following",
      "/settings/handle",
      "/admin/reports",
      "/auth/callback",
    ];
    for (const path of signedIn) assert.equal(robotsBlocks(path), true, path);
    // Anything route-access calls an account page must be blocked too.
    for (const path of signedIn.filter(requiresAccount)) {
      assert.equal(robotsBlocks(path), true, path);
    }
  });

  it("leaves public pages open", () => {
    for (const path of [
      "/",
      "/leaderboard",
      "/leaderboard/value",
      "/moving-today",
      "/about",
      "/u/cardguy",
      "/u/cardguy/collection",
      "/u/cardguy/cards/5b1f5d0e-3c1a-4c62-9d0e-1f2a3b4c5d6e",
      "/p/malik-nabers",
      "/posts/123",
      "/sitemap.xml",
    ]) {
      assert.equal(robotsBlocks(path), false, path);
    }
  });

  it("points to the sitemap on the site origin", () => {
    const file = robotsFile("https://slabhold.app");
    assert.equal(file.sitemap, "https://slabhold.app/sitemap.xml");
    assert.equal(file.host, undefined);
    const rules = Array.isArray(file.rules) ? file.rules : [file.rules];
    assert.equal(rules.length, 1);
    assert.equal(rules[0].userAgent, "*");
    assert.equal(rules[0].allow, "/");
    assert.deepEqual(rules[0].disallow, [...ROBOTS_DISALLOW]);
  });
});
