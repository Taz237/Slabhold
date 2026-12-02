/**
 * The Trending rail holds its height while the ranking loads, so the timeline
 * under it doesn't jump when the rail draws. When there is nothing trending,
 * that held space closed up and the whole timeline jumped instead.
 *
 * So this device remembers an empty rail. A tiny script in <head> tags
 * <html data-trending-empty> before the first paint, and CSS (globals.css)
 * then holds no space. Once the rail shows again, the note is dropped and
 * the space is held as before. Small on purpose: the root layout loads it.
 */
export const TRENDING_EMPTY_KEY = "slabhold.trending.empty";

export const TRENDING_HINT_SCRIPT = `try{if(localStorage.getItem("${TRENDING_EMPTY_KEY}")==="1")document.documentElement.dataset.trendingEmpty=""}catch(e){}`;

type HintStorage = Pick<Storage, "setItem" | "removeItem">;
type HintRoot = { dataset: Record<string, string | undefined> };

/** Call once the rail's answer is in: `shown` is whether it drew. */
export function rememberTrendingOutcome(
  shown: boolean,
  storage: HintStorage | null = browserStorage(),
  root: HintRoot | null = typeof document === "undefined" ? null : document.documentElement,
): void {
  try {
    if (shown) storage?.removeItem(TRENDING_EMPTY_KEY);
    else storage?.setItem(TRENDING_EMPTY_KEY, "1");
  } catch {
    // Storage is off (private mode). The rail still works; it just isn't remembered.
  }
  if (!root) return;
  if (shown) delete root.dataset.trendingEmpty;
  else root.dataset.trendingEmpty = "";
}

function browserStorage(): HintStorage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}
