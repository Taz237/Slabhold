/**
 * Card photos are stored at their own ratio, with no size saved. Portrait is
 * the default, so an unknown photo never moves. Pure, so server code (share
 * images) can use it without React.
 */
export type CardShape = "portrait" | "landscape" | "slab";

/**
 * A whole slab is about 3.1 x 5.3 in (0.58 wide for its height); a card is 2.5 x 3.5 in (0.71).
 * The same line the scanner draws between them (CardTextReader.slabAspectBelow).
 */
export const SLAB_ASPECT_BELOW = 0.65;
/** Taller than this is no slab (a long screenshot, a strip). */
export const SLAB_ASPECT_FROM = 0.5;

/**
 * Landscape only when clearly wider than tall, so a near-square crop stays portrait.
 * "slab" is a photo as tall as a whole slab: the case and the grader's label are in it.
 * Only a graded card's post draws it differently; everywhere else it reads as portrait.
 */
export function cardShape(width: number, height: number): CardShape {
  if (!(width > 0) || !(height > 0)) return "portrait";
  if (width > height * 1.1) return "landscape";
  const aspect = width / height;
  return aspect >= SLAB_ASPECT_FROM && aspect < SLAB_ASPECT_BELOW ? "slab" : "portrait";
}
