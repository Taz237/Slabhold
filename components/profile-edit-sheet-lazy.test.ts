import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

const view = readFileSync(join(process.cwd(), "components/profile-view.tsx"), "utf8");

describe("the profile edit sheet stays off the profile's first load", () => {
  it("is its own chunk, never imported at the top", () => {
    assert.doesNotMatch(view, /^import [^;]* from "@\/components\/profile-edit-sheet";/m);
    assert.match(
      view,
      /const ProfileEditSheet = lazyPart\(\s*\(\) => import\("@\/components\/profile-edit-sheet"\)\.then\(\(mod\) => mod\.ProfileEditSheet\),/,
    );
  });

  it("answers the tap even when the chunk will not load", () => {
    assert.match(view, /\{ name: "profile-edit-sheet", failed: SheetLoadFailed \}/);
  });

  it("is fetched ahead of the tap on your own profile only: when idle, and on the press", () => {
    assert.match(view, /if \(isOwn\) return afterFirstIdle\(ProfileEditSheet\.warm\);/);
    assert.match(view, /<button type="button" onPointerDown=\{ProfileEditSheet\.warm\} onClick=\{\(\) => setEditing\(true\)\}/);
  });
});
