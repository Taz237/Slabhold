import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { SOCIAL_PROFILE_COLUMNS } from "@/lib/social/remote";
import type { EarnedBadge } from "./progress";
import { profileBadges } from "./visibility";

const earned: EarnedBadge[] = [
  { category: "collector", tier: "gold" },
  { category: "streak", tier: "bronze" },
];

const profile = {
  username: "quiet",
  ownerId: "owner",
  earned,
  pinned: ["collector:gold"],
  firstGoal: null,
};

describe("badges are always visible", () => {
  it("sends the strip and every earned badge to the owner, other users and signed-out visitors", () => {
    for (const viewerId of ["owner", "someone", null]) {
      const payload = profileBadges({ ...profile, viewerId });
      assert.equal(payload.view.kind, "strip");
      assert.equal(payload.earned.length, 2);
    }
  });

  it("never reads show_badges to decide what to show", () => {
    for (const path of [
      "lib/badges/visibility.ts",
      "lib/badges/share.ts",
      "lib/badges/load.ts",
      "lib/badges/client.ts",
      "lib/social/link-preview-load.ts",
      "components/side-menu.tsx",
      "app/api/badges/route.ts",
      "app/(app)/u/[username]/badges/page.tsx",
    ]) {
      assert.doesNotMatch(readFileSync(join(process.cwd(), path), "utf8"), /showBadges|show_badges(?! was saved)/, path);
    }
  });

  it("has no client write for show_badges or pinned_badges left", () => {
    const save = readFileSync(join(process.cwd(), "lib/badges/save.ts"), "utf8");
    assert.doesNotMatch(save, /show_badges|pinned_badges/);
  });

  it("never reads badge columns into the social profile list", () => {
    assert.doesNotMatch(SOCIAL_PROFILE_COLUMNS, /\*|pinned_badges|show_badges/);
  });

  it("never selects every profile column, so pinned_badges can't leak", () => {
    const root = process.cwd();
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) {
          walk(path);
          continue;
        }
        if (!/\.tsx?$/.test(name) || /\.test\.tsx?$/.test(name)) continue;
        const source = readFileSync(path, "utf8");
        if (/from\(\s*"profiles"\s*\)\s*\.select\(\s*"\*"/.test(source)) offenders.push(path.slice(root.length + 1));
      }
    };
    for (const dir of ["app", "components", "lib"]) walk(join(root, dir));
    assert.deepEqual(offenders, []);
  });
});
