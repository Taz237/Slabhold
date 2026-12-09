import { badgeName, type BadgeCategory, type BadgeTier } from "@/lib/badges/config";
import { handle } from "@/lib/share/links";
import { userHref } from "@/lib/social/user-href";

// Badge links live apart from lib/share/links.ts: they need the badge names table, and
// post and card screens that only build post or card links should not download it.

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
