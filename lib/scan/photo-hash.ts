/**
 * The front photo's fingerprint for the learning loop: a 64-bit difference hash (dHash). The photo
 * is shrunk to 9 by 8 gray pixels and each pixel is compared with the one to its right: 8 rows of
 * 8 bits. Two photos of the same card come out a few bits apart; two different cards come out far
 * apart. Pure: the phone draws the 9 by 8 pixels with the canvas (photo-prep-browser.ts).
 */

export const HASH_WIDTH = 9;
export const HASH_HEIGHT = 8;

/**
 * Photos this many bits apart or closer are the same remembered card.
 * A near-identical reshoot of one card is 0 to 3 bits apart, so it still matches.
 * Two different slabs shot on the same stand were measured 5 bits apart, and a
 * limit of 6 could hand the collector the wrong card. A new angle of the same
 * card is 14 bits or more, so it does not match here.
 */
export const HASH_MATCH_MAX_DISTANCE = 4;

const HEX = /^[0-9a-f]{16}$/;

/** A hash as the phone sends it: 16 lowercase hex characters. */
export function isPhotoHash(value: unknown): value is string {
  return typeof value === "string" && HEX.test(value);
}

/**
 * The hash of 9 by 8 gray values (row by row, 72 numbers). A bit is 1 where a pixel is brighter
 * than the one to its right. Null when the pixels aren't all there.
 */
export function dHashOf(gray: ArrayLike<number>): string | null {
  if (gray.length !== HASH_WIDTH * HASH_HEIGHT) return null;
  let hex = "";
  for (let row = 0; row < HASH_HEIGHT; row += 1) {
    let byte = 0;
    for (let col = 0; col < HASH_WIDTH - 1; col += 1) {
      const at = row * HASH_WIDTH + col;
      const left = Number(gray[at]);
      const right = Number(gray[at + 1]);
      if (!Number.isFinite(left) || !Number.isFinite(right)) return null;
      byte = (byte << 1) | (left > right ? 1 : 0);
    }
    hex += byte.toString(16).padStart(2, "0");
  }
  return hex;
}

/** The gray value of one pixel (0 to 255), the way a TV weighs red, green and blue. */
export function grayOf(red: number, green: number, blue: number): number {
  return 0.299 * red + 0.587 * green + 0.114 * blue;
}

/** How many of the 64 bits differ. 64 (as far apart as can be) when either isn't a hash. */
export function hammingDistance(left: string, right: string): number {
  if (!isPhotoHash(left) || !isPhotoHash(right)) return 64;
  let bits = BigInt(`0x${left}`) ^ BigInt(`0x${right}`);
  let count = 0;
  while (bits > BigInt(0)) {
    count += Number(bits & BigInt(1));
    bits >>= BigInt(1);
  }
  return count;
}

/** The hash as Postgres stores it: a signed 64-bit whole number, as text so no digit is lost. Null when it isn't a hash. */
export function hashToBigintText(hash: string): string | null {
  return isPhotoHash(hash) ? BigInt.asIntN(64, BigInt(`0x${hash}`)).toString() : null;
}

/**
 * The hash of a photo's pixels (RGBA, as a canvas gives them): the photo is averaged down to 9
 * by 8 gray blocks first, so a little blur or noise doesn't move a bit. Null when the photo is
 * smaller than the grid.
 */
export function dHashFromPixels(image: { data: ArrayLike<number>; width: number; height: number }): string | null {
  const { data, width, height } = image;
  if (width < HASH_WIDTH || height < HASH_HEIGHT || data.length < width * height * 4) return null;
  const sums = new Array<number>(HASH_WIDTH * HASH_HEIGHT).fill(0);
  const counts = new Array<number>(HASH_WIDTH * HASH_HEIGHT).fill(0);
  for (let y = 0; y < height; y += 1) {
    const row = Math.min(HASH_HEIGHT - 1, Math.floor((y * HASH_HEIGHT) / height));
    for (let x = 0; x < width; x += 1) {
      const col = Math.min(HASH_WIDTH - 1, Math.floor((x * HASH_WIDTH) / width));
      const at = (y * width + x) * 4;
      sums[row * HASH_WIDTH + col] += grayOf(Number(data[at]), Number(data[at + 1]), Number(data[at + 2]));
      counts[row * HASH_WIDTH + col] += 1;
    }
  }
  return dHashOf(sums.map((sum, index) => (counts[index] > 0 ? sum / counts[index] : 0)));
}
