import type { ChecklistProduct } from "@/lib/cards/checklists";
import type { IndexedDirectoryPlayer } from "@/lib/players/types";
import type { ScanMatch } from "./match";
import { namedCardFrom, namedKey, numberDisagreement, type NamedCard } from "./named-card";
import { picturePlan, type FeedbackSource, type PictureAnswer, type PictureConfidence, type PictureGrade, type ScanFeedback } from "./picture";

/**
 * What a scan does with the picture match's answer, in our own names. Pure: the hub
 * (components/scan/scan-hub.tsx) sends the photo and wires the result.
 */
export type PictureStep = {
  /** The front photo's fingerprint, kept so a confirmed card can be remembered for it. Null when it couldn't be read. */
  hash: string | null;
  /** A line for admins only, as the server sent it. */
  notice: string | null;
  source: "cardsight" | "memory" | "none";
  confidence: PictureConfidence | null;
  /** The scan is read as this card. Null: a list to tap, or the text reader. */
  use: NamedCard | null;
  /** Guesses to tap (at most 5), nothing preselected. Empty: none. */
  choices: NamedCard[];
  /** Parallels the answer suggested: tie-breakers only (named-card.ts). */
  hints: string[];
  /** A slab's grader, grade and cert. They win over the label's own read. */
  slab: PictureGrade | null;
};

export type PictureStepDeps = {
  directory: readonly IndexedDirectoryPlayer[];
  /** Our checklists for a card's year and set. Empty when we have none. */
  checklists: (card: NamedCard) => Promise<readonly ChecklistProduct[]>;
};

export const NO_PICTURE: Omit<PictureStep, "hash" | "notice"> = { source: "none", confidence: null, use: null, choices: [], hints: [], slab: null };

/**
 * A confident answer is the card, unless our own checklist for the same player and set has them
 * at another card #: then both are offered and neither is picked. A less sure answer is its
 * guesses to tap. No answer: nothing here, and the scan reads the text.
 */
export async function pictureStepFrom(answer: PictureAnswer, deps: PictureStepDeps): Promise<Omit<PictureStep, "hash" | "notice">> {
  if (answer.source === "none") return NO_PICTURE;
  const plan = picturePlan(answer);
  const base = {
    source: answer.source,
    confidence: answer.source === "cardsight" ? answer.confidence : null,
    hints: answer.source === "cardsight" ? answer.parallelHints : [],
    slab: answer.source === "cardsight" ? answer.grade : null,
  };
  if (plan.kind === "ocr") return { ...base, use: null, choices: [] };
  if (plan.kind === "pick") {
    const choices: NamedCard[] = [];
    for (const card of plan.cards.map((item) => namedCardFrom(item, deps.directory))) {
      if (!choices.some((seen) => namedKey(seen) === namedKey(card))) choices.push(card);
    }
    return { ...base, use: null, choices };
  }
  const named = namedCardFrom(plan.card, deps.directory);
  // A card collectors confirmed is already ours. The picture match's own card # is checked against the checklist.
  if (plan.source === "cardsight" && named.setKnown) {
    const checklists = await deps.checklists(named).catch(() => []);
    const both = numberDisagreement(named, checklists);
    if (both) return { ...base, use: null, choices: both };
  }
  return { ...base, use: named, choices: [] };
}

/**
 * The row saved when a collector adds the card: our own final answer for this photo. `source` is
 * where the card came from; `wasCorrected` says the collector ended on another card than the one
 * proposed (they searched, turned the guesses down, or changed the card). Null with no photo
 * fingerprint, or a card with no player, year or set yet.
 */
export function feedbackFor(input: {
  hash: string | null;
  match: Pick<ScanMatch, "playerName" | "sport" | "yearLabel" | "setBrand" | "cardNumber" | "parallel" | "grade">;
  source: FeedbackSource;
  proposed: NamedCard | null;
  rejected: boolean;
  found: boolean;
  confidence: PictureConfidence | null;
}): ScanFeedback | null {
  const { match } = input;
  if (!input.hash || !match.playerName.trim() || !/^\d{4}(-\d{2})?$/.test(match.yearLabel.trim()) || !match.setBrand.trim()) return null;
  const changed = Boolean(input.proposed) && namedKey(input.proposed!) !== namedKey({ playerName: match.playerName, yearLabel: match.yearLabel, setBrand: match.setBrand, cardNumber: match.cardNumber });
  return {
    hash: input.hash,
    playerName: match.playerName.trim(),
    sport: match.sport,
    yearLabel: match.yearLabel.trim(),
    setBrand: match.setBrand.trim(),
    cardNumber: match.cardNumber.trim(),
    parallel: match.parallel.trim(),
    // The grader and grade only. The cert number is one slab's own, and is never saved here.
    gradeCompany: match.grade?.company ?? "",
    grade: match.grade?.number ?? "",
    source: input.found ? "ocr" : input.source,
    wasCorrected: input.found || input.rejected || changed,
    confidence: input.confidence,
  };
}
