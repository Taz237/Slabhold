import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { avatarPaths, fitsSmallAvatar, smallAvatarUrl } from "./avatar-small";

const STORE = "https://store.test/storage/v1/object/public";

describe("small avatar paths", () => {
  it("puts the small copy beside the full picture, in the owner's folder", () => {
    const paths = avatarPaths("user-1", "abc", "png");
    assert.deepEqual(paths, { full: "user-1/abc-full.png", small: "user-1/abc-small.jpg" });
  });

  it("works the small url out from the full url alone", () => {
    for (const ext of ["jpg", "png", "webp"]) {
      const { full, small } = avatarPaths("user-1", "abc", ext);
      assert.equal(smallAvatarUrl(`${STORE}/avatars/${full}`), `${STORE}/avatars/${small}`);
    }
  });

  it("has no small url for an older avatar, so nothing asks for a file that isn't there", () => {
    assert.equal(smallAvatarUrl(`${STORE}/avatars/user-1/9f1c2d3e.jpg`), null);
  });

  it("has no small url for anything that isn't a stored avatar", () => {
    assert.equal(smallAvatarUrl(null), null);
    assert.equal(smallAvatarUrl(""), null);
    assert.equal(smallAvatarUrl("data:image/jpeg;base64,/9j/4AAQ"), null);
    assert.equal(smallAvatarUrl("https://elsewhere.test/face-full.jpg"), null);
    assert.equal(smallAvatarUrl(`${STORE}/covers/user-1/abc-full.jpg`), null);
    assert.equal(smallAvatarUrl(`${STORE}/avatars/user-1/abc-full.jpg?v=2`), null);
  });
});

describe("which avatars are list-size", () => {
  it("uses the small copy up to 48px", () => {
    for (const classes of ["h-10 w-10", "h-5 w-5 text-[8px]", "ml-1 h-8 w-8 shrink-0 text-11", "relative h-12 w-12 text-sm"]) {
      assert.equal(fitsSmallAvatar(classes), true, classes);
    }
  });

  it("keeps the full picture for profile headers and other large views", () => {
    for (const classes of [
      "-mt-14 h-24 w-24 shrink-0 text-xl ring-4",
      "h-20 w-20 text-lg",
      "h-16 w-16 text-base",
      "h-14 w-14 text-base",
      "h-10 w-10 sm:h-20 sm:w-20",
      "h-[72px] w-[72px]",
      "h-full w-full",
      "rounded-full",
    ]) {
      assert.equal(fitsSmallAvatar(classes), false, classes);
    }
  });
});
