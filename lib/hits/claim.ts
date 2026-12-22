import { cardInvitePath, handle } from "@/lib/share/links";
import { userHref } from "@/lib/social/user-href";

/**
 * Claim your hit: a breaker pulls a card for someone, adds it, and sends them a link. The link opens
 * the card as "Pulled for you"; "That's mine" opens Add card with everything filled in, photo
 * included, and they save it as their own. Nothing moves between accounts: the breaker's card stays
 * theirs until they mark it sold.
 *
 * The link is the breaker's own invite link for the card, so whoever joins from it is invited by them.
 */

/** On an invite link that carries a card: open it as a hit to claim. */
export const HIT_PARAM = "hit";

export const HIT_COPY = {
  /** The breaker's menu row. */
  send: "Send this hit to its owner",
  pulledBy: (name: string) => `${name} pulled this for you`,
  claim: "That's mine",
  opening: "Opening Add card…",
  look: "Just looking",
  yours: "This is your card",
  yoursBody: "Send the link to whoever it was pulled for.",
  open: "Open the card",
  next: "Check the details, then save it to your collection.",
  signedOut: "You'll make an account first. The card will be waiting.",
} as const;

export function hitPath(username: string, cardId: string): string {
  return `${userHref(username)}/cards/${encodeURIComponent(cardId)}/hit`;
}

/** The link a breaker sends: their invite, this card, opened as a hit. */
export function hitInvitePath(username: string, cardId: string, code?: string | null): string {
  const path = cardInvitePath(handle(username), cardId, code);
  return path.includes("card=") ? `${path}&${HIT_PARAM}=1` : path;
}

export function isHitLink(value: string | string[] | undefined): boolean {
  return value === "1";
}

export function hitShareText(card: { playerName: string; yearLabel: string; setBrand: string }): string {
  return `Your hit is in: ${[card.yearLabel, card.setBrand, card.playerName].map((part) => part.trim()).filter(Boolean).join(" ")}. Claim it here.`;
}

/** The public fields of the card, as the hit page read them. */
export type HitCard = {
  id: string;
  ownerId: string;
  owner: { username: string; displayName: string };
  playerName: string;
  sport: string;
  yearLabel: string;
  setBrand: string;
  cardNumber: string;
  parallel: string;
  serialRun: number | null;
  isRookie: boolean;
  isAuto: boolean;
  isRelic: boolean;
  /** "PSA 10", or "" for a raw card. */
  grade: string;
  gradeQualifier: string;
  imageUrl: string | null;
};
