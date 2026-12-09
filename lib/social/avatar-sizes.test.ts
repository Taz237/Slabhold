import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AVATAR_SMALL_PX, avatarBoxPx, avatarObjectNames, avatarSrcFor, smallAvatarUrl } from "./avatar-sizes";

const ID = "3f2b1c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d";
const BASE = "https://store.test/storage/v1/object/public/avatars/user-1";
const PAIRED = `${BASE}/${ID}-480.jpg`;
const SMALL = `${BASE}/${ID}-${AVATAR_SMALL_PX}.jpg`;
const OLD = `${BASE}/${ID}.jpg`;

describe("avatar sizes", () => {
  it("names the pair so the small copy can be found from the full one", () => {
    assert.deepEqual(avatarObjectNames(ID), { full: `${ID}-480`, small: `${ID}-${AVATAR_SMALL_PX}` });
    assert.equal(smallAvatarUrl(PAIRED), SMALL);
  });

  it("an avatar saved before small copies has none, so nothing is ever guessed", () => {
    for (const url of [OLD, null, undefined, "", "data:image/jpeg;base64,AAAA", "me.jpg", `${BASE}/${ID}-480.png`, `${BASE}/photo-480.jpg`, `https://store.test/storage/v1/object/public/covers/user-1/${ID}-480.jpg`]) {
      assert.equal(smallAvatarUrl(url), null, String(url));
    }
  });

  it("reads the box size from the avatar's size class", () => {
    assert.equal(avatarBoxPx("h-10 w-10"), 40);
    assert.equal(avatarBoxPx("mt-0.5 h-6 w-6 text-11"), 24);
    assert.equal(avatarBoxPx("-mt-14 h-24 w-24 shrink-0 text-xl ring-4"), 96);
    assert.equal(avatarBoxPx("lp-face"), null);
    assert.equal(avatarBoxPx("h-full w-full"), null);
  });

  it("uses the small copy only where it is still sharp on a 3x phone screen", () => {
    assert.equal(avatarSrcFor(PAIRED, 40), SMALL);
    assert.equal(avatarSrcFor(PAIRED, 48), SMALL);
    assert.equal(AVATAR_SMALL_PX, 48 * 3);
    // Bigger spots, and spots of unknown size, keep the full photo.
    assert.equal(avatarSrcFor(PAIRED, 56), PAIRED);
    assert.equal(avatarSrcFor(PAIRED, 96), PAIRED);
    assert.equal(avatarSrcFor(PAIRED, null), PAIRED);
    assert.equal(avatarSrcFor(OLD, 40), OLD);
  });
});
