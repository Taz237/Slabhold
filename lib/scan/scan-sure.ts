import { isNotSureParallel } from "@/lib/value/match-confidence";

/**
 * How sure a scan result is, in the words on the "Your card" sheet.
 * Pure. The sheet (components/scan/scan-sure.tsx) draws it. The hub says where the card came from.
 *
 *   Matched     the picture match was High (or this photo was already confirmed) and the number
 *               and version agree with the checklist. A slab whose label already settled the card
 *               counts the same way when its number and version agree, even with no picture match.
 *   Check this  the pick list was shown, or the version is not sure.
 *   Not sure    a raw card came from the text read only, or a key field is missing.
 *               The sheet then does not show a price as this card's value.
 *               A slab with a confident label is never Not sure.
 */

export const SCAN_SURE_COPY = {
  matched: "Matched",
  check: "Check this",
  unsure: "Not sure",
  photoAgrees: "The photo, the number and the version agree",
  remembered: "This photo was already matched to this card",
  fromText: "Read from the card's text",
  pickList: "We showed a few cards that fit",
  versionOpen: "The version isn't sure yet",
  offChecklist: "This version isn't on the checklist",
  photoUnsure: "The photo match wasn't sure",
  numberOff: "The number doesn't agree with the checklist",
  player: "The player wasn't read",
  year: "The year wasn't read",
  set: "The set wasn't read",
  number: "The card number wasn't read",
  yearLikely: "The year isn't sure yet",
  setLikely: "The set isn't sure yet",
  playerLikely: "The player isn't sure yet",
  labelAgrees: "The label's number and version agree",
} as const;

export type ScanSureLabel = (typeof SCAN_SURE_COPY)["matched"] | (typeof SCAN_SURE_COPY)["check"] | (typeof SCAN_SURE_COPY)["unsure"];

export type ScanSureFrom = "picture" | "memory" | "pick" | "text";

/** Where the card on the result came from. The match itself still says whether the version is sure. */
export type ScanSureHow = {
  from: ScanSureFrom;
  confidence: "High" | "Medium" | "Low" | null;
  /** "Pick your card", or the picture match's guesses, was on screen before this card. */
  pickListShown: boolean;
};

type Sureness = "sure" | "likely" | "unsure";

export type ScanSureCard = {
  playerName: string;
  yearLabel: string;
  setBrand: string;
  cardNumber: string;
  parallel: string;
  serialRun: number | null;
  sureness: Record<"player" | "year" | "set" | "number" | "parallel", Sureness>;
  parallelOptions?: readonly { name: string; serialRun?: number | null }[];
  /** Checklist versions for this card. Empty or left out: nothing to disagree with. */
  versions?: readonly { name: string }[];
  /** A slab carries a grade. Absent or null: a raw card. */
  grade?: { company: string; certNumber: string } | null;
  /** Set when this card came from one checklist row. */
  catalogId?: string | null;
  /** The player was placed by a checklist, or by sold titles. Sold titles never settle a slab. */
  playerSource?: "checklist" | "sales";
  /** The set was named by sold titles, not by the label. */
  setSource?: "sales";
  /** More than one of his cards on the checklist, when the number is still open. */
  cardChoices?: readonly unknown[];
  /** More than one set the label could be. */
  setChoices?: readonly unknown[];
  /**
   * How many checklist cards the label itself matched. Only 1 is a confident slab.
   * setNumber: set + card number. playerSetYear: player + set + year.
   * Left out: counted from the fields above, and only when those already say so.
   */
  labelMatches?: { setNumber?: number; playerSetYear?: number };
};

export type ScanSure = { label: ScanSureLabel; why: string };

function missingWhy(card: ScanSureCard): string | null {
  if (!card.playerName.trim() || card.sureness.player === "unsure") return SCAN_SURE_COPY.player;
  if (!card.yearLabel.trim() || card.sureness.year === "unsure") return SCAN_SURE_COPY.year;
  if (!card.setBrand.trim() || card.sureness.set === "unsure") return SCAN_SURE_COPY.set;
  if (!card.cardNumber.trim() || card.sureness.number === "unsure") return SCAN_SURE_COPY.number;
  return null;
}

function numberAgrees(card: ScanSureCard): boolean {
  return Boolean(card.cardNumber.trim()) && card.sureness.number === "sure";
}

/** The named version is sure and, when we have a checklist, it is on that list. */
function versionAgrees(card: Pick<ScanSureCard, "parallel" | "sureness" | "versions">): boolean {
  const parallel = card.parallel.trim();
  if (!parallel || isNotSureParallel(parallel) || card.sureness.parallel !== "sure") return false;
  const versions = card.versions ?? [];
  if (versions.length === 0) return true;
  return versions.some((row) => row.name.trim().toLowerCase() === parallel.toLowerCase());
}

/** One line for a version that isn't settled. Two named versions at one run say both names. */
export function versionFitWhy(card: Pick<ScanSureCard, "parallel" | "parallelOptions" | "serialRun" | "sureness" | "versions">): string {
  if (card.parallel.trim() && card.sureness.parallel === "sure" && (card.versions?.length ?? 0) > 0 && !versionAgrees(card)) {
    return SCAN_SURE_COPY.offChecklist;
  }
  const options = (card.parallelOptions ?? []).map((row) => row.name.trim()).filter(Boolean);
  const run = card.serialRun;
  if (options.length >= 2) {
    const runBit = run ? ` /${run}` : "";
    if (options.length === 2) return `${options[0]} and ${options[1]}${runBit} both fit this card`;
    return `${options.length} versions${run ? ` at /${run}` : ""} fit this card`;
  }
  return SCAN_SURE_COPY.versionOpen;
}

/**
 * Counts already on the card. A grader or cert is not a count: it only says the card is a slab.
 * One checklist row (catalogId) plus a label set and number is set + number.
 * A checklist player, with that set and year, is player + set + year. A sold-titles player is not.
 * Two or more choices means the label did not match exactly one card.
 */
function derivedLabelMatches(card: ScanSureCard): { setNumber: number; playerSetYear: number } {
  const many = (card.cardChoices?.length ?? 0) > 1 || (card.setChoices?.length ?? 0) > 1;
  if (many) return { setNumber: 2, playerSetYear: card.playerSource === "sales" ? 0 : 2 };
  const setFromLabel = card.setSource !== "sales" && card.sureness.set === "sure" && Boolean(card.setBrand.trim());
  const numberFromLabel = card.sureness.number === "sure" && Boolean(card.cardNumber.trim());
  const oneRow = card.catalogId != null;
  const setNumber = oneRow && setFromLabel && numberFromLabel ? 1 : 0;
  const playerFromChecklist = card.playerSource === "checklist" && card.sureness.player === "sure" && Boolean(card.playerName.trim());
  const yearFromLabel = card.sureness.year === "sure" && Boolean(card.yearLabel.trim());
  const onePlayer = oneRow || card.cardChoices?.length === 1;
  const playerSetYear = playerFromChecklist && setFromLabel && yearFromLabel && onePlayer ? 1 : 0;
  return { setNumber, playerSetYear };
}

/**
 * A slab label is confident only when it matches exactly one checklist card, by set + card number
 * or by player + set + year. A grader, a cert, or a player guessed from sold titles does not count.
 * A raw card is never this.
 */
function confidentSlab(card: ScanSureCard): boolean {
  if (!card.grade) return false;
  const told = card.labelMatches;
  const counts = told
    ? { setNumber: told.setNumber ?? 0, playerSetYear: told.playerSetYear ?? 0 }
    : derivedLabelMatches(card);
  const playerSetYear = card.playerSource === "sales" ? 0 : counts.playerSetYear;
  if (counts.setNumber > 1 || playerSetYear > 1) return false;
  return counts.setNumber === 1 || playerSetYear === 1;
}

function likelyWhy(card: ScanSureCard): string | null {
  if (card.sureness.player === "likely") return SCAN_SURE_COPY.playerLikely;
  if (card.sureness.year === "likely") return SCAN_SURE_COPY.yearLikely;
  if (card.sureness.set === "likely") return SCAN_SURE_COPY.setLikely;
  return null;
}

/**
 * The label and the one line a tap shows. Not sure wins when the read is only text or a key field
 * is missing. Check this wins when the pick list was shown or the version is open. Matched is a
 * High picture (or a photo already confirmed) whose number and version agree.
 */
export function scanSure(card: ScanSureCard, how: ScanSureHow): ScanSure {
  const slab = confidentSlab(card);
  const missing = missingWhy(card);
  // A confident slab label is never "Not sure", even when the picture match returned nothing.
  if (missing && !slab) return { label: SCAN_SURE_COPY.unsure, why: missing };
  if (how.from === "text" && !slab) return { label: SCAN_SURE_COPY.unsure, why: SCAN_SURE_COPY.fromText };
  const versionOk = versionAgrees(card);
  if (how.pickListShown || how.from === "pick" || !versionOk) {
    return { label: SCAN_SURE_COPY.check, why: versionOk ? SCAN_SURE_COPY.pickList : versionFitWhy(card) };
  }
  const pictured = (how.from === "picture" && how.confidence === "High") || how.from === "memory";
  if ((pictured || slab) && numberAgrees(card)) {
    if (!slab) {
      const likely = likelyWhy(card);
      if (likely) return { label: SCAN_SURE_COPY.check, why: likely };
    }
    return {
      label: SCAN_SURE_COPY.matched,
      why: how.from === "memory" ? SCAN_SURE_COPY.remembered : slab && how.from !== "picture" ? SCAN_SURE_COPY.labelAgrees : SCAN_SURE_COPY.photoAgrees,
    };
  }
  if (how.confidence && how.confidence !== "High") return { label: SCAN_SURE_COPY.check, why: SCAN_SURE_COPY.photoUnsure };
  return { label: SCAN_SURE_COPY.check, why: SCAN_SURE_COPY.numberOff };
}

/** Not sure never shows a dollar as this card's value. Matched and Check this still can. */
export function holdCardValue(label: ScanSureLabel): boolean {
  return label === SCAN_SURE_COPY.unsure;
}

/**
 * The card the sheet is showing, with a version the collector just picked counted as sure.
 * The match's own parallel stays open until they pick.
 */
export function sureCardFrom(
  match: ScanSureCard,
  pick: { name: string; serialRun: number | null } | null,
): ScanSureCard {
  if (!pick) return match;
  return {
    ...match,
    parallel: pick.name,
    serialRun: pick.serialRun ?? match.serialRun,
    sureness: { ...match.sureness, parallel: "sure" },
  };
}

/** A comp result that would put a dollar on screen as this card's value, or as its sales. */
export function compPricedAsValue(
  result: { status: string; medianCents?: number | null; sales?: readonly { priceCents: number }[] } | null | undefined,
  estimate: unknown,
): boolean {
  if (!result) return false;
  if (result.status === "ok") {
    if (result.medianCents != null) return true;
    return (result.sales ?? []).some((sale) => sale.priceCents > 0);
  }
  if (result.status === "split" && "groups" in result && Array.isArray(result.groups)) {
    return result.groups.some((group: { lastPriceCents?: number | null }) => group.lastPriceCents != null);
  }
  if (result.status === "none") return estimate != null;
  return false;
}

/** The hub's picture-match notes, as the label's "where this card came from". */
export function scanSureHowFrom(input: {
  source: "cardsight" | "memory" | "ocr" | "pick_list" | null;
  confidence: "High" | "Medium" | "Low" | null;
  /** The collector turned the picture's guesses down and the text reader ran. */
  rejected: boolean;
  /** "Pick your card" was the way onto this card. */
  listShown: boolean;
}): ScanSureHow {
  if (input.rejected && !input.listShown && input.source !== "pick_list") {
    return { from: "text", confidence: null, pickListShown: false };
  }
  if (input.source === "pick_list" || input.listShown) {
    return { from: "pick", confidence: input.confidence, pickListShown: true };
  }
  if (input.source === "memory") return { from: "memory", confidence: null, pickListShown: false };
  if (input.source === "cardsight") return { from: "picture", confidence: input.confidence, pickListShown: false };
  return { from: "text", confidence: null, pickListShown: false };
}
