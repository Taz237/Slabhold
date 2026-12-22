/**
 * The one ask a new account may see during setup: "Turn on alerts", and only in
 * the iPhone app, where the button can really ask. It comes after they follow
 * someone, never before: iOS asks once, and an ask with a reason behind it is
 * the one people say yes to. Stored per user on this device, like the tour.
 */

/** How long the screen waits to learn whether this phone can be asked. Then setup goes on. */
export const INTRO_CHECK_MS = 2500;

export function introKey(userId: string): string {
  return `slabhold.intro.seen.${userId}`;
}

type Store = Pick<Storage, "getItem" | "setItem">;

function browserStore(): Store | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function introSeen(userId: string, store: Store | null = browserStore()): boolean {
  try {
    return store?.getItem(introKey(userId)) === "1";
  } catch {
    // Storage blocked: don't hold the setup back behind an intro we can't remember.
    return true;
  }
}

export function markIntroSeen(userId: string, store: Store | null = browserStore()) {
  try {
    store?.setItem(introKey(userId), "1");
  } catch {
    // Private mode with storage off: the intro just won't be remembered.
  }
}

/**
 * In the iPhone app, on the way from the people step to the first card, for an
 * account that follows someone and hasn't seen it. With no follows there is
 * nothing to be alerted about yet: the ask after a first follow, post or like
 * (lib/push/soft-ask.ts) covers them later.
 */
export function introShows(input: { setupShown: boolean; step: string; seen: boolean; nativeApp: boolean; following: number }): boolean {
  return input.nativeApp && input.setupShown && input.step === "card" && input.following > 0 && !input.seen;
}
