/** Words only, so the title match can use them in the browser without the checklist code. */

/** Lowercase words with no marks: "Let's Go!" and "LETS GO" are one. */
export function plainWords(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f'’]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** The text has this phrase as whole words. `phrase` is already plainWords. */
export function saysPhrase(text: string, phrase: string): boolean {
  return phrase !== "" && ` ${plainWords(text)} `.includes(` ${phrase} `);
}
