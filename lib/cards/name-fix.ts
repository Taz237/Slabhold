import type { IndexedDirectoryPlayer } from "@/lib/players/types";
import { normInterest } from "@/lib/social/follow-rank";
import { nameLooksWrong } from "./name-print";

/** Card words that are also in players' names ("Update", "Score", "Leaf"). Never read as a person. */
const CARD_WORDS = new Set(
  "topps panini bowman donruss prizm chrome finest select optic mosaic leaf pacific fleer score upper deck skybox hoops contenders phoenix heritage update sapphire stadium club origins certified spectra immaculate obsidian revolution court kings noir series basketball football baseball hockey soccer jersey auto autograph autographs signature signatures insert".split(" "),
);
/** After the player a label prints only this, or numbers. */
const AFTER_NAME = new Set(["rc", "rookie", "card"]);
const SUFFIX = new Set(["jr", "sr", "ii", "iii", "iv", "v", "junior", "senior"]);
/** Between two people. */
const JOINER = new Set(["and", "x", "vs", "with"]);
/** Finish and color words. One the card's own parallel doesn't have means more than the name is wrong. */
const FINISH = new Set(
  "refractor fractor xfractor holo foil shimmer wave ice mojo disco pulsar cracked speckle velocity lava superfractor gold silver black red blue green orange purple pink yellow white bronze aqua teal sepia platinum".split(" "),
);

type NamedCard = { setBrand?: string | null; parallel?: string | null };

/**
 * The one player a wrong-looking card name spells out in full, or null. Two players, half a name or
 * a near spelling is not an answer: the owner types it instead. Around the name only card words, insert
 * names and numbers can stand: never a word from another player's name, a suffix, or a finish the card
 * isn't saved as (then the parallel needs fixing too, and a rename alone would price the wrong card).
 * Only ever offered, never saved for them.
 */
export function suggestedPlayer(name: string, directory: readonly IndexedDirectoryPlayer[], card: NamedCard = {}): string | null {
  if (!nameLooksWrong(name)) return null;
  // "#A-3", "85/99" and "/25" become one number each, so they read as print and not as words.
  let text = ` ${normInterest(name.replace(/#\s?[^\s)]+|\d*\s?\/\s?\d+\b/g, " 0 ").replace(/[&/|+•·,]/g, " and "))} `;
  // The card's own set can have a name in it ("Topps x Bob Ross").
  const set = normInterest(card.setBrand ?? "");
  if (set) text = text.replaceAll(` ${set} `, " 0 ");
  const found = directory.filter((player) => player.words.length > 1 && text.includes(` ${player.norm} `));
  // "Ken Griffey" inside "Ken Griffey Jr." is the same words: the longer name is the one printed.
  const longest = found.filter((player) => !found.some((other) => other.norm !== player.norm && ` ${other.norm} `.includes(` ${player.norm} `)));
  const names = [...new Set(longest.map((player) => player.name))];
  if (names.length !== 1) return null;

  const [before, after] = text.split(` ${longest[0].norm} `).map((side) => side.trim().split(" ").filter(Boolean));
  const own = new Set(normInterest(card.parallel ?? "").split(" "));
  const rest = [...before, ...after].filter((word) => !/\d/.test(word));
  if (rest.some((word) => (JOINER.has(word) && !own.has(word)) || SUFFIX.has(word) || (FINISH.has(word) && !own.has(word)))) return null;
  if (after.some((word) => !/\d/.test(word) && !AFTER_NAME.has(word) && !own.has(word))) return null;
  const strangers = new Set(before.filter((word) => !/\d/.test(word) && !own.has(word) && !CARD_WORDS.has(word)));
  if (strangers.size && directory.some((player) => player.words.some((word) => strangers.has(word)))) return null;
  return names[0];
}

export const NAME_FIX_COPY = {
  looksWrong: "This name doesn't look right.",
  fix: "Fix the name",
  rename: (name: string) => `Rename to ${name}`,
} as const;
