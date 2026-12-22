import { tidyName } from "./tidy-name";

// Kept apart from tidyName, which every feed page loads: these run on fewer screens.

/**
 * Print only a card or its label has: a season in front, a card number, a print run. One alone can
 * be a real name ("2016 Chicago Cubs", "The #1 Pick"), so it takes two.
 */
const CARD_PRINT = [/^(?:19|20)\d\d(?:[-\u2013]\d\d)?\s/, /\s\(?#\s?[A-Z0-9]/i, /\s\(?\/\d{1,4}\b|\s\(\d{1,4}\/\d{1,4}\)/];

/** The saved name holds stray marks, or card details that belong in the other fields. */
export function nameLooksWrong(raw: string | null | undefined): boolean {
  const text = (raw ?? "").trim().replace(/\s+/g, " ");
  return Boolean(text) && (tidyName(text) !== text || CARD_PRINT.filter((print) => print.test(text)).length >= 2);
}

const foldWords = (text: string) => ` ${text.toLowerCase().replace(/[^\p{L}\p{N}/-]+/gu, " ").trim()} `;

/** The name already says this ("2025-26", "Topps Finest"), so a caption doesn't say it again. */
export function nameSays(name: string, detail: string): boolean {
  const words = foldWords(detail);
  return words.trim() !== "" && foldWords(name).includes(words);
}
