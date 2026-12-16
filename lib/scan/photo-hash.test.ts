import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { HASH_MATCH_MAX_DISTANCE, dHashFromPixels, dHashOf, hammingDistance, hashToBigintText, isPhotoHash } from "./photo-hash";

/** A made-up photo: gray pixels from a function of x and y, as RGBA. */
function photo(width: number, height: number, gray: (x: number, y: number) => number) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const value = gray(x, y);
      data.set([value, value, value, 255], (y * width + x) * 4);
    }
  }
  return { data, width, height };
}

describe("the photo's fingerprint (dHash)", () => {
  it("is 64 bits: each of 8 rows compares 9 gray pixels with their right-hand neighbor", () => {
    // Every row falls from left to right: every pixel is brighter than the next, so every bit is 1.
    const falling = Array.from({ length: 72 }, (_item, index) => 200 - (index % 9) * 10);
    assert.equal(dHashOf(falling), "ffffffffffffffff");
    const rising = Array.from({ length: 72 }, (_item, index) => (index % 9) * 10);
    assert.equal(dHashOf(rising), "0000000000000000");
    // Only the first pixel of the first row is brighter than its neighbor: the top bit alone.
    const one = [...rising];
    one[0] = 50;
    assert.equal(dHashOf(one), "8000000000000000");
  });

  it("needs all 72 pixels", () => {
    assert.equal(dHashOf([1, 2, 3]), null);
  });

  it("gives the same card almost the same hash, and another card a far one", () => {
    const card = (x: number, y: number) => 128 + 100 * Math.sin(x / 9) * Math.cos(y / 7);
    const first = dHashFromPixels(photo(72, 64, card));
    // The same card again: a little brighter, with a little noise. A near-identical reshoot.
    const again = dHashFromPixels(photo(72, 64, (x, y) => card(x, y) + 6 + ((x * 7 + y * 13) % 5)));
    const other = dHashFromPixels(photo(72, 64, (x, y) => 128 + 100 * Math.cos(x / 5) * Math.sin(y / 3)));
    assert.ok(first && again && other);
    const same = hammingDistance(first, again);
    const different = hammingDistance(first, other);
    // Near-identical reshoots land in the 0 to 3 band. A different picture stays far outside the match line.
    assert.ok(same <= 3, `same card: ${same} bits apart`);
    assert.ok(same <= HASH_MATCH_MAX_DISTANCE, `same card: ${same} bits apart`);
    assert.ok(different > HASH_MATCH_MAX_DISTANCE, `another card: ${different} bits apart`);
  });

  it("counts the bits that differ", () => {
    assert.equal(hammingDistance("0000000000000000", "0000000000000000"), 0);
    assert.equal(hammingDistance("0000000000000000", "000000000000000f"), 4);
    assert.equal(hammingDistance("ffffffffffffffff", "0000000000000000"), 64);
    assert.equal(hammingDistance("nope", "0000000000000000"), 64);
  });

  it("matches a photo 4 bits away and refuses one 5 bits away", () => {
    const base = "0000000000000000";
    const fourBits = "000000000000000f";
    const fiveBits = "000000000000001f";
    assert.equal(hammingDistance(base, fourBits), 4);
    assert.equal(hammingDistance(base, fiveBits), 5);
    // The same line the scan uses: bits apart, then the match limit.
    const remembered = (left: string, right: string) => hammingDistance(left, right) <= HASH_MATCH_MAX_DISTANCE;
    assert.equal(remembered(base, fourBits), true);
    assert.equal(remembered(base, fiveBits), false);
  });

  it("matches a nearly identical photo, at most 4 bits apart", () => {
    assert.equal(HASH_MATCH_MAX_DISTANCE, 4);
  });

  it("is stored as a signed 64-bit number, as text", () => {
    assert.equal(hashToBigintText("0000000000000001"), "1");
    assert.equal(hashToBigintText("7fffffffffffffff"), "9223372036854775807");
    assert.equal(hashToBigintText("ffffffffffffffff"), "-1");
    assert.equal(hashToBigintText("8000000000000000"), "-9223372036854775808");
    assert.equal(hashToBigintText("xyz"), null);
    assert.equal(isPhotoHash("00ff00ff00ff00ff"), true);
    assert.equal(isPhotoHash("00FF00FF00FF00FF"), false);
  });
});
