import type { IndexedDirectoryPlayer } from "@/lib/players/types";
import { normInterest } from "@/lib/social/follow-rank";
import { nameLooksWrong } from "./tidy-name";

/** "Kobe Bryant / Gigi Bryant", "A & B": a second person, listed or not. "/25" is a print run. */
const TWO_NAMES = /[/&|+•·]\s*\p{L}|\s(?:and|with)\s/iu;

/**
 * The one player a wrong-looking card name spells out in full, or null. Two players, half a name or
 * a near spelling is not an answer: the owner types it instead. Only ever offered, never saved for them.
 */
export function suggestedPlayer(name: string, directory: readonly IndexedDirectoryPlayer[]): string | null {
  if (!nameLooksWrong(name) || TWO_NAMES.test(name)) return null;
  const text = ` ${normInterest(name)} `;
  const found = directory.filter((player) => player.words.length > 1 && text.includes(` ${player.norm} `));
  // "Ken Griffey" inside "Ken Griffey Jr." is the same words: the longer name is the one printed.
  const longest = found.filter((player) => !found.some((other) => other.norm !== player.norm && ` ${other.norm} `.includes(` ${player.norm} `)));
  const names = [...new Set(longest.map((player) => player.name))];
  if (names.length !== 1) return null;
  // "Tony Gwynn Jr." when only his father is listed is someone else.
  if (longest.some((player) => new RegExp(` ${player.norm} (?:jr|sr|ii|iii|iv) `).test(text))) return null;
  return names[0];
}

export const NAME_FIX_COPY = {
  looksWrong: "This name doesn't look right.",
  fix: "Fix the name",
  rename: (name: string) => `Rename to ${name}`,
} as const;
