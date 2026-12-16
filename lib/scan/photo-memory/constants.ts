/** Long side of the thumbnail the phone draws and the eval expects. */
export const THUMB_LONG_SIDE = 200;

/** Version 1 of the stored record. */
export const FEATURE_VERSION = 1;

/** Corners kept per photo. Spread over the frame so one edge cannot take them all. */
export const MAX_KEYPOINTS = 200;

/** Fewer corners than this is not stored. The old fingerprint still is. */
export const MIN_KEYPOINTS = 12;

/** FAST: a pixel this much brighter or darker, for 9 pixels in a row on the circle. */
export const FAST_THRESHOLD = 20;
export const FAST_CONTIGUOUS = 9;

/** Rotated BRIEF patch, in pixels around the corner. */
export const PATCH_RADIUS = 15;
export const BRIEF_BYTES = 32;
export const BRIEF_BITS = 256;

/** Fixed pattern seed. The pairs never change, so old photos still match. */
export const PATTERN_SEED = 0x5a1b10d;

/** Lowe's ratio, as integers: best * 5 < second * 4 means best < 0.8 * second. */
export const RATIO_NUMERATOR = 5;
export const RATIO_DENOMINATOR = 4;

/** A corner is an inlier when the lined-up position is within this many pixels. */
export const RANSAC_PX = 3;

/**
 * Inliers required. The offline run's best different card scored 24. 28 is four above that.
 * Open beats wrong: a same card at 24 or 14 stays a miss.
 */
export const MATCH_MIN_INLIERS = 28;

/**
 * Average Lab a/b distance, over the inlier box, above which a lined-up photo is refused.
 * Same cards in the offline run differed by about 0.2 to 3.7. Look-alike parallels by about 2 to 5.
 * Color never creates a match.
 */
export const COLOR_VETO = 4.5;

/** Cells on a side of the stored color grid, and of the compared patch. */
export const COLOR_GRID = 16;
export const COLOR_CELLS = 4;
export const COLOR_BYTES = COLOR_GRID * COLOR_GRID * 3;

/** The inlier box must cover at least this many pixels, or the color cannot be judged. */
export const MIN_BOX_PX = 16;

/** Newest featured rows a scan may compare. The database function caps here too. */
export const CANDIDATE_LIMIT = 80;

/** Records kept per confirmed card (player, year, set, number, parallel). */
export const ROWS_PER_CARD = 3;

/** Records kept in the whole table. Older records are cleared, never the confirmed card. */
export const MAX_FEATURED_ROWS = 20_000;

/** uint16 width, height, count. */
export const FEATURE_HEADER_BYTES = 6;

/** uint16 x, y, angle, then 32 descriptor bytes. */
export const POINT_BYTES = 6 + BRIEF_BYTES;

export const MIN_FEATURE_BYTES = FEATURE_HEADER_BYTES + MIN_KEYPOINTS * POINT_BYTES;
export const MAX_FEATURE_BYTES = FEATURE_HEADER_BYTES + MAX_KEYPOINTS * POINT_BYTES;

/** How many prepared photos the phone remembers until the collector confirms. */
export const SESSION_CACHE = 16;

/** The phone draws the photo to this size. Long side is exactly THUMB_LONG_SIDE. */
export function thumbSize(width: number, height: number): { width: number; height: number } {
  const long = Math.max(width, height);
  if (!long) return { width: 1, height: 1 };
  let nextWidth = Math.max(1, Math.round((width * THUMB_LONG_SIDE) / long));
  let nextHeight = Math.max(1, Math.round((height * THUMB_LONG_SIDE) / long));
  if (nextWidth >= nextHeight) nextWidth = THUMB_LONG_SIDE;
  else nextHeight = THUMB_LONG_SIDE;
  return { width: nextWidth, height: nextHeight };
}
