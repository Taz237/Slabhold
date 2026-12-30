import type { ConfirmSheetState } from "@/components/scan/confirm-sheet";
import type { IndexedDirectoryPlayer } from "@/lib/players/types";
import type { CasedCard, ScanMatchResult, ScanRead } from "./match";
import { readAsNamed, type NamedCard } from "./named-card";
import type { PictureGrade } from "./picture";
import { withNativeBorder, type PhotoLook } from "./photo-look";
import { findPlayers, readRawCardText } from "./raw-text";
import { withPrintedProduct } from "./printed-product";
import { looksLikeSlabLabel, printsGrading, readSlabLabel, type SlabLabelRead } from "./slab-label";

export { HUB_COPY, addCardScanHref } from "./entry";

/**
 * One scan, from capture to the sheet. Pure: the hub (components/scan/scan-hub.tsx)
 * wires it to the camera, the catalog and the router.
 */

/** What the native scanner sends back (lib/ios/scanner.ts). */
export type ScanCapture = {
  /** OCR lines, top to bottom. */
  lines: string[];
  /** A raw card's back, when the scanner asked for it. */
  backLines: string[] | null;
  /** The photo that is saved and shown, as a data URL: whole, never cut into the card or its slab. */
  image: string | null;
  /**
   * The tight crop to read a color or a match from, when the phone sent one (photoToRead). `image`
   * can have a table or a toploader around the card. Never saved, never shown.
   */
  readImage?: string | null;
  /** The back's straightened crop, when the camera took the back too. Only the reveal shows it. */
  backImage?: string | null;
  /** The phone's camera asked for the back (front then back), and it was taken or skipped. */
  backAsked?: boolean;
  /** The scanner's guess from the shape. Null when it couldn't tell. */
  kind: "card" | "slab" | null;
  /** The version the collector picked for a slab whose label named none, as the line it was added as. */
  versionLine?: string | null;
  /** The card the collector picked from the closest choices, as the two front lines it was added as (closest.ts). */
  pickedLines?: string[] | null;
  /** The border's color name from the photo (pink, red, purple...), read on the phone. Null when unclear. */
  border?: string | null;
  /** The photo's look (border color, rainbow sheen), read from `photoToRead` on the phone. Null when unclear. */
  look?: PhotoLook | null;
  /** Each line's next best readings, same order as `lines`. Only ever used to fill an open field (alternates.ts). */
  alternates?: string[][] | null;
  /** The same for `backLines`. */
  backAlternates?: string[][] | null;
  /** A slab's cert number from its barcode. Only ever the cert, never the card #. */
  cert?: string | null;
  /**
   * Phone only, one entry per line in `lines`: where the line sits in the straightened crop
   * ([x, y, width, height], 0...1, origin bottom left), how sure Vision was (0...1), and which
   * pass read it. An older app build sends none. They are settled into `lines` once, before
   * anything reads the card (label-strip.ts), and never sent on.
   */
  boxes?: number[][] | null;
  confidences?: number[] | null;
  sources?: string[] | null;
  /** A slab whose `lines` were narrowed to its label strip: no word of the card inside the case is among them. */
  labelOnly?: boolean;
  /** A label line that names the card was read unsure (Vision's own doubt, or its passes disagree on the words). */
  labelUnsure?: boolean;
  /**
   * The phone placed every line the label's variety came from at the label's left edge, where its
   * year and player lines start: no word before it is hidden ("STARS" is not a cut-off "RED STARS").
   */
  labelMargin?: boolean;
  /** The grader or grade the collector picked ("Which grader?"), as the line it was added as. */
  gradeLine?: string | null;
  /**
   * The card this scan was told (lib/scan/named-card.ts): the picture match's answer, a card
   * collectors already confirmed for this photo, or the guess the collector tapped. The scan is
   * read as that card; the checklist, the serial number and the color words still decide the rest.
   */
  named?: NamedCard | null;
  /** A slab's grader, grade and cert as the picture match read them. They win over the label's own read, which stays as the backup. */
  slabRead?: PictureGrade | null;
};

/** The picture to read a color or a match from: the phone's tight crop, else the card's own photo (an older app build, the web). */
export function photoToRead(capture: Pick<ScanCapture, "image" | "readImage">): string | null {
  return capture.readImage ?? capture.image;
}

/**
 * A slab's label as this capture reads it. The label is gold: the line that names a player we
 * know is the player line, wherever it sits. Roster-file players only: a wider-list name never
 * picks which label line is the player's. `unsure`: one flag per line the phone doubted.
 */
export function slabLabelOf(capture: ScanCapture, directory: readonly IndexedDirectoryPlayer[], unsure?: readonly boolean[], indented?: readonly boolean[]): SlabLabelRead {
  const playerScore = (line: string) => findPlayers([line], directory).find((hit) => !hit.more)?.score ?? 0;
  const label = readSlabLabel(capture.lines, {
    playerScore,
    ...(capture.labelOnly ? { labelOnly: true } : {}),
    ...(capture.versionLine ? { version: capture.versionLine } : {}),
    ...(unsure ? { unsure } : {}),
    ...(indented ? { indented } : {}),
  });
  if (label.versionPicked) return label;
  if (capture.labelMargin && capture.labelOnly) label.varietyAtMargin = true;
  if (capture.labelUnsure) label.varietyUnsure = true;
  // The collector's own grade line ("Which grader?") says nothing of how well the label read: a
  // label that printed no grade of its own (cut off, half covered) keeps its parallel in doubt.
  if (capture.gradeLine) {
    const lines = [...capture.lines];
    const at = lines.indexOf(capture.gradeLine);
    if (at >= 0) lines.splice(at, 1);
    const own = readSlabLabel(lines, capture.labelOnly ? { labelOnly: true } : {});
    if (!own.gradeNumber && !own.authentic && !own.gradeChoices) label.varietyUnsure = true;
  }
  return label;
}

/** The phone's own lines: what the collector picked on the sheet ("PSA 10", "SILVER") was not printed. */
function printedLines(capture: ScanCapture): string[] {
  const lines = [...capture.lines];
  for (const picked of [capture.gradeLine, capture.versionLine]) {
    const at = picked ? lines.lastIndexOf(picked) : -1;
    if (at >= 0) lines.splice(at, 1);
  }
  return lines;
}

/**
 * A slab whose grading label didn't read at all (glare, a tight crop, a label out of the frame): no
 * grader, grade words or cert, and no whole year, set and player either. Its lines are then the
 * card's own print, so it is read as the card it is, in its case. Null when any of the label read:
 * the label is gold, and what it left out is asked.
 */
function casedCardOf(capture: ScanCapture, directory: readonly IndexedDirectoryPlayer[]): CasedCard | null {
  const label = slabLabelOf({ ...capture, lines: printedLines(capture), gradeLine: null, versionLine: null }, directory);
  if (printsGrading(label)) return null;
  const named = findPlayers([label.playerText], directory).some((hit) => !hit.more);
  if (label.yearLabel && (label.setName || label.setText) && label.playerText && (named || label.cardNumber)) return null;
  // Only the grade the collector picked. A number alone on a card is a jersey, never a grade.
  const grade = readSlabLabel(capture.gradeLine ? [capture.gradeLine] : []);
  return {
    grade: {
      company: grade.grader,
      number: grade.gradeNumber,
      qualifier: grade.gradeQualifier,
      certNumber: capture.cert || "",
      authentic: grade.authentic,
      autoGrade: grade.autoGrade,
      ...(grade.gradeChoices ? { choices: grade.gradeChoices } : {}),
    },
    ...(capture.versionLine ? { version: capture.versionLine } : {}),
  };
}

/**
 * The scanner's slab or card call wins; with no call, a label-looking read is a slab. A card the
 * scan was told (the picture match, a confirmed photo, a tapped guess) is then read as that card.
 */
export function scanReadFrom(capture: ScanCapture, directory: readonly IndexedDirectoryPlayer[]): ScanRead {
  const read = textReadFrom(capture, directory);
  return capture.named || capture.slabRead ? readAsNamed(read, capture, directory) : read;
}

/** What the card's own text says, with nothing told. */
function textReadFrom(capture: ScanCapture, directory: readonly IndexedDirectoryPlayer[]): ScanRead {
  const ownSlab = capture.kind === "slab" || (capture.kind === null && looksLikeSlabLabel(capture.lines));
  const slab = ownSlab || Boolean(capture.slabRead);
  // Only the scanner's own slab, and only while nobody told us the card: a told card is already known,
  // and a slab only the picture match saw keeps the rules just below.
  const cased = ownSlab && !capture.named ? casedCardOf(capture, directory) : null;
  if (slab && !cased) {
    const label = slabLabelOf(capture, directory);
    // The picture match saw a slab the camera took for a card: the lines are the whole card's, so
    // no version is read from them. It is asked, never named.
    if (!ownSlab) {
      label.varietyText = "";
      label.varietyUnsure = true;
    }
    // The barcode's cert fills the cert when the label's own wasn't read. It is never the card #.
    if (!label.certNumber && capture.cert) label.certNumber = capture.cert;
    if (label.certNumber && label.cardNumber.replace(/\D/g, "") === label.certNumber.replace(/\D/g, "")) label.cardNumber = "";
    // The back through the case: a printed "No. 47" fills a card # the label didn't give.
    return { kind: "slab", label, back: capture.backLines?.length ? readRawCardText(capture.backLines, directory, { side: "back" }) : null };
  }
  const front = readRawCardText(cased ? printedLines(capture) : capture.lines, directory, { side: "front" });
  const back = capture.backLines ? readRawCardText(capture.backLines, directory, { side: "back" }) : null;
  return {
    kind: "raw",
    ...withPrintedProduct(front, back),
    border: capture.border ?? null,
    look: withNativeBorder(capture.look ?? null, capture.border),
    ...(cased ? { cased } : {}),
  };
}

/** Null result: the search itself failed. Offline says so on the sheet. */
export function sheetStateFrom(result: ScanMatchResult | null, online: boolean): ConfirmSheetState {
  if (!result) return { kind: "none", offline: !online };
  if (result.matches.length === 0) return { kind: "none", offline: false, ...(result.unpinned ? { unpinned: true } : {}) };
  return { kind: "ready", matches: result.matches };
}

/**
 * The collector said who graded the slab ("Which grader?"), or its grade: the same scan, read
 * again as if the label printed it ("PSA", "PSA 9") on a line of its own. A second pick replaces
 * the first. An empty pick takes the line back off.
 */
export function withGradeLine<T extends { lines: string[]; gradeLine?: string | null }>(capture: T, grade: string): T {
  const line = grade.replace(/\s+/g, " ").trim().toUpperCase();
  const lines = [...capture.lines];
  if (capture.gradeLine) {
    const at = lines.indexOf(capture.gradeLine);
    if (at >= 0) lines.splice(at, 1);
  }
  if (!line) return { ...capture, lines, gradeLine: null };
  // First, so the label's own block still ends where it ended: no line is pushed outside it.
  return { ...capture, lines: [line, ...lines], gradeLine: line };
}

/**
 * The collector picked the slab's version on the sheet: the same scan, read again as if the label
 * printed it ("X-FRACTOR" as its own line). A second pick replaces the first. An empty pick
 * takes the line back off.
 */
export function withVersionLine<T extends { lines: string[]; versionLine?: string | null }>(capture: T, version: string): T {
  const line = version.replace(/\s+/g, " ").trim().toUpperCase();
  const lines = [...capture.lines];
  if (capture.versionLine) {
    const at = lines.lastIndexOf(capture.versionLine);
    if (at >= 0) lines.splice(at, 1);
  }
  if (!line) return { ...capture, lines, versionLine: null };
  return { ...capture, lines: [...lines, line], versionLine: line };
}
