import { nameSays } from "@/lib/cards/name-print";
import { tidyName } from "@/lib/cards/tidy-name";
import { POST_LIMIT } from "./types";

/** The words and rules of the "Post it" sheet. The offer itself lives in post-offer.ts. */

export const POST_IT_COPY = {
  title: "Post it to your feed",
  caption: "Caption",
  post: "Post it",
  posting: "Posting…",
  notNow: "Not now",
  done: "Done",
  posted: "Posted to your feed",
  failed: "Couldn't post it. Try again.",
  /** The post failed, and so did putting a private card back: say where the card stands. */
  failedStillPublic: "Couldn't post it. This card is still public on your profile.",
  /** A private card: posting it is what shows it. Said plainly, never asked twice. */
  showsCard: "Posting shows this card on your profile",
  askTitle: "Show new cards on your profile?",
  askBody: "Other collectors can see the cards you show, on your profile and in the Catalog. Your price paid stays private.",
  askShow: "Show my cards",
  askPrivate: "Keep them private",
} as const;

const NOT_SURE = "parallel (not sure)";

/**
 * "Added Tyrese Maxey 2024 Donruss Downtown to the collection". Names only: no
 * price, grade, cert or notes. Base and "not sure" parallels are left out.
 */
export function postItCaption(card: {
  playerName?: string | null;
  yearLabel?: string | null;
  year?: number | null;
  setBrand?: string | null;
  parallel?: string | null;
}): string {
  const clean = (value: string | null | undefined) => (value ?? "").trim().replace(/\s+/g, " ");
  const year = clean(card.yearLabel) || (card.year && card.year > 0 ? String(card.year) : "");
  const parallel = clean(card.parallel);
  const named = parallel && parallel.toLowerCase() !== "base" && parallel.toLowerCase() !== NOT_SURE ? parallel : "";
  const name = tidyName(card.playerName);
  // A name that already holds the season or the set ("2025-26 Topps Finest VJ Edgecombe") says them once.
  // The parallel always stays: Jalen Green can be a Green.
  const parts = [name, ...[year, clean(card.setBrand)].filter((part) => part && !nameSays(name, part)), named].filter(Boolean);
  if (parts.length === 0) return "Added a card to the collection";
  return Array.from(`Added ${parts.join(" ")} to the collection`).slice(0, POST_LIMIT).join("");
}

/**
 * Whether the sheet shows for this offer. Not for a card that already has its
 * post (Add card's "Also post to my feed"), nor for accounts that only post
 * from the composer.
 */
export function showsPostIt(input: { hasCard: boolean; signedIn: boolean; mayPost: boolean; alreadyPosted: boolean }): boolean {
  return input.hasCard && input.signedIn && input.mayPost && !input.alreadyPosted;
}

/**
 * The profile question comes once: only for a private card, and only while
 * this account has no saved answer on this device (lib/cards/visibility-choice).
 */
export function asksProfileChoice(input: { cardIsPublic: boolean; choice: boolean | null }): boolean {
  return !input.cardIsPublic && input.choice === null;
}
