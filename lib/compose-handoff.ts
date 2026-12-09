/**
 * A photo on its way to the composer (from the scan screen's "Post" button). Session only.
 * Kept apart from lib/capture.ts, which loads the scan handoff: the composer and the feed
 * read this on their first screen and need none of that.
 */
const COMPOSE_KEY = "cardflip.compose";

function storage(): Storage | null {
  try {
    if (typeof sessionStorage === "undefined") return null;
    return sessionStorage;
  } catch {
    return null;
  }
}

export function saveCompose(dataUrl: string) {
  try {
    storage()?.setItem(COMPOSE_KEY, dataUrl);
  } catch {
    // A blocked store must not crash the compose handoff.
  }
}

export function takeCompose() {
  try {
    const store = storage();
    if (!store) return null;
    const value = store.getItem(COMPOSE_KEY);
    if (value) store.removeItem(COMPOSE_KEY);
    return value;
  } catch {
    return null;
  }
}
