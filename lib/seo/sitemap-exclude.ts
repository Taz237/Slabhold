import { nameKey } from "@/lib/scan/player-lookup";

/**
 * Players kept out of the sitemap: their public cards and their /p/ page.
 * Keys are nameKey() of the name, so case, dots and accents don't matter.
 */
export const SITEMAP_EXCLUDED_PLAYER_KEYS: readonly string[] = [nameKey("Andrew Painter")];

/** True when this player's cards and player page stay out of the sitemap. */
export function sitemapExcludesPlayer(name: string | null | undefined): boolean {
  const key = nameKey(name ?? "");
  return Boolean(key) && SITEMAP_EXCLUDED_PLAYER_KEYS.includes(key);
}
