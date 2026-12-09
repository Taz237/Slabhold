/**
 * The screens that read their own first screen before the site snapshot
 * (lib/social/screen-first.ts): a message thread, your profile and someone's
 * profile. Their sub-pages (cards, followers) are not. Kept apart from the
 * read itself, so the provider can ask this on the first load and fetch the
 * rest only on these screens.
 */
export function isScreenFirstPath(pathname: string): boolean {
  return /^\/(profile|(u|messages)\/[^/]+)\/*$/.test(pathname);
}
