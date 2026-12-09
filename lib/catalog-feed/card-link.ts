/**
 * A link into the Catalog at one card, and at one comment on it:
 * /catalog?card=<card id>&comment=<comment id>. Card notifications open these.
 * No imports, so the notifications list and push can use it without the feed.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type SearchValue = string | string[] | null | undefined;

function uuidOf(value: unknown): string | null {
  const text = Array.isArray(value) ? value[0] : value;
  return typeof text === "string" && UUID.test(text) ? text.toLowerCase() : null;
}

/** Which card, and which comment on it, a Catalog link asks for. */
export type CardFocus = { cardId: string; commentId: string | null };

/** The Catalog at a card. Anything that isn't an id opens the plain Catalog. */
export function catalogCardHref(cardId: unknown, commentId?: unknown): string {
  const card = uuidOf(cardId);
  if (!card) return "/catalog";
  const comment = uuidOf(commentId);
  return comment ? `/catalog?card=${card}&comment=${comment}` : `/catalog?card=${card}`;
}

/** ?card= and ?comment= from the URL. Null when no card is asked for. A comment needs its card. */
export function parseCardFocus(params: { card?: SearchValue; comment?: SearchValue }): CardFocus | null {
  const cardId = uuidOf(params.card);
  return cardId ? { cardId, commentId: uuidOf(params.comment) } : null;
}

/** The card a link asked for goes first. It never shows twice. */
export function focusFirst<T extends { id: string }>(cards: readonly T[], focused: T | null): T[] {
  return focused ? [focused, ...cards.filter((card) => card.id !== focused.id)] : [...cards];
}
