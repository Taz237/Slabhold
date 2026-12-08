/**
 * "Post it" after a card is added. Every add (scan or typed in) leaves one
 * offer here; the next screen that can show it takes it. One offer at a time:
 * several cards added in a row leave only the last one, so a run of adds ends
 * in one sheet, not one per card. A card is offered once, ever in this tab.
 * Nothing here blocks an add, and nothing is stored about the card but its id.
 */

/** An offer nobody saw in this long is dropped: no sheet for a card added a while ago. */
export const POST_OFFER_TTL_MS = 10 * 60 * 1000;

export type PostOffer<Card = unknown> = {
  cardId: string;
  at: number;
  /** The add's own save. The post waits for it, so the photo is the stored one. */
  saved: Promise<unknown>;
  /** The card as stored, once `saved` resolves. */
  stored: () => Card;
};

type OfferState<Card> = { pending: PostOffer<Card> | null; offered: Set<string> };

/** One per tab. Tests make their own. */
export function createPostOffers<Card = unknown>() {
  const state: OfferState<Card> = { pending: null, offered: new Set() };
  return {
    /**
     * A card was just added. Replaces an offer nobody has seen yet: the last add wins.
     * `kept` says whether the card is still in the collection: when the add's
     * save fails and the card was dropped, its offer goes with it.
     */
    offer(input: PostOffer<Card>, kept?: () => boolean): void {
      if (!input.cardId || state.offered.has(input.cardId)) return;
      state.pending = input;
      if (!kept) return;
      void input.saved.then(undefined, () => {
        if (kept()) return;
        state.offered.add(input.cardId);
        if (state.pending === input) state.pending = null;
      });
    },
    /**
     * The offer to show now, at most once per card. With `cardId`, only that
     * card's offer (another card's stays for its own screen). Null when there
     * is none, it went stale, or the card was offered before.
     */
    take(now: number, cardId?: string): PostOffer<Card> | null {
      const pending = state.pending;
      if (!pending) return null;
      if (now - pending.at > POST_OFFER_TTL_MS) {
        state.pending = null;
        return null;
      }
      if (cardId && pending.cardId !== cardId) return null;
      state.pending = null;
      if (state.offered.has(pending.cardId)) return null;
      state.offered.add(pending.cardId);
      return pending;
    },
    /** This card has its own post prompt (the first card), or was posted another way. */
    drop(cardId: string): void {
      state.offered.add(cardId);
      if (state.pending?.cardId === cardId) state.pending = null;
    },
    reset(): void {
      state.pending = null;
      state.offered.clear();
    },
  };
}

/** This tab's offers. */
export const postOffers = createPostOffers();
