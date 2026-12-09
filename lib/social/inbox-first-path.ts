/**
 * The two list screens that read their own rows before the site snapshot
 * (lib/social/inbox-first.ts). A message thread reads its own page and still
 * waits for the snapshot. Kept apart from the read itself, so the provider
 * can ask this on the first load and fetch the rest only on these screens.
 */
export function isInboxFirstPath(pathname: string): boolean {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  return path === "/notifications" || path === "/messages";
}
