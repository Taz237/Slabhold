import { userHref } from "@/lib/social/user-href";

/** The way in to The Run (print-run.ts), small enough for the card page to carry. */

export const validRun = (run: number | null | undefined): run is number => typeof run === "number" && Number.isInteger(run) && run >= 2;

/** A card with a run of two or more has a page. A 1/1 is the whole run on its own. */
export function hasRunPage(card: { serialRun?: number | null }): boolean {
  return validRun(card.serialRun);
}

export function runHref(username: string, cardId: string): string {
  return `${userHref(username)}/cards/${encodeURIComponent(cardId)}/run`;
}
