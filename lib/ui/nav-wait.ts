/**
 * The thin line for a page change that takes a moment. The router keeps the
 * old page up until the new one is ready, so without a sign of life a slow
 * tap looks ignored. Only an attribute on <html> changes here: CSS draws it.
 */

/** Most page changes are done by now. A line that flashes on each one is noise. */
export const NAV_WAIT_MS = 300;
/** A page change that never lands takes its line down by itself, like a pending skeleton. */
export const NAV_WAIT_TIMEOUT_MS = 8000;

let timer: ReturnType<typeof setTimeout> | undefined;

/** The router is about to open `href`. The line shows if the page isn't there in NAV_WAIT_MS. */
export function startNavWait(win: Window, href: string): void {
  const doc = win.document;
  let url: URL;
  try {
    url = new URL(href, win.location.href);
  } catch {
    return;
  }
  // The same page with another query (a tab, a filter) is not a page change.
  if (url.origin !== win.location.origin || url.pathname === win.location.pathname) return;
  clearNavWait(doc);
  timer = setTimeout(() => {
    // The page's own skeleton is already up: that is the answer to the tap.
    if (doc.documentElement.dataset.navPending) return;
    doc.documentElement.dataset.navWait = "";
    timer = setTimeout(() => clearNavWait(doc), NAV_WAIT_TIMEOUT_MS);
  }, NAV_WAIT_MS);
}

/** The page landed, or the tap was called off. */
export function clearNavWait(doc: Document): void {
  clearTimeout(timer);
  delete doc.documentElement.dataset.navWait;
}
