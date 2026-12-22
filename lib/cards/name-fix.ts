import type { IndexedDirectoryPlayer } from "@/lib/players/types";
import { normInterest } from "@/lib/social/follow-rank";
import { nameLooksWrong } from "./name-print";

/** Words a card or its label puts right in front of the player. Anything else there could be another person. */
const BEFORE_NAME = new Set(
  "topps panini bowman donruss prizm chrome finest select optic mosaic leaf pacific fleer score upper deck skybox hoops contenders phoenix heritage update sapphire stadium club origins certified spectra immaculate obsidian revolution basketball football baseball hockey soccer refractor rookie rc auto autograph".split(" "),
);

/**
 * The one player a wrong-looking card name spells out in full, or null. Two players, half a name or
 * a near spelling is not an answer: the owner types it instead. So the name has to stand alone: card
 * print or nothing on each side of it, never a word that could be a suffix or another person. Only ever offered, never saved for them.
 */
export function suggestedPlayer(name: string, directory: readonly IndexedDirectoryPlayer[]): string | null {
  if (!nameLooksWrong(name)) return null;
  // "#A-3" and "/25" become one number each, so they read as print and not as words.
  const text = ` ${normInterest(name.replace(/#\s?\S+|\/\s?\d+\b/g, " 0 ").replace(/[&/|+•·,]/g, " and "))} `;
  const found = directory.filter((player) => player.words.length > 1 && text.includes(` ${player.norm} `));
  // "Ken Griffey" inside "Ken Griffey Jr." is the same words: the longer name is the one printed.
  const longest = found.filter((player) => !found.some((other) => other.norm !== player.norm && ` ${other.norm} `.includes(` ${player.norm} `)));
  const names = [...new Set(longest.map((player) => player.name))];
  if (names.length !== 1) return null;
  const [before, after] = text.split(` ${longest[0].norm} `).map((side) => side.trim().split(" "));
  const print = (word: string) => word === "" || /\d/.test(word) || BEFORE_NAME.has(word);
  // Two words in a row that aren't card words could be another person, wherever they sit.
  const maybePerson = before.some((word, index) => index > 0 && !print(word) && !print(before[index - 1]));
  const standsAlone = print(before[before.length - 1]) && !maybePerson && after.every((word) => word === "" || /\d/.test(word));
  return standsAlone ? names[0] : null;
}

export const NAME_FIX_COPY = {
  looksWrong: "This name doesn't look right.",
  fix: "Fix the name",
  rename: (name: string) => `Rename to ${name}`,
} as const;
