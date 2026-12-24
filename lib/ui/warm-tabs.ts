import type { AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { afterFirstIdle } from "./idle";

/*
 * Home, Scan and Collection render per request, so the router won't fetch
 * them ahead on its own: every tap waited on a trip to the server for a
 * page that holds nothing about the reader (the app already has the feed and
 * the cards). These fetch the whole page before the tap, so the tab opens at
 * once. Face-off, Messages and the rest keep the router's own prefetch.
 */
export const WARM_TABS = ["/", "/scan", "/collection"] as const;

/**
 * A fetched page is good for 5 minutes (Next's staleTimes.static). Asking
 * again before then costs nothing, so activity asks at most this often and a
 * page that ran out is back within the gap.
 */
export const WARM_GAP_MS = 30_000;

type PrefetchOptions = NonNullable<Parameters<AppRouterInstance["prefetch"]>[1]>;
/** The whole page with its data, as <Link prefetch={true}> asks for. */
const WHOLE_PAGE = { kind: "full" as PrefetchOptions["kind"] } satisfies PrefetchOptions;

type Prefetcher = Pick<AppRouterInstance, "prefetch">;

/** Signs that someone is using the app. An app left open on a table asks for nothing. */
const ACTIVITY = ["pointerdown", "scroll", "keydown"] as const;
const LISTEN = { capture: true, passive: true } as const;

/** True for a tab this file fetches, so its link doesn't also prefetch. */
export function warmsTab(href: string): boolean {
  return (WARM_TABS as readonly string[]).includes(href);
}

/**
 * Fetches the tabs after the first idle moment, then keeps them fresh while
 * the app is in use, and when it comes back to the front. Returns a cancel.
 */
export function keepTabsWarm(
  router: Prefetcher,
  { host = window, now = Date.now }: { host?: Window; now?: () => number } = {},
): () => void {
  let last = Number.NEGATIVE_INFINITY;
  let started = false;
  const warm = () => {
    if (!started || host.document.visibilityState === "hidden") return;
    const time = now();
    if (time - last < WARM_GAP_MS) return;
    last = time;
    for (const href of WARM_TABS) router.prefetch(href, WHOLE_PAGE);
  };
  const cancelIdle = afterFirstIdle(
    () => {
      started = true;
      warm();
    },
    host as unknown as Parameters<typeof afterFirstIdle>[1],
  );
  for (const type of ACTIVITY) host.addEventListener(type, warm, LISTEN);
  host.document.addEventListener("visibilitychange", warm);
  return () => {
    cancelIdle();
    for (const type of ACTIVITY) host.removeEventListener(type, warm, LISTEN);
    host.document.removeEventListener("visibilitychange", warm);
  };
}
