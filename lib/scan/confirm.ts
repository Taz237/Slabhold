import { isValidCardNumber, isValidYear } from "@/lib/card-options";
import { serialNoError } from "@/lib/cards/add-flow";
import { scannerEnabled } from "./entry";
import type { ScanGrade, ScanMatch } from "./match";

export { scannerEnabled };

/**
 * The "Is this your card?" sheet's logic, pure so the sheet only renders it.
 * A wrong guess is one tap to fix: pick another row or another parallel.
 */

export const CONFIRM_COPY = {
  /** The name was read off the card; our player list doesn't have them yet. */
  playerNew: "Not in our list yet",
  /** A set with a Sapphire Edition, and nothing on the card or in its sales says which it is. */
  sapphireAsk: "Is this Sapphire?",
  /** Most of this card's sold titles say Sapphire; the card itself doesn't print it. */
  sapphireFromSales: "Sapphire matched from recent sales",
  /** A name-like line the card didn't back and no sold listing carried: the player is left open. */
  playerOpen: "Player not read",
  title: "Is this your card?",
  yes: "Yes, that's it",
  add: "Yes, add it",
  editDetails: "Edit details",
  others: "Or one of these",
  parallel: "Parallel",
  pickParallel: "Pick the parallel",
  /** A slab whose label named no parallel: Base and the versions that look like it. */
  whichVersion: "Which version?",
  /** No version list for the card's set, and its sales named none: nothing to pick, and Add still works. */
  noVersionList: "We don't have this set's versions yet. You can add it now and name the version later.",
  /** A slab whose grader wasn't read (the logo is a picture): asked, never priced as raw. */
  whichGrader: "Which grader?",
  /** The grader is known and the grade number isn't (a label cut off). */
  whichGrade: "Which grade?",
  /** The way out for a raw card in a tall holder that the camera took for a slab. */
  notGraded: "Not graded",
  /** The "Other" grader chip's accessible name. */
  otherGrader: "Another grader",
  somethingElse: "Something else",
  serialLabel: "Your number",
  notSure: "Not sure",
  noneOfThese: "None of these",
  retake: "Retake",
  finding: "Finding your card",
  noMatchTitle: "We couldn't find this one yet",
  noMatchBody: "It's not in our catalog yet. We'll keep the photo.",
  offlineBody: "You're offline, so we couldn't check our catalog. We'll keep the photo.",
  /** Every card we found disagreed with what the back printed (its maker or its card #): we don't guess. */
  unpinnedTitle: "We couldn't pin this one down",
  unpinnedBody: "What the card prints doesn't match a card we know, so we won't guess. Search for it instead.",
  search: "Search for it",
  /** Only the player was read: their real cards from our checklists, to pick from. Never a guess. */
  closestTitle: "Is it one of these?",
  closestBody: "but not the year, set or card number. Tap your card, or add it yourself.",
  /** The year and set were read too: only the card # is open. */
  closestNumberBody: "but not the card number. Tap your card, or add it yourself.",
  closestList: "Cards we know for this player",
  /** The card # (when it read) is known but the set is not: one row per set that fits. */
  closestSetBody: "but not the set. Tap your card, or add it yourself.",
  closestSetList: "Sets this card could be from",
  /** A Hoops or Bowman row under a card a Topps checklist placed: kept, shown last. */
  otherBrand: "Other brand",
  /** The picture match wasn't sure: its guesses to tap, nothing picked for the collector. */
  guessBody: "Tap your card, or tap None of these.",
  guessList: "Cards this could be",
  /** A choice other collectors picked for a scan that read the same. */
  closestConfirmed: "Picked by other collectors",
  stepByStep: "Add it step by step",
  close: "Close",
} as const;

/** The parallel the collector has picked on the sheet. Null leaves it for Add card to ask. */
export type ParallelPick = { name: string; serialRun: number | null } | null;

export function matchLine(match: Pick<ScanMatch, "yearLabel" | "setBrand" | "cardNumber"> & Pick<Partial<ScanMatch>, "insertName">): string {
  return [match.yearLabel, setWithInsert(match), match.cardNumber ? `#${match.cardNumber}` : ""]
    .filter(Boolean)
    .join(" ");
}

/** The set with the insert the card # is in: "Topps Rookie Code". The insert alone when no set was read. */
export function setWithInsert(match: Pick<ScanMatch, "setBrand"> & Pick<Partial<ScanMatch>, "insertName">): string {
  const insert = match.insertName?.trim() ?? "";
  if (!insert || match.setBrand.toLowerCase().includes(insert.toLowerCase())) return match.setBrand;
  return [match.setBrand, insert].filter(Boolean).join(" ");
}

/**
 * A version's name as the sheet shows it. On an insert (Rookie Code), the plain version is the
 * insert itself, so "Base" reads "Rookie Code". Display only: it's still looked up as Base.
 */
export function versionLabel(name: string, insertName?: string): string {
  return insertName?.trim() && /^base$/i.test(name.trim()) ? insertName.trim() : name;
}

/** The graders "Which grader?" offers. "Other" is any other company: it is never priced as raw either. */
export const GRADER_CHOICES = ["PSA", "BGS", "SGC", "CGC", "Other"] as const;

/** The grade numbers "Which grade?" offers once the grader is known. */
export const GRADE_NUMBER_CHOICES = ["10", "9.5", "9", "8.5", "8", "7", "6", "5"] as const;

/** What "Which grade?" offers: only the grades the label's words can mean when they were read, else the full list. */
export function gradeNumberChoices(match: { grade: Pick<ScanGrade, "choices"> | null } | null | undefined): readonly string[] {
  const choices = match?.grade?.choices;
  return choices && choices.length > 0 ? choices : GRADE_NUMBER_CHOICES;
}

export function gradeLabel(grade: ScanGrade | null): string | null {
  if (!grade?.company) return null;
  if (grade.authentic && !grade.number) return `${grade.company} Authentic`;
  return [grade.company, grade.number, grade.qualifier].filter(Boolean).join(" ");
}

/** Only the last 4, so the full cert never shows on a screen someone might share. */
export function maskCert(cert: string): string {
  const text = cert.trim();
  if (!text) return "";
  return `••••${text.length > 4 ? text.slice(-4) : ""}`;
}

/**
 * A sheet's identity for its matches. When the solds come back with a different card (a set,
 * #, run or parallel the sold titles settled), the sheet starts over with it, so its price and
 * its labels always describe the same card.
 */
export function matchesKey(matches: readonly ScanMatch[]): string {
  return matches
    .map((match) => [match.catalogId ?? match.playerName, match.setBrand, match.cardNumber, match.parallel, match.serialRun ?? ""].join("~"))
    .join("|");
}

export function initialChoice(match: ScanMatch): ParallelPick {
  if (!match.parallel) return null;
  const option = match.parallelOptions.find((item) => item.name === match.parallel);
  return { name: match.parallel, serialRun: option?.serialRun ?? match.serialRun };
}

/**
 * The line beside "Parallel" while nothing is picked. A slab asks "Which version?": its label
 * named none, and Base, Refractor and X-Fractor read the same. Null once picked or deferred.
 */
export function parallelHint(match: ScanMatch, pick: ParallelPick, deferred: boolean): string | null {
  if (pick || deferred) return null;
  return match.grade ? CONFIRM_COPY.whichVersion : CONFIRM_COPY.pickParallel;
}

/** The match with the sheet's picks applied, ready for the Add card handoff. */
export function confirmMatch(
  match: ScanMatch,
  pick: ParallelPick,
  serialNo: string,
): { match: ScanMatch } | { error: string } {
  if (!pick) {
    return {
      match: { ...match, parallel: "", sureness: { ...match.sureness, parallel: "unsure" } },
    };
  }
  // A numbered card is never Base, so Base does not inherit the run read off the card.
  const base = pick.name.trim().toLowerCase() === "base";
  const run = base ? pick.serialRun : (pick.serialRun ?? match.serialRun);
  const number = run ? serialNo.trim() : "";
  if (run) {
    const error = serialNoError(number, String(run));
    if (error) return { error };
  }
  return {
    match: {
      ...match,
      parallel: pick.name,
      serialRun: run,
      serialNo: number,
      sureness: { ...match.sureness, parallel: "sure" },
    },
  };
}

/**
 * Every field Add card needs is filled, so "Yes, add it" can save in one tap.
 * Otherwise "Yes, that's it" opens Add card on what is missing.
 */
export function readyToSave(match: ScanMatch): boolean {
  if (!match.playerName.trim() || !match.setBrand.trim() || !match.parallel.trim()) return false;
  if (!isValidYear(match.yearLabel) || !isValidCardNumber(match.cardNumber)) return false;
  // A slab whose grader or grade wasn't read is never saved as a raw card: Add card asks.
  if (match.grade && (!match.grade.company || (!match.grade.number && !match.grade.authentic))) return false;
  return true;
}

/** Tapping "Or one of these" makes that row the top match. */
export function promoteMatch(matches: readonly ScanMatch[], index: number): ScanMatch[] {
  if (index <= 0 || index >= matches.length) return [...matches];
  return [matches[index], ...matches.slice(0, index), ...matches.slice(index + 1)];
}


/** The fixture preview of the sheet: preview and local builds, or production with the scanner on. */
export function scanPreviewAllowed(
  env: { NEXT_PUBLIC_VERCEL_ENV?: string; NEXT_PUBLIC_SCANNER?: string } = {
    NEXT_PUBLIC_VERCEL_ENV: process.env.NEXT_PUBLIC_VERCEL_ENV,
    NEXT_PUBLIC_SCANNER: process.env.NEXT_PUBLIC_SCANNER,
  },
): boolean {
  return env.NEXT_PUBLIC_VERCEL_ENV !== "production" || scannerEnabled(env);
}
