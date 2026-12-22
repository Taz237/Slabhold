import type { IndexedDirectoryPlayer } from "@/lib/players/types";
import { normInterest } from "@/lib/social/follow-rank";
import { nameLooksWrong } from "./name-print";
import { PARALLELS_BY_SET } from "./parallels";

/** Words any label prints. They say nothing about which version it is. */
const CARD_WORDS = new Set("panini series basketball football baseball hockey soccer insert card rookie rc".split(" "));
/** Set words. One the card isn't saved under means the set is wrong too. */
const SET_WORDS = new Set(
  "topps bowman donruss prizm chrome finest select optic mosaic leaf pacific fleer score upper deck skybox hoops contenders phoenix heritage update sapphire stadium club origins certified spectra immaculate obsidian revolution court kings noir absolute flawless chronicles inception".split(" "),
);
const AUTO_WORDS = new Set("auto autos autograph autographs signature signatures signed".split(" "));
const RELIC_WORDS = new Set("jersey patch relic memorabilia".split(" "));
/** After the player a label prints only these, or numbers. */
const AFTER_NAME = new Set(["rc", "rookie", "card"]);
const SUFFIX = new Set(["jr", "sr", "ii", "iii", "iv", "v", "junior", "senior"]);
/** Between two people. */
const JOINER = new Set(["and", "x", "vs", "with"]);

const wordsOf = (text: string | null | undefined) => normInterest(text ?? "").split(" ").filter(Boolean);

/** Every word a parallel is named with, from the app's own lists, and the case-hit inserts saved as one. */
const PARALLEL_WORDS = new Set(
  [...Object.values(PARALLELS_BY_SET).flat(), "kaboom", "downtown", "color blast", "xfractor", "superfractor", "holofoil", "foilboard", "rainbow", "magenta", "teal", "aqua", "bronze", "sepia", "platinum", "camo", "zebra", "tiger", "neon", "scope", "snakeskin"].flatMap(wordsOf).filter((word) => word !== "base" && !CARD_WORDS.has(word) && !/\d/.test(word)),
);

export type NamedCard = { setBrand: string; parallel: string; serialRun?: number | null; isAuto?: boolean; isRelic?: boolean };

/**
 * The one player a wrong-looking card name spells out in full, or null. Two players, half a name or
 * a near spelling is not an answer: the owner types it instead. The name has to stand alone, with card
 * print right in front of it and nothing but print behind. And everything the name says about the
 * version (set, parallel, print run, auto, patch) has to be saved on the card already: when it isn't,
 * a rename alone would price another card, so the owner gets the editor.
 * Only ever offered, never saved for them.
 */
export function suggestedPlayer(name: string, directory: readonly IndexedDirectoryPlayer[], card: NamedCard): string | null {
  if (!nameLooksWrong(name)) return null;
  const runs = [...name.matchAll(/\/\s?(\d+)\b/g)].map((match) => Number(match[1]));
  if (runs.some((run) => run !== card.serialRun)) return null;
  // "#A-3", "85/99" and "/25" become one number each, so they read as print and not as words.
  let text = ` ${normInterest(name.replace(/#\s?[^\s)]+|\d*\s?\/\s?\d+\b/g, " 0 ").replace(/[&/|+•·,]/g, " and "))} `;
  // The card's own set can have a name in it ("Topps x Bob Ross").
  const set = normInterest(card.setBrand);
  if (set) text = text.replaceAll(` ${set} `, " 0 ");
  const found = directory.filter((player) => player.words.length > 1 && text.includes(` ${player.norm} `));
  // "Ken Griffey" inside "Ken Griffey Jr." is the same words: the longer name is the one printed.
  const longest = found.filter((player) => !found.some((other) => other.norm !== player.norm && ` ${other.norm} `.includes(` ${player.norm} `)));
  const names = [...new Set(longest.map((player) => player.name))];
  if (names.length !== 1) return null;

  const [before, after] = text.split(` ${longest[0].norm} `).map((side) => side.trim().split(" ").filter(Boolean));
  const own = new Set([...wordsOf(card.parallel), ...wordsOf(card.setBrand)]);
  const number = (word: string) => /\d/.test(word);
  const print = (word: string) => number(word) || own.has(word) || CARD_WORDS.has(word) || SET_WORDS.has(word) || AUTO_WORDS.has(word) || RELIC_WORDS.has(word);
  const said = [...before, ...after].filter((word) => !number(word) && !own.has(word));
  if (said.some((word) => JOINER.has(word) || SUFFIX.has(word) || SET_WORDS.has(word) || PARALLEL_WORDS.has(word))) return null;
  if (said.some((word) => AUTO_WORDS.has(word)) && !card.isAuto) return null;
  if (said.some((word) => RELIC_WORDS.has(word)) && !card.isRelic) return null;
  // A word right against the name, or two strange ones in a row, could be another person.
  if (before.length && !print(before[before.length - 1])) return null;
  if (after.some((word) => !number(word) && !AFTER_NAME.has(word) && !own.has(word))) return null;
  const strangers = new Set(before.filter((word) => !print(word)));
  if (strangers.size && directory.some((player) => player.words.some((word) => strangers.has(word)))) return null;
  return names[0];
}

export const NAME_FIX_COPY = {
  looksWrong: "This name doesn't look right.",
  fix: "Fix the name",
  rename: (name: string) => `Rename to ${name}`,
} as const;
