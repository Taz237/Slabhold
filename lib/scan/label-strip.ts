import type { IndexedDirectoryPlayer } from "@/lib/players/types";
import { slabLabelOf, type ScanCapture } from "./session";
import { looksLikeSlabLabel, readSlabLabel, type SlabLabelRead } from "./slab-label";

/**
 * A slab is read from its label, and only its label. The phone reads the whole slab, so the
 * words on the card inside the case (the player's name again, the team, "RATED ROOKIE") come
 * back among the lines. It also says where each line sat. This settles that once, on the phone,
 * before anything reads the card, into plain lines the phone and the server read the same way:
 *
 * - A read that is plainly a slab is called one, whatever the shape said (its barcode's cert, a
 *   big-four grader with a grade or a cert, or a label's year line with grade words like
 *   "GEM MT" and the grade's number or a cert, however the rows were read). A card is never
 *   called raw on its shape alone.
 * - With each line's place known, only the label strip's lines are kept (`labelOnly`).
 * - A line the label's variety came from that the phone doubted marks the read (`labelUnsure`),
 *   so the parallel is asked, never called sure.
 * - A variety line that starts at the label's left edge, with its other lines, has no word hidden
 *   before it (`labelMargin`): "STARS" there is not a cut-off "RED STARS".
 *
 * An older app build sends no places: its lines are left as they are, and the label reader sets
 * aside the lines outside the label's own block instead (slab-label.ts).
 */

/** The top share of the crop where a slab's label sits (CardTextReader.labelStrip). */
export const LABEL_STRIP = 0.22;
/** A label line may sit this far below the strip: a tall label, a crop a little off. The card's own print starts lower. */
const STRIP_SLACK = 0.03;
/** A line starts at the label's left edge when it is within this share of the crop's width of the leftmost line. */
const MARGIN_SLACK = 0.04;
/** Under this, Vision itself was unsure of the line (CardTextReader.voteBelowConfidence). */
export const UNSURE_BELOW = 0.5;

/** The graders whose name on a line, beside a grade or a cert, makes a card-shaped crop a slab. */
const BIG_FOUR = new Set(["PSA", "BGS", "SGC", "CGC"]);

/** A grade as a label prints it on a line of its own: the words, then the number. No card prints this. */
const GRADE_WORDS_LINE = /^(?:GEM[\s-]*(?:MT|MINT)|PRISTINE|MINT|NM[\s-]*MT\+?|EX[\s-]*MT)\s+(?:10|[1-9](?:\.5)?)$/i;

/**
 * Grade words no card prints: with a label's year line and the grade's number or a cert, the read
 * is a slab's. A real PSA label prints them on a row of their own ("GEM MT") with the number on
 * the row under it ("10"), and the phone can read the rows across ("PUKA NACUA GEM MT", "STARS 10").
 */
const LABEL_GRADE_WORDS = new Set(["GEM MT", "GEM-MT", "GEM MINT", "PRISTINE", "NM-MT", "NM-MT+", "NM/MT", "NM/MT+", "NM MT", "EX-MT", "EX-MT+", "VG-EX", "VG-EX+"]);
/** "MINT" is a word a card can print too (a team, a set): it needs both the number and a cert beside it. */
const MINT_WORDS = new Set(["MINT", "MINT+"]);

/** A label's year line and its grade words, wherever its number sits: on the same line, the next row, or the end of another. */
function gradeWordsSayLabel(label: SlabLabelRead): boolean {
  if (!label.yearLabel || !label.gradeWords) return false;
  if (LABEL_GRADE_WORDS.has(label.gradeWords)) return Boolean(label.gradeNumberRead || label.certNumber);
  return MINT_WORDS.has(label.gradeWords) && Boolean(label.gradeNumberRead && label.certNumber);
}

/** The read is a slab's, though the shape said card (a tilted or close-cropped slab). */
function readsAsSlab(capture: ScanCapture): boolean {
  if (capture.cert) return true;
  const label = readSlabLabel(capture.lines);
  if (label.hasSubgrades) return true;
  if (BIG_FOUR.has(label.grader) && Boolean(label.certNumber || label.gradeNumber || label.gradeChoices)) return true;
  // The grader's logo didn't read: a label's year line and its grade words still say slab. Its
  // grader is then asked ("Which grader?"), never guessed, and it is never priced as a raw card.
  if (label.yearLabel && capture.lines.some((line) => GRADE_WORDS_LINE.test(line.replace(/\s+/g, " ").trim()))) return true;
  return gradeWordsSayLabel(label);
}

/** The lines are a label's: a grader, a grade, a cert, or the year and set. */
function isLabel(lines: readonly string[]): boolean {
  const label = readSlabLabel(lines);
  return Boolean(label.grader || label.gradeNumber || label.gradeChoices || label.authentic || label.certNumber || label.hasSubgrades || (label.yearLabel && label.setName));
}

const realWords = (text: string) => text.toUpperCase().split(/[^A-Z]+/).filter((word) => word.length >= 3);

/**
 * The phone doubted this line: Vision was unsure of it, or another of its readings has every
 * word of this one and more ("RED STARS" beside "STARS"), so part of the line may be missing.
 */
function doubted(text: string, confidence: number | undefined, alternates: readonly string[] | undefined): boolean {
  if (confidence != null && confidence < UNSURE_BELOW) return true;
  const own = realWords(text);
  return (alternates ?? []).some((other) => {
    const words = realWords(other);
    return words.length > own.length && own.every((word) => words.includes(word));
  });
}

/** One entry per line, or null when the list doesn't line up with the lines. */
function aligned<T>(list: readonly T[] | null | undefined, count: number): readonly T[] | null {
  return Array.isArray(list) && list.length === count ? list : null;
}

/**
 * The capture with the slab settled (see the top of this file), and the phone-only line details
 * taken off. A raw card, and a slab from a build that sends no places, come back with the same lines.
 */
export function withLabelStrip(capture: ScanCapture, directory: readonly IndexedDirectoryPlayer[]): ScanCapture {
  const { boxes, confidences, sources, ...plain } = capture;
  const count = capture.lines.length;
  const slab = capture.kind === "slab" || (capture.kind === null && looksLikeSlabLabel(capture.lines)) || readsAsSlab(capture);
  if (!slab) return plain;
  const settled: ScanCapture = plain.kind === "slab" ? plain : { ...plain, kind: "slab" };
  const where = aligned(boxes, count);
  // The collector's own lines (a picked version or grader) are not the phone's: nothing to narrow.
  if (!where || capture.labelOnly || capture.versionLine || capture.gradeLine || capture.pickedLines?.length) return settled;

  const passes = aligned(sources, count);
  const middle = (box: readonly number[]) => box[1] + box[3] / 2;
  const top = capture.lines.map((_, index) => passes?.[index] === "label" || middle(where[index]) >= 1 - LABEL_STRIP - STRIP_SLACK);
  // A slab shot upside down has its label at the bottom of the crop.
  const bottom = capture.lines.map((_, index) => middle(where[index]) <= LABEL_STRIP + STRIP_SLACK);
  const pick = (keep: readonly boolean[]) => capture.lines.filter((_, index) => keep[index]);
  const keep = isLabel(pick(top)) ? top : isLabel(pick(bottom)) ? bottom : null;
  // No label where one should be (it didn't read, or the crop isn't the slab): the lines stay.
  if (!keep) return settled;

  const sure = aligned(confidences, count);
  const others = aligned(capture.alternates, count);
  const kept = capture.lines.flatMap((_, index) => (keep[index] ? [index] : []));
  const unsure = kept.map((index) => doubted(capture.lines[index], sure?.[index], others?.[index]));
  const narrowed: ScanCapture = {
    ...settled,
    lines: kept.map((index) => capture.lines[index]),
    ...(others ? { alternates: kept.map((index) => others[index]) } : {}),
    labelOnly: true,
  };
  // Where the label's lines start: its left edge (the right edge on a label shot upside down). A
  // variety line that starts in from it may have a word hidden before it.
  const start = (index: number) => (keep === top ? where[index][0] : 1 - (where[index][0] + where[index][2]));
  const margin = Math.min(...kept.map(start));
  const indented = kept.map((index) => start(index) - margin > MARGIN_SLACK);
  const label = slabLabelOf(narrowed, directory, unsure, indented);
  return {
    ...narrowed,
    ...(label.varietyUnsure ? { labelUnsure: true } : {}),
    ...(label.varietyText && !label.varietyIndented ? { labelMargin: true } : {}),
  };
}
