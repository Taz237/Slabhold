import { badgeName, type BadgeCategory, type BadgeTier } from "@/lib/badges/config";
import { INVITE_CODE_PARAM, inviteCode } from "@/lib/invites/code";
import { userHref } from "@/lib/social/user-href";

/** Marks a link as shared from the app, so landings can be told apart. */
export function withShareRef(url: string): string {
  const parsed = new URL(url);
  const params = new URLSearchParams(parsed.search);
  params.delete("ref");
  const rest = params.toString();
  parsed.search = rest ? `?ref=share&${rest}` : "?ref=share";
  return parsed.toString();
}

/** X compose intent. Each value is encoded on its own so `&`, `#`, and emoji survive. */
export function xIntentUrl(input: { text: string; url: string }): string {
  return `https://x.com/intent/post?text=${encodeURIComponent(input.text)}&url=${encodeURIComponent(input.url)}`;
}

function handle(username: string): string {
  return username.replace(/^@/, "").trim().toLowerCase();
}

export function badgeSharePath(username: string, category: BadgeCategory, tier: BadgeTier): string {
  return `${userHref(handle(username))}/badges/${category}/${tier}`;
}

/** 1080×1350 portrait for Instagram. */
export function badgeImagePath(username: string, category: BadgeCategory, tier: BadgeTier): string {
  return `/api/share-image/badge/${encodeURIComponent(handle(username))}/${category}/${tier}`;
}

export function badgeShareText(category: BadgeCategory, tier: BadgeTier): string {
  return `Just unlocked ${badgeName(category, tier)} on Slabhold`;
}

/** 1080×1350 portrait for Instagram. */
export function cardImagePath(cardId: string): string {
  return `/api/share-image/card/${encodeURIComponent(cardId)}`;
}

export const PRIVATE_CARD_SHARE = "Make this card public to share";

/** 1080×1920 PNG of one card, for Instagram and TikTok Stories. */
export function cardStoryPath(cardId: string): string {
  return `${cardImagePath(cardId)}/story`;
}

/** Saved file name for a card's Story image. */
export function cardStoryFilename(): string {
  return "slabhold-card-story.png";
}

export type CardShareState =
  | { kind: "private"; message: string }
  | { kind: "unavailable" }
  | { kind: "share"; path: string; imagePath: string; storyPath: string };

/**
 * Private cards are never shared: no link, no image. A public card is shared
 * as its owner's invite link that opens the card (cardInvitePath), so whoever
 * taps it lands on the card and is invited by the owner.
 */
export function cardShareState(input: {
  isPublic: boolean;
  username: string | null | undefined;
  cardId: string;
  /** The owner's own invite code. Without it the link still opens the card. */
  inviteCode?: string | null;
}): CardShareState {
  if (!input.isPublic) return { kind: "private", message: PRIVATE_CARD_SHARE };
  const name = handle(input.username ?? "");
  if (!name || !input.cardId) return { kind: "unavailable" };
  return {
    kind: "share",
    path: inviteCardId(input.cardId)
      ? cardInvitePath(name, input.cardId, input.inviteCode)
      : `${userHref(name)}/cards/${input.cardId}`,
    imagePath: cardImagePath(input.cardId),
    storyPath: cardStoryPath(input.cardId),
  };
}

/**
 * What an invite says. The share sheet puts the link right after it, and the
 * collector can edit it there before sending.
 */
export const INVITE_SHARE_TEXT = "Come see my cards on Slabhold.";

/** The whole invite as it reads once sent: the line, then the link. */
export function inviteShareMessage(url: string): string {
  return `${INVITE_SHARE_TEXT} ${url}`;
}

/**
 * Personal invite link: /i/<username>?c=<code>. Only a link with the
 * inviter's code gets a follow-back; without one, /i/<username> still works
 * and the new collector just follows the inviter.
 */
export function invitePath(username: string, code?: string | null): string {
  const path = `/i/${encodeURIComponent(handle(username))}`;
  const valid = inviteCode(code);
  return valid ? `${path}?${INVITE_CODE_PARAM}=${valid}` : path;
}

/** On an invite link: the card it opens. /i/<username>?c=<code>&card=<id>. */
export const INVITE_CARD_PARAM = "card";

const CARD_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** A well-formed card id off an invite link, or null. The page still checks the card is public and the inviter's. */
export function inviteCardId(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const id = value.trim().toLowerCase();
  return CARD_ID.test(id) ? id : null;
}

/**
 * The owner's invite link that opens one of their cards:
 * /i/<username>?c=<code>&card=<id>. A friend who taps it lands on the card
 * and is invited by the owner. A bad card id gives the plain invite link.
 */
export function cardInvitePath(username: string, cardId: string, code?: string | null): string {
  const base = invitePath(username, code);
  const id = inviteCardId(cardId);
  if (!id) return base;
  return `${base}${base.includes("?") ? "&" : "?"}${INVITE_CARD_PARAM}=${id}`;
}

/** Public, read-only collection page. */
export function collectionSharePath(username: string): string {
  return `${userHref(handle(username))}/collection`;
}

/** 1080×1920 PNG for Instagram Stories. */
export function collectionStoryPath(username: string): string {
  return `/api/share-image/collection/${encodeURIComponent(handle(username))}`;
}

/** 1080×1920 PNG of one post, for Instagram and TikTok Stories. */
export function postStoryPath(postId: string): string {
  return `/api/share-image/post/${encodeURIComponent(postId)}`;
}

/** Saved file name for a post's Story image. */
export function postStoryFilename(username: string): string {
  const name = handle(username).replace(/[^a-z0-9_]/g, "");
  return name ? `slabhold-${name}-post.png` : "slabhold-post.png";
}

/**
 * The invite line printed on a post's Story image: "slabhold.app/i/ada".
 * The code is only passed in when the viewer is the author.
 */
export function postStoryLink(username: string, code?: string | null): string {
  return `slabhold.app${invitePath(username, code)}`;
}

/** Saved file name for the Story image. */
export function collectionStoryFilename(username: string): string {
  return `slabhold-${handle(username)}-collection.png`;
}

export function collectionShareText(count: number | null): string {
  if (count == null || count <= 0) return "My collection on Slabhold";
  return `My collection on Slabhold: ${count} ${count === 1 ? "card" : "cards"}`;
}
