import type { ChecklistProduct } from "@/lib/cards/checklists";
import type { IndexedDirectoryPlayer } from "@/lib/players/types";
import { decideHolidayNumber, holidayProductName, holidaySignalsFor } from "./holiday-number";
import type { ScanMatch } from "./match";
import { namedCardFrom, namedKey, numberDisagreement, type NamedCard } from "./named-card";
import { memoryForHash } from "./photo-memory/session";
import { PICK_LIST_MAX, picturePlan, type FeedbackSource, type PictureAnswer, type PictureConfidence, type PictureGrade, type ScanFeedback } from "./picture";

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
  /** Words the phone read on the card, when this call has them. A serial and a colour live here. */
  lines?: readonly string[];
};

export const NO_PICTURE: Omit<PictureStep, "hash" | "notice"> = { source: "none", confidence: null, use: null, choices: [], hints: [], slab: null };

/**
 * Topps Holiday H48 and HC48, when this card is that pair. One card when the
 * photo shows which, both when it doesn't, null when this isn't that pair.
 * The set name on the result is Topps Holiday either way.
 */
async function holidayChoice(card: NamedCard, hints: readonly string[], lines: readonly string[], deps: PictureStepDeps): Promise<NamedCard[] | null> {
  const product = holidayProductName(card.setBrand);
  if (!product) return null;
  const checklists = await deps.checklists({ ...card, setBrand: product, setKnown: true }).catch(() => []);
  const decision = decideHolidayNumber(card, holidaySignalsFor(card, hints, lines, deps.directory), checklists);
  if (decision.kind === "leave") return null;
  const as = (cardNumber: string, insertName?: string): NamedCard => ({
    ...card,
    setBrand: product,
    setKnown: true,
    cardNumber,
    ...(insertName ? { insertName } : {}),
  });
  if (decision.kind === "both") return [as(decision.base), as(decision.chrome, "Chrome")];
  return [as(decision.cardNumber)];
}

/**
 * A confident answer is the card, unless our own checklist for the same player and set has them
 * at another card #: then both are offered and neither is picked. Topps Holiday is the
 * exception that still looks chrome: H48 with a chrome, refractor or chrome-only serial
 * is HC48, and an unclear one offers both. A less sure answer is its guesses to tap.
 * No answer: nothing here, and the scan reads the text.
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
  const lines = deps.lines ?? [];
  if (plan.kind === "ocr") return { ...base, use: null, choices: [] };
  if (plan.kind === "pick") {
    const choices: NamedCard[] = [];
    for (const item of plan.cards) {
      const named = namedCardFrom(item, deps.directory);
      const holiday = await holidayChoice(named, base.hints, lines, deps);
      for (const card of holiday ?? [named]) {
        if (!choices.some((seen) => namedKey(seen) === namedKey(card))) choices.push(card);
      }
    }
    return { ...base, use: null, choices: choices.slice(0, PICK_LIST_MAX) };
  }
  const named = namedCardFrom(plan.card, deps.directory);
  // A card collectors confirmed is already ours. The picture match's own card # is checked against the checklist.
  if (plan.source === "cardsight") {
    const holiday = await holidayChoice(named, base.hints, lines, deps);
    if (holiday && holiday.length > 1) return { ...base, use: null, choices: holiday };
    const chosen = holiday?.[0] ?? named;
    if (chosen.setKnown) {
      const checklists = await deps.checklists(chosen).catch(() => []);
      const both = numberDisagreement(chosen, checklists);
      if (both) return { ...base, use: null, choices: both };
    }
    return { ...base, use: chosen, choices: [] };
  }
  return { ...base, use: named, choices: [] };
}

/**
 * The picture step ran before the phone's own read was in hand. Once the lines are here, a
 * Holiday number can still move: a /50 or a refractor on the card is the chrome card, and a
 * mix of signals is both numbers, nothing picked.
 */
export async function refineHolidayStep(
  step: Omit<PictureStep, "hash" | "notice">,
  lines: readonly string[],
  deps: PictureStepDeps,
): Promise<Omit<PictureStep, "hash" | "notice">> {
  if (step.source !== "cardsight" || !step.use || lines.length === 0 || !holidayProductName(step.use.setBrand)) return step;
  const holiday = await holidayChoice(step.use, step.hints, lines, deps);
  if (!holiday) return step;
  if (holiday.length > 1) return { ...step, use: null, choices: holiday };
  return namedKey(holiday[0]) === namedKey(step.use) ? step : { ...step, use: holiday[0] };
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
  let memory: ReturnType<typeof memoryForHash> = null;
  try {
    memory = memoryForHash(input.hash);
  } catch {
    memory = null;
  }
  const feedback: ScanFeedback = {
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
  if (memory) feedback.memory = memory;
  return feedback;
}
