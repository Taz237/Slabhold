import { BADGE_THRESHOLDS, categoryTiers, type BadgeTier } from "@/lib/badges/config";
import { collectorCount } from "@/lib/badges/progress";
import type { SportsCard } from "@/lib/types";

/** How close the next badge has to be before Collection mentions it. */
export const BADGE_NEAR_CARDS = 10;
export const BADGE_NEAR_SHARE = 0.6;

export type NextCollectorBadge = { tier: BadgeTier; count: number; target: number };

/**
 * The next Collector badge when it is within 10 cards, or 60% of the way there. Counted by the same
 * code that awards it: cards with their own photo, one per card, up to the daily cap. Badges are kept
 * after a card is deleted, so when the badges they hold don't match this count, it says nothing.
 */
export function nextCollectorBadge(
  cards: readonly SportsCard[],
  userId: string,
  now: Date,
  earned: readonly BadgeTier[],
): NextCollectorBadge | null {
  const count = collectorCount(
    cards.map((card) => ({
      id: card.id,
      userId,
      isPublic: card.isPublic === true,
      player: card.playerName,
      year: card.year,
      setName: card.setBrand,
      parallel: card.parallel,
      imageUrl: card.photoDataUrl,
      createdAt: card.createdAt,
      hidden: false,
      deleted: false,
      graded: card.conditionType === "graded",
    })),
    userId,
    now,
  );
  if (count === 0) return null;
  const tiers = categoryTiers("collector");
  const index = BADGE_THRESHOLDS.collector.findIndex((target) => target > count);
  if (index < 0) return null;
  if (earned.some((tier) => tiers.indexOf(tier) >= index)) return null;
  if (index > 0 && !earned.includes(tiers[index - 1])) return null;
  const target = BADGE_THRESHOLDS.collector[index];
  if (target - count > BADGE_NEAR_CARDS && count / target < BADGE_NEAR_SHARE) return null;
  return { tier: tiers[index], count, target };
}
