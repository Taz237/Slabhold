import { linkedPlayerHref } from "@/lib/players/link-href";
import { SCAN_DIRECTORY } from "@/lib/players/scan-directory";
import { nameKey } from "@/lib/scan/player-lookup";
import { cardWord } from "@/lib/scan/raw-text";
import { sitemapExcludesPlayer } from "./sitemap-exclude";

/** Boxing and MMA divisions. A card's player field sometimes holds one of these instead of a name. */
const WEIGHT_CLASS =
  /\b(?:(?:straw|atom|fly|bantam|feather|light|welter|middle|cruiser|heavy)\s*weights?|pound for pound)\b/i;

let known: Map<string, string> | null = null;

/** The player lists we ship, by nameKey. The roster file is first, so its spelling wins. */
function knownPlayers(): Map<string, string> {
  if (known) return known;
  known = new Map();
  for (const player of SCAN_DIRECTORY) {
    const key = nameKey(player.name);
    if (key && !known.has(key)) known.set(key, player.name);
  }
  return known;
}

/**
 * The name to build a /p/ link from, or null when the text doesn't look like a
 * real player. A name with a digit is never one ("Jalen Hurts 2020 Select").
 * A player our lists know is used with the listed spelling. Any other name
 * must be two to four words with no set, color or rookie word and no weight
 * class ("Light Heavyweight").
 */
export function sitemapPlayerName(raw: string | null | undefined): string | null {
  const name = (raw ?? "").trim().replace(/\s+/g, " ");
  if (!name || /\d/.test(name) || sitemapExcludesPlayer(name)) return null;
  const listed = knownPlayers().get(nameKey(name));
  if (listed) return listed;
  if (WEIGHT_CLASS.test(name)) return null;
  const words = name.split(/[\s-]+/).map((word) => word.replace(/[.'’]/g, "")).filter(Boolean);
  if (words.length < 2 || words.length > 4) return null;
  if (!words.every((word) => /^\p{L}+$/u.test(word))) return null;
  if (words.some((word) => cardWord(word))) return null;
  return name;
}

/** /p/ path for the sitemap, or null. Uses the app's own link helper, so it never points at a 404. */
export function sitemapPlayerHref(
  raw: string | null | undefined,
  sport?: string | null,
): string | null {
  const name = sitemapPlayerName(raw);
  return name ? linkedPlayerHref(name, sport) : null;
}
