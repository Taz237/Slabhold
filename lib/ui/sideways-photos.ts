/**
 * A horizontal card scanned turned sideways (to fit the camera's tall guide) was
 * saved as a tall photo of the whole card on its side. Nothing in the photo's
 * size says so, and nothing saved with the card does either, so the cards we
 * know of are listed here by card id. The stored file is never changed: the
 * photo is only drawn turned back, in a wide window.
 *
 * "right" turns the photo a quarter turn clockwise to stand it upright, "left"
 * counter-clockwise. New scans don't need this: the scanner saves them upright.
 */
export type PhotoTurn = "left" | "right";

export const SIDEWAYS_CARD_PHOTOS: Readonly<Record<string, PhotoTurn>> = {
  // 2026 Topps LeBron James, raw: the horizontal card saved on its side.
  "e6f1c3e5-c145-49a5-99fa-e8eca21c3f6d": "left",
};

/** The turn a card's saved photo needs, or null for nearly every card. */
export function photoTurn(
  cardId: string | null | undefined,
  known: Readonly<Record<string, PhotoTurn>> = SIDEWAYS_CARD_PHOTOS,
): PhotoTurn | null {
  if (!cardId || !Object.hasOwn(known, cardId)) return null;
  return known[cardId];
}
