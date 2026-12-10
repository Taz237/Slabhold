import type { ScanRead } from "./match";

/**
 * A reprint prints the original card's year, set and card #, and is worth a tiny fraction of it.
 * REPRINT, REPRINTS, REPRINTED or FACSIMILE on the card or on a slab's label say it is one. Whole words only. "RP" is not on the
 * list: it is also a relief pitcher's position, and two letters misread easily.
 */
const REPRINT_WORD = /\breprint(?:s|ed)?\b/i;
const FACSIMILE_WORD = /\bfacsimile\b/i;
/**
 * "FACSIMILE AUTOGRAPH", "FACSIMILE SIGNATURE": a signature printed on a real card, not a reprint.
 * The signature word can sit on the next line.
 */
const PRINTED_SIGNATURE = /\bfacsimile\s+(?:signatures?|autograph(?:s|ed)?|autos?)\b/gi;

/**
 * True when any line says REPRINT, REPRINTS or REPRINTED, or says FACSIMILE with no signature word
 * right after it. REPRINT anywhere wins.
 */
export function linesSayReprint(lines: readonly string[] | null | undefined): boolean {
  const text = (lines ?? []).filter((line) => typeof line === "string").join("\n");
  if (REPRINT_WORD.test(text)) return true;
  return FACSIMILE_WORD.test(text.replace(PRINTED_SIGNATURE, " "));
}

/**
 * The scan read a reprint word (linesSayReprint) on the front, the back or the slab's label. The matcher then shows
 * no card (the sheet's "We couldn't pin this one down"), nothing is searched or priced, and the
 * year, set and card # stay open: never the original card.
 */
export function readSaysReprint(read: ScanRead): boolean {
  if (linesSayReprint(read.back?.lines)) return true;
  return read.kind === "slab" ? read.label.reprint === true : linesSayReprint(read.front.lines);
}
