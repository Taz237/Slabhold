/**
 * Card names as people saved them: some came off a scan with stray marks ("*signature Selections «%")
 * or hold the whole card ("2025-26 Topps finest basketball Arrivals #A-3 VJ Edgecombe /25").
 *
 * tidyName only drops marks no name or set prints, so a clean name comes back exactly as it was.
 * It never guesses who is on the card: that is suggestedPlayer (name-fix.ts), and the owner taps it.
 */

/**
 * Marks a photo read leaves behind. Not ' . - , & / ( ) or #, which real names use, and not ® ™ or a %
 * on its own: team cards print "Detroit Tigers®", and one is called "Save %". A % beside a mark goes.
 */
const STRAY = /%?[«»‹›*^~<>{}[\]\\_=¢£€¥§¶°†‡¬][«»‹›*^~|<>{}[\]\\_=•·¢£€¥§¶°†‡¬%]*/g;
/** Between two names these are a separator someone typed ("LeBron James | Bronny James"), so only an edge one goes. */
const EDGE = /^[\s|•·]+|[\s|•·]+$/g;

export function tidyName(raw: string | null | undefined): string {
  const text = (raw ?? "").trim().replace(/\s+/g, " ");
  if (!text) return "";
  const cleaned = text.replace(STRAY, " ").replace(EDGE, "").replace(/\s+/g, " ").trim();
  // Nothing but marks: keep what was saved over showing nothing.
  return /[\p{L}\p{N}]/u.test(cleaned) ? cleaned : text;
}

/**
 * Print only a card or its label has: a season in front, a card number, a print run. One alone can
 * be a real name ("2016 Chicago Cubs", "The #1 Pick"), so it takes two.
 */
const CARD_PRINT = [/^(?:19|20)\d\d(?:-\d\d)?\s/, /\s#\s?[A-Z0-9]/i, /\s\/\d{1,4}\b/];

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
