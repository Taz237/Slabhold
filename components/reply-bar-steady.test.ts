import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

const source = readFileSync(join(process.cwd(), "components/post-view.tsx"), "utf8");

describe("reply bar: the photo and GIF buttons stay put while you type", () => {
  const at = source.indexOf("<CharacterRing length={draft.length}");
  const slot = source.slice(source.lastIndexOf("<span", at), at);

  it("keeps one fixed slot for the character ring, typed in or empty", () => {
    assert.ok(at > 0);
    // 28px: the ring at its widest, when it shows the count left.
    assert.match(slot, /\bw-7\b/);
    assert.match(slot, /justify-center/);
    assert.match(slot, /shrink-0/);
  });

  it("never drops the slot when the reply is empty", () => {
    assert.doesNotMatch(slot, /hidden/);
    assert.doesNotMatch(slot, /!draft/);
  });
});
