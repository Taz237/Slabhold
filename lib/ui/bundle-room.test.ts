import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");
const imports = (source: string) => [...source.matchAll(/^import (?!type )[^;]*? from "([^"]+)";/gm)].map((match) => match[1]);

/**
 * Post, composer and add-card screens sit close to the bundle limit. These keep
 * code that a screen never runs, or only runs after a tap or a save, out of
 * what it downloads first.
 */
describe("first-load room on post, composer and add-card screens", () => {
  it("the composer's photo handoff carries no scan or add-card code", () => {
    const handoff = read("lib/compose-handoff.ts");
    assert.deepEqual(imports(handoff), []);
    assert.match(handoff, /export function saveCompose\(/);
    assert.match(handoff, /export function takeCompose\(/);
    for (const screen of ["components/compose-view.tsx", "components/feed-view.tsx"]) {
      const source = read(screen);
      assert.match(source, /import \{ takeCompose \} from "@\/lib\/compose-handoff";/);
      assert.ok(!imports(source).includes("@/lib/capture"), `${screen} must not load the scan handoff`);
    }
  });

  it("lib/capture still hands out the composer handoff, from the one place", () => {
    const capture = read("lib/capture.ts");
    assert.match(capture, /export \{ saveCompose, takeCompose \} from "@\/lib\/compose-handoff";/);
    assert.doesNotMatch(capture, /COMPOSE_KEY/);
  });

  it("a post's video does not bring the fullscreen viewer's player with it", () => {
    const tile = read("components/unplayable-tile.tsx");
    assert.match(tile, /export function UnplayableTile\(/);
    assert.deepEqual(imports(tile).sort(), ["@/lib/social/videos", "react"]);
    assert.match(read("components/post-video.tsx"), /import \{ UnplayableTile \} from "@\/components\/unplayable-tile";/);
    assert.ok(!imports(read("components/post-video.tsx")).includes("@/components/viewer-video"));
    // The viewer draws the same tile.
    assert.match(read("components/viewer-video.tsx"), /import \{ UnplayableTile \} from "@\/components\/unplayable-tile";/);
    assert.doesNotMatch(read("components/viewer-video.tsx"), /function UnplayableTile/);
  });

  it("the add-card form loads the typed-after-a-miss report only when a miss is held", () => {
    const form = read("components/card-form.tsx");
    assert.ok(!imports(form).includes("@/lib/scan/typed-confirm"));
    assert.match(
      form,
      /if \(!existing && scanMissHeld\(\)\) \{\s*void import\("@\/lib\/scan\/typed-confirm"\)\s*\.then\(\(mod\) => mod\.confirmTypedCard\(card\)\)\s*\.catch\(\(\) => \{\}\);\s*\}/,
    );
  });

  it("post links do not carry the badge names table", () => {
    assert.deepEqual(imports(read("lib/share/links.ts")).sort(), ["@/lib/invites/code", "@/lib/social/user-href"]);
    const badgeLinks = read("lib/share/badge-links.ts");
    for (const name of ["badgeSharePath", "badgeImagePath", "badgeShareText"]) {
      assert.match(badgeLinks, new RegExp(`export function ${name}\\(`));
    }
    for (const file of ["achievements-view", "badge-reveal", "badge-share-view"]) {
      const source = read(`components/badges/${file}.tsx`);
      assert.match(source, /from "@\/lib\/share\/badge-links";/);
      assert.doesNotMatch(source, /badge\w+ \}? ?from "@\/lib\/share\/links"/);
    }
  });

  it("the video uploader loads when a clip is picked, not with the screen", () => {
    const hook = read("components/use-video-draft.ts");
    assert.ok(!imports(hook).includes("@/lib/social/video-upload"));
    assert.match(hook, /const loadVideoUpload = \(\) => import\("@\/lib\/social\/video-upload"\);/);
    // A chunk that will not load reads as a failed upload, in the app's own words.
    assert.match(hook, /await loadVideoUpload\(\)\.catch\(\(\) => \{\s*throw new Error\(VIDEO_UPLOAD_ERROR\);\s*\}\)/);
  });
});
