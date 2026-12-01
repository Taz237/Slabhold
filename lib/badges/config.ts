/**
 * Badge tiers, categories, and thresholds. Tune the numbers here only.
 * Art lives in public/badges. Build notes are in docs/badges/notes.md.
 */

export const BADGE_TIERS = ["bronze", "silver", "gold", "platinum", "diamond", "legendary"] as const;

export type BadgeTier = (typeof BADGE_TIERS)[number];

export const TIER_LABELS: Record<BadgeTier, string> = {
  bronze: "Bronze",
  silver: "Silver",
  gold: "Gold",
  platinum: "Platinum",
  diamond: "Diamond",
  legendary: "Legendary",
};

/** Categories with progress. Limited is separate: it has events, not thresholds. */
export const PROGRESS_CATEGORIES = [
  "collector",
  "streak",
  "rainbow-chaser",
  "slab-king",
  "voice-of-the-hobby",
  "following",
  "leaderboard",
  "recruiter",
  "founding-collector",
] as const;

export type ProgressCategory = (typeof PROGRESS_CATEGORIES)[number];

export type BadgeCategory = ProgressCategory | "limited";

export const BADGE_CATEGORIES: readonly BadgeCategory[] = [...PROGRESS_CATEGORIES, "limited"];

/** Categories added with the invite board. Stored only once their migration is applied. */
export const INVITE_ERA_CATEGORIES: readonly ProgressCategory[] = ["recruiter", "founding-collector"];

/**
 * Founding collector: accounts that joined before this instant, Feb 1, 2027
 * at 12 AM ET. The join time is auth.users.created_at, never the profile's.
 */
export const FOUNDING_CUTOFF = "2027-02-01T05:00:00.000Z";

export const FOUNDING_CUTOFF_LABEL = "Feb 1, 2027";

/**
 * The tiers a category has, lowest first. Most have all six. Recruiter has
 * three and Founding collector has one, so their ladders skip tiers.
 */
const CATEGORY_TIERS: Partial<Record<ProgressCategory, readonly BadgeTier[]>> = {
  recruiter: ["bronze", "gold", "legendary"],
  "founding-collector": ["legendary"],
};

export function categoryTiers(category: BadgeCategory): readonly BadgeTier[] {
  return (category === "limited" ? undefined : CATEGORY_TIERS[category]) ?? BADGE_TIERS;
}

/** One threshold per tier in categoryTiers, lowest first. */
export const BADGE_THRESHOLDS: Record<ProgressCategory, readonly number[]> = {
  collector: [10, 25, 50, 100, 250, 500],
  streak: [2, 4, 8, 12, 26, 52],
  "rainbow-chaser": [3, 5, 8, 12, 20, 30],
  "slab-king": [5, 15, 30, 60, 120, 250],
  "voice-of-the-hobby": [5, 15, 40, 100, 250, 500],
  following: [10, 25, 50, 100, 250, 1000],
  leaderboard: [1, 2, 4, 8, 15, 25],
  recruiter: [1, 5, 25],
  "founding-collector": [1],
};

export type CategoryCopy = {
  label: string;
  /** What counts, in one plain line. */
  rule: string;
  /** Unit after the count: "12 / 25 cards to Silver". */
  unit: string;
  unitOne: string;
};

export const CATEGORY_COPY: Record<BadgeCategory, CategoryCopy> = {
  collector: {
    label: "Collector",
    rule: "Cards added with a real photo",
    unit: "cards",
    unitOne: "card",
  },
  streak: {
    label: "Streak",
    rule: "Weeks in a row with a card add or a post (Mon–Sun ET)",
    unit: "weeks",
    unitOne: "week",
  },
  "rainbow-chaser": {
    label: "Rainbow chaser",
    rule: "Different parallels of one player",
    unit: "parallels",
    unitOne: "parallel",
  },
  "slab-king": {
    label: "Slab king",
    rule: "Graded cards with a real photo",
    unit: "slabs",
    unitOne: "slab",
  },
  "voice-of-the-hobby": {
    label: "Voice of the hobby",
    rule: "Posts that got a reply from another collector",
    unit: "posts",
    unitOne: "post",
  },
  following: {
    label: "Following",
    rule: "Followers who are real collectors",
    unit: "followers",
    unitOne: "follower",
  },
  leaderboard: {
    label: "Leaderboard",
    rule: "Weeks finished top 3 on any weekly board",
    unit: "weeks",
    unitOne: "week",
  },
  recruiter: {
    label: "Recruiter",
    rule: "Collectors who joined from your invite link and added a card",
    unit: "invites",
    unitOne: "invite",
  },
  "founding-collector": {
    label: "Founding collector",
    rule: `Joined before ${FOUNDING_CUTOFF_LABEL} and added a first card`,
    unit: "cards",
    unitOne: "card",
  },
  limited: {
    label: "Limited",
    rule: "Seasonal events",
    unit: "events",
    unitOne: "event",
  },
};

export type LimitedEvent = {
  id: string;
  title: string;
  tier: BadgeTier;
  startsAt: string;
  endsAt: string;
};

/** Seasonal events. None yet, so Achievements hides Limited. */
export const LIMITED_EVENTS: readonly LimitedEvent[] = [];

/** Earnable badges today: every progress tier plus each Limited event. */
export const TOTAL_BADGES =
  PROGRESS_CATEGORIES.reduce((sum, category) => sum + categoryTiers(category).length, 0) + LIMITED_EVENTS.length;

/** Pinned on a profile at most. */
export const MAX_PINNED_BADGES = 3;

export function tierRank(tier: BadgeTier): number {
  return BADGE_TIERS.indexOf(tier);
}

export function isBadgeTier(value: unknown): value is BadgeTier {
  return typeof value === "string" && (BADGE_TIERS as readonly string[]).includes(value);
}

export function isBadgeCategory(value: unknown): value is BadgeCategory {
  return typeof value === "string" && (BADGE_CATEGORIES as readonly string[]).includes(value);
}

export function isProgressCategory(value: unknown): value is ProgressCategory {
  return typeof value === "string" && (PROGRESS_CATEGORIES as readonly string[]).includes(value);
}

/** A category with one badge, like Founding collector. Its name carries no tier. */
export function singleTier(category: BadgeCategory): boolean {
  return categoryTiers(category).length === 1;
}

/** The line under a badge's name: its tier, or what a one-badge category stands for. */
export function tierLabel(category: BadgeCategory, tier: BadgeTier): string {
  return singleTier(category) ? "Early member" : TIER_LABELS[tier];
}

/** "Gold Collector". A one-badge category is just its name: "Founding collector". */
export function badgeName(category: BadgeCategory, tier: BadgeTier): string {
  if (singleTier(category)) return CATEGORY_COPY[category].label;
  return `${TIER_LABELS[tier]} ${CATEGORY_COPY[category].label}`;
}

export function badgeFrameSrc(tier: BadgeTier, locked = false): string {
  return locked ? `/badges/locked/frame-locked-${tier}.svg` : `/badges/frames/frame-${tier}.svg`;
}

export function badgeIconSrc(category: BadgeCategory): string {
  return `/badges/icons/icon-${category}.svg`;
}
