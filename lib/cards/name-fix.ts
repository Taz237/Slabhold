import type { IndexedDirectoryPlayer } from "@/lib/players/types";
import { normInterest } from "@/lib/social/follow-rank";
import { nameLooksWrong } from "./tidy-name";

/**
 * The one player a wrong-looking card name spells out in full, or null. Two players, half a name or
 * a near spelling is not an answer: the owner types it instead. Only ever offered, never saved for them.
 */
export function suggestedPlayer(name: string, directory: readonly IndexedDirectoryPlayer[]): string | null {
  if (!nameLooksWrong(name)) return null;
  const text = ` ${normInterest(name)} `;
  const found = directory.filter((player) => player.words.length > 1 && text.includes(` ${player.norm} `));
  // "Ken Griffey" inside "Ken Griffey Jr." is the same words: the longer name is the one printed.
  const longest = found.filter((player) => !found.some((other) => other.norm !== player.norm && ` ${other.norm} `.includes(` ${player.norm} `)));
  const names = [...new Set(longest.map((player) => player.name))];
  return names.length === 1 ? names[0] : null;
}

export const NAME_FIX_COPY = {
  looksWrong: "This name doesn't look right.",
  fix: "Fix the name",
  rename: (name: string) => `Rename to ${name}`,
} as const;
