import type { ScanMatch } from "./match";
import { missReadFromMatch, type MissRead } from "./miss-finder";
import { isPhotoHash } from "./photo-hash";
import type { PictureConfidence, ScanFeedback } from "./picture";
import { feedbackFor } from "./picture-step";

/**
 * "Not this card?" on the Your card result. The collector opens the pick list and the search.
 * A card they then pick is saved through the existing scan feedback path, as a correction.
 * No new column: was_corrected and source "pick_list" are already on scan_feedback.
 */

export const NOT_THIS_COPY = {
  link: "Not this card?",
  /** The line over the pick list. */
  body: "Tap your card, or search",
} as const;

/** The feedback row for the card they picked. Null without a photo fingerprint: nothing new is stored. */
export function correctionFeedback(input: {
  hash: string | null;
  match: Pick<ScanMatch, "playerName" | "sport" | "yearLabel" | "setBrand" | "cardNumber" | "parallel" | "grade">;
  confidence: PictureConfidence | null;
}): ScanFeedback | null {
  if (!isPhotoHash(input.hash)) return null;
  return feedbackFor({
    hash: input.hash,
    match: input.match,
    source: "pick_list",
    proposed: null,
    rejected: true,
    found: false,
    confidence: input.confidence,
  });
}

/** The pick list plus the search, filled in from the card that was wrong. Nothing is pre-picked. */
export function notThisClosest(matches: readonly ScanMatch[]): {
  read: MissRead;
  closest: { player: string; cards: ScanMatch[]; confirmed: boolean[]; correct: true };
} {
  const top = matches[0];
  return {
    read: top ? missReadFromMatch(top) : { player: "", year: "", set: "", number: "" },
    closest: {
      player: top?.playerName ?? "",
      cards: [...matches],
      confirmed: matches.map(() => false),
      correct: true,
    },
  };
}
