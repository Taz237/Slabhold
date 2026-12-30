/**
 * Card photos are stored at their own ratio, with no size saved. Portrait is
 * the default, so an unknown photo never moves. Pure, so server code (share
 * images) can use it without React.
 */
export type CardShape = "portrait" | "landscape" | "slab" | "photo" | "tall";

/**
 * A whole slab is about 3.1 x 5.3 in (0.58 wide for its height); a card is 2.5 x 3.5 in (0.71).
 * The same line the scanner draws between them (CardTextReader.slabAspectBelow).
 */
export const SLAB_ASPECT_BELOW = 0.65;
/** Taller than this is no slab (a long screenshot, a strip). */
export const SLAB_ASPECT_FROM = 0.5;
/**
 * A photo cropped to the card is about 0.71 wide for its height. From here up
 * it is an uncropped picture: a phone's 3:4 is 0.75.
 */
export const CARD_ASPECT_BELOW = 0.735;

/**
 * Landscape only when clearly wider than tall, so a near-square crop is never flipped.
 * "slab" is a photo as tall as a whole slab: the case and the grader's label are in it.
 * "photo" is an uncropped picture wider than a card: a phone's 3:4, a square.
 * "tall" is one taller than any slab: a phone screenshot.
 * Only a graded card draws "slab" and "photo" differently (CardSlabArt); everywhere else they read as portrait.
 */
export function cardShape(width: number, height: number): CardShape {
  if (!(width > 0) || !(height > 0)) return "portrait";
  if (width > height * 1.1) return "landscape";
  const aspect = width / height;
  if (aspect >= CARD_ASPECT_BELOW) return "photo";
  if (aspect < SLAB_ASPECT_FROM) return "tall";
  return aspect < SLAB_ASPECT_BELOW ? "slab" : "portrait";
}
