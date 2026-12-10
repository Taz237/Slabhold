import type { ScanRead } from "./match";

/**
 * A reprint prints the original card's year, set and card #, and is worth a tiny fraction of it.
 * These words on the card or on a slab's label say it is one. Whole words only. "RP" is not on the
 * list: it is also a relief pitcher's position, and two letters misread easily.
 */
const REPRINT_WORD = /\b(?:reprint(?:s|ed)?|facsimile)\b/i;

/** True when any line says REPRINT, REPRINTS, REPRINTED or FACSIMILE. */
export function linesSayReprint(lines: readonly string[] | null | undefined): boolean {
  return (lines ?? []).some((line) => typeof line === "string" && REPRINT_WORD.test(line));
}

/**
 * The scan read a reprint word on the front, the back or the slab's label. The matcher then shows
 * no card (the sheet's "We couldn't pin this one down"), nothing is searched or priced, and the
 * year, set and card # stay open: never the original card.
 */
export function readSaysReprint(read: ScanRead): boolean {
  if (linesSayReprint(read.back?.lines)) return true;
  return read.kind === "slab" ? read.label.reprint === true : linesSayReprint(read.front.lines);
}
