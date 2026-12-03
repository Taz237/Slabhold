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

/**
 * A device that has never opened Home has nothing remembered, so its first
 * load held the rail's space and the timeline jumped when there was nothing
 * trending. On a full page load the server already knows (the rail's own
 * cached read), so Home says so before the timeline paints. The server's
 * answer wins over what this device remembered. The rail itself is never
 * hidden: only the space held for it while it loads.
 */
export function trendingUpFrontScript(trending: boolean): string {
  return `try{var d=document.documentElement.dataset;${trending ? "delete d.trendingEmpty" : 'd.trendingEmpty=""'}}catch(e){}`;
}

/** Long enough for a cached answer, short enough that Home never waits on a cold read. */
export const TRENDING_UP_FRONT_MS = 300;

/**
 * The script for this request, or null to leave it to the device's memory:
 * a signed-out visitor, a visit from inside the app, a failed read, or a slow one.
 */
export async function trendingUpFront(input: {
  fullLoad: boolean;
  signedIn: boolean;
  read: () => Promise<readonly unknown[]>;
  shows: (items: readonly unknown[]) => boolean;
  timeoutMs?: number;
}): Promise<string | null> {
  if (!input.fullLoad || !input.signedIn) return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const slow = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), input.timeoutMs ?? TRENDING_UP_FRONT_MS);
    });
    const items = await Promise.race([input.read(), slow]);
    return items ? trendingUpFrontScript(input.shows(items)) : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
