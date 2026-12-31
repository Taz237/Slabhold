import { startNavWait } from "@/lib/ui/nav-wait";

/** Every page change the router starts, from a link or from code. NavMotion ends it. */
export function onRouterTransitionStart(url: string) {
  startNavWait(window, url);
}
