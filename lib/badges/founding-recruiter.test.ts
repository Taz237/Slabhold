import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { BoardProfile } from "@/lib/leaderboard/score";
import {
  BADGE_THRESHOLDS,
  CATEGORY_COPY,
  FOUNDING_CUTOFF,
  PROGRESS_CATEGORIES,
  TOTAL_BADGES,
  badgeIconSrc,
  badgeName,
  categoryTiers,
  isBadgeCategory,
  tierLabel,
} from "./config";
import { autoPins, parsePin, profilePins } from "./pins";
import {
  badgeCounts,
  badgeTotal,
  categoryStatus,
  earnedTiers,
  foundingOpen,
  listedCategories,
  newAwards,
  progressLine,
  tierForValue,
  type BadgeCard,
  type BadgeInput,
} from "./progress";
import { revealFor } from "./reveal";

const NOW = new Date("2026-12-01T18:00:00.000Z");
const ME = "me";

function profile(extra: Partial<BoardProfile> = {}): BoardProfile {
  return {
    id: ME,
    username: "ada",
    displayName: "Ada",
    createdAt: "2026-01-01T00:00:00.000Z",
    isTest: false,
    avatarUrl: null,
    accent: "#7c5cff",
    ...extra,
  };
}

/** A card with no photo: it counts for Founding collector, and not for Collector. */
function card(extra: Partial<BadgeCard> = {}): BadgeCard {
  return {
    id: "c1",
    userId: ME,
    isPublic: false,
    player: "Fixture Player",
    year: 2024,
    setName: "Prizm",
    parallel: "",
    imageUrl: null,
    createdAt: "2026-11-30T15:00:00.000Z",
    hidden: false,
    deleted: false,
    graded: false,
    ...extra,
  };
}

function input(extra: Partial<BadgeInput> = {}): BadgeInput {
  return {
    user: profile(),
    cards: [],
    posts: [],
    replies: [],
    followers: [],
    actors: [],
    actorsWithCard: [],
    actorsWithPost: [],
    blockPairs: [],
    podiumWeeks: [],
    now: NOW,
    ...extra,
  };
}

describe("recruiter thresholds", () => {
  it("has three tiers at 1, 5 and 25 accepted invites", () => {
    assert.deepEqual(BADGE_THRESHOLDS.recruiter, [1, 5, 25]);
    assert.deepEqual(categoryTiers("recruiter"), ["bronze", "gold", "legendary"]);
  });

  it("awards each tier exactly at its threshold", () => {
    assert.equal(tierForValue("recruiter", 0), null);
    assert.equal(tierForValue("recruiter", 1), "bronze");
    assert.equal(tierForValue("recruiter", 4), "bronze");
    assert.equal(tierForValue("recruiter", 5), "gold");
    assert.equal(tierForValue("recruiter", 24), "gold");
    assert.equal(tierForValue("recruiter", 25), "legendary");
    assert.equal(tierForValue("recruiter", 400), "legendary");
  });

  it("earns only its own tiers, never silver, platinum or diamond", () => {
    assert.deepEqual(earnedTiers("recruiter", 0), []);
    assert.deepEqual(earnedTiers("recruiter", 1), ["bronze"]);
    assert.deepEqual(earnedTiers("recruiter", 5), ["bronze", "gold"]);
    assert.deepEqual(earnedTiers("recruiter", 25), ["bronze", "gold", "legendary"]);
  });

  it("says in its rule that the invited collector must add a card", () => {
    assert.equal(CATEGORY_COPY.recruiter.rule, "Collectors who joined from your invite link and added a card");
  });

  it("goes by invites that count: five signups with one card between them is Bronze, not Gold", () => {
    // The badge check passes only invites whose collector added a card (lib/invites/qualified.ts).
    const counts = badgeCounts(input({ invites: 1 }));
    assert.deepEqual(newAwards(input(), counts, []), [{ category: "recruiter", tier: "bronze" }]);
    assert.deepEqual(newAwards(input(), badgeCounts(input({ invites: 0 })), []), []);
  });

  it("counts the invites the check read, and nothing odd", () => {
    assert.equal(badgeCounts(input({ invites: 5 })).recruiter, 5);
    assert.equal(badgeCounts(input()).recruiter, 0);
    assert.equal(badgeCounts(input({ invites: -3 })).recruiter, 0);
    assert.equal(badgeCounts(input({ invites: Number.NaN })).recruiter, 0);
  });

  it("stores the new tiers and skips the ones already held", () => {
    const counts = badgeCounts(input({ invites: 5 }));
    const awards = newAwards(input(), counts, [{ category: "recruiter", tier: "bronze" }]);
    assert.deepEqual(awards, [{ category: "recruiter", tier: "gold" }]);
  });

  it("says how many invites are left, with the singular at 1", () => {
    assert.equal(progressLine("recruiter", 0, null), "0 / 1 invite to Bronze");
    assert.equal(progressLine("recruiter", 3, "bronze"), "3 / 5 invites to Gold");
    assert.equal(progressLine("recruiter", 9, "gold"), "9 / 25 invites to Legendary");
    assert.equal(progressLine("recruiter", 30, "legendary"), "All tiers unlocked");
    const status = categoryStatus("recruiter", 3, [{ category: "recruiter", tier: "bronze" }]);
    assert.equal(status.next, "gold");
    assert.equal(status.target, 5);
    assert.equal(status.progress, 0.6);
  });

  it("leaves every earlier category's ladder as it was", () => {
    assert.deepEqual(BADGE_THRESHOLDS.collector, [10, 25, 50, 100, 250, 500]);
    assert.equal(tierForValue("collector", 50), "gold");
    assert.deepEqual(earnedTiers("collector", 25), ["bronze", "silver"]);
    assert.equal(progressLine("collector", 12, "bronze"), "12 / 25 cards to Silver");
    assert.equal(categoryTiers("streak").length, 6);
  });
});

describe("founding collector date cutoff", () => {
  it("is Feb 1, 2027 at 12 AM ET", () => {
    assert.equal(FOUNDING_CUTOFF, "2027-02-01T05:00:00.000Z");
  });

  it("is open to an account made before the cutoff and closed from it on", () => {
    assert.equal(foundingOpen("2026-03-01T00:00:00.000Z"), true);
    assert.equal(foundingOpen("2027-02-01T04:59:59.999Z"), true, "Jan 31, 11:59 PM ET");
    assert.equal(foundingOpen("2027-02-01T05:00:00.000Z"), false, "Feb 1, 12:00 AM ET");
    assert.equal(foundingOpen("2027-06-01T00:00:00.000Z"), false);
  });

  it("is closed when the join time is unknown", () => {
    assert.equal(foundingOpen(null), false);
    assert.equal(foundingOpen(undefined), false);
    assert.equal(foundingOpen("not a date"), false);
  });

  it("is earned with the first card, photo or not", () => {
    const joinedAt = "2026-03-01T00:00:00.000Z";
    assert.equal(badgeCounts(input({ joinedAt }))["founding-collector"], 0, "no card yet");
    const counts = badgeCounts(input({ joinedAt, cards: [card()] }));
    assert.equal(counts["founding-collector"], 1);
    assert.equal(counts.collector, 0, "a card with no photo still does not count for Collector");
    assert.deepEqual(newAwards(input(), counts, []), [{ category: "founding-collector", tier: "legendary" }]);
  });

  it("is still earned when an early account adds its first card after the cutoff", () => {
    const later = new Date("2027-05-01T12:00:00.000Z");
    const counts = badgeCounts(
      input({ joinedAt: "2027-01-31T12:00:00.000Z", cards: [card({ createdAt: "2027-04-30T12:00:00.000Z" })], now: later }),
    );
    assert.equal(counts["founding-collector"], 1);
  });

  it("is never earned by an account made on or after the cutoff", () => {
    const later = new Date("2027-05-01T12:00:00.000Z");
    const counts = badgeCounts(
      input({ joinedAt: "2027-02-01T05:00:00.000Z", cards: [card({ createdAt: "2027-04-30T12:00:00.000Z" })], now: later }),
    );
    assert.equal(counts["founding-collector"], 0);
    assert.deepEqual(newAwards(input(), counts, []), []);
  });

  it("does not count someone else's card or a card dated in the future", () => {
    const joinedAt = "2026-03-01T00:00:00.000Z";
    assert.equal(badgeCounts(input({ joinedAt, cards: [card({ userId: "other" })] }))["founding-collector"], 0);
    assert.equal(
      badgeCounts(input({ joinedAt, cards: [card({ createdAt: "2026-12-25T00:00:00.000Z" })] }))["founding-collector"],
      0,
    );
  });

  it("is awarded once: a held badge is not awarded again", () => {
    const counts = badgeCounts(input({ joinedAt: "2026-03-01T00:00:00.000Z", cards: [card()] }));
    assert.deepEqual(newAwards(input(), counts, [{ category: "founding-collector", tier: "legendary" }]), []);
  });

  it("is not earned by a test account", () => {
    const user = profile({ username: "qa_fixture" });
    const counts = badgeCounts(input({ user, joinedAt: "2026-03-01T00:00:00.000Z", cards: [card()], invites: 30 }));
    assert.deepEqual(newAwards({ user }, counts, []), []);
  });

  it("is one badge with no ladder", () => {
    assert.deepEqual(categoryTiers("founding-collector"), ["legendary"]);
    assert.equal(badgeName("founding-collector", "legendary"), "Founding collector");
    assert.equal(tierLabel("founding-collector", "legendary"), "Early member");
    assert.equal(progressLine("founding-collector", 0, null), "Add your first card to earn it");
    assert.equal(progressLine("founding-collector", 1, "legendary"), "Earned");
    assert.equal(badgeName("recruiter", "gold"), "Gold Recruiter");
  });
});

describe("where the new badges show", () => {
  const open = "2026-03-01T00:00:00.000Z";
  const closed = "2027-03-01T00:00:00.000Z";

  it("lists Founding collector only while it can be earned or is held", () => {
    assert.ok(listedCategories({ earned: [], joinedAt: open, inviteEraStored: true }).includes("founding-collector"));
    assert.ok(!listedCategories({ earned: [], joinedAt: closed, inviteEraStored: true }).includes("founding-collector"));
    assert.ok(!listedCategories({ earned: [], joinedAt: null, inviteEraStored: true }).includes("founding-collector"));
    const held = [{ category: "founding-collector" as const, tier: "legendary" as const }];
    assert.ok(listedCategories({ earned: held, joinedAt: closed, inviteEraStored: false }).includes("founding-collector"));
  });

  it("always lists Recruiter once its badges can be stored", () => {
    assert.ok(listedCategories({ earned: [], joinedAt: closed, inviteEraStored: true }).includes("recruiter"));
  });

  it("hides both when their badges could not be stored, and keeps the earlier seven", () => {
    const listed = listedCategories({ earned: [], joinedAt: open, inviteEraStored: false });
    assert.deepEqual(listed, PROGRESS_CATEGORIES.slice(0, 7));
    assert.equal(badgeTotal(listed), 42);
  });

  it("counts 46 badges with both, and 45 once Founding collector is closed", () => {
    assert.equal(TOTAL_BADGES, 46);
    assert.equal(badgeTotal(listedCategories({ earned: [], joinedAt: open, inviteEraStored: true })), 46);
    assert.equal(badgeTotal(listedCategories({ earned: [], joinedAt: closed, inviteEraStored: true })), 45);
  });

  it("leads the reveal with Founding collector and gives it no next tier", () => {
    const counts = badgeCounts(input({ joinedAt: open, cards: [card()], invites: 1 }));
    const reveal = revealFor(
      [
        { id: "b1", category: "recruiter", tier: "bronze" },
        { id: "b2", category: "founding-collector", tier: "legendary" },
      ],
      counts,
    );
    assert.equal(reveal?.headline.category, "founding-collector");
    assert.equal(reveal?.title, "Founding collector unlocked");
    assert.equal(reveal?.next, null);
    assert.deepEqual(reveal?.others.map((badge) => badge.category), ["recruiter"]);
  });

  it("gives the Recruiter reveal its next step", () => {
    const counts = badgeCounts(input({ invites: 1 }));
    const reveal = revealFor([{ id: "b1", category: "recruiter", tier: "bronze" }], counts);
    assert.equal(reveal?.title, "Bronze Recruiter unlocked");
    assert.equal(reveal?.next, "1 / 5 invites to Gold");
  });

  it("can be pinned", () => {
    assert.deepEqual(parsePin("founding-collector:legendary"), { category: "founding-collector", tier: "legendary" });
    assert.deepEqual(parsePin("recruiter:gold"), { category: "recruiter", tier: "gold" });
  });

  const founding = { category: "founding-collector" as const, tier: "legendary" as const };

  it("never auto-pins Founding collector ahead of a tiered badge, whatever its frame", () => {
    const pins = autoPins([founding, { category: "collector", tier: "bronze" }, { category: "streak", tier: "silver" }]);
    assert.deepEqual(pins, [{ category: "streak", tier: "silver" }, { category: "collector", tier: "bronze" }, founding]);
  });

  it("leaves the auto-pin order as it was once three tiered badges are held", () => {
    const tiered = [
      { category: "collector" as const, tier: "gold" as const },
      { category: "streak" as const, tier: "silver" as const },
      { category: "slab-king" as const, tier: "bronze" as const },
      { category: "following" as const, tier: "bronze" as const },
    ];
    assert.deepEqual(autoPins([founding, ...tiered]), autoPins(tiered));
    assert.ok(!autoPins([founding, ...tiered]).some((badge) => badge.category === "founding-collector"));
  });

  it("auto-pins Founding collector when it is the only badge, and Recruiter by its tier", () => {
    assert.deepEqual(autoPins([founding]), [founding]);
    const pins = autoPins([founding, { category: "recruiter", tier: "legendary" }, { category: "collector", tier: "gold" }]);
    assert.deepEqual(pins.map((badge) => badge.category), ["recruiter", "collector", "founding-collector"]);
  });

  it("stays first when the owner pins it first", () => {
    const earned = [founding, { category: "collector" as const, tier: "gold" as const }];
    assert.deepEqual(profilePins(["founding-collector:legendary", "collector:gold"], earned), earned);
  });
});

describe("badge art and copy", () => {
  const icons = ["recruiter", "founding-collector"] as const;

  it("has an icon file for each new badge, in Slabhold purple and never teal", () => {
    for (const category of icons) {
      assert.ok(isBadgeCategory(category));
      const path = join(process.cwd(), "public", badgeIconSrc(category));
      assert.ok(existsSync(path), path);
      const svg = readFileSync(path, "utf8");
      assert.match(svg, /viewBox="0 0 512 512"/);
      assert.match(svg, /#7C3AED/, "brand purple");
      assert.doesNotMatch(svg, /teal|#14b8a6|#0d9488|#2dd4bf|#5eead4|#0f766e/i);
      assert.doesNotMatch(svg, /<text|<image/, "drawn shapes only");
    }
  });

  it("keeps the banned words out of the badge copy", () => {
    const banned = /\b(best|free|ai|number one|flip|mail)\b/i;
    for (const category of icons) {
      const copy = CATEGORY_COPY[category];
      for (const line of [copy.label, copy.rule, copy.unit, copy.unitOne, tierLabel(category, "legendary")]) {
        assert.doesNotMatch(line, banned, line);
      }
    }
    for (const line of [
      progressLine("founding-collector", 0, null),
      progressLine("founding-collector", 1, "legendary"),
      progressLine("recruiter", 0, null),
    ]) {
      assert.doesNotMatch(line, banned, line);
    }
  });
});

describe("founding collector and recruiter migration file", () => {
  const sql = readFileSync(
    join(process.cwd(), "supabase/migrations/20261201130000_founding_recruiter_badges.sql"),
    "utf8",
  );
  const statements = sql.replace(/^--.*$/gm, "");

  it("is marked unapplied on its first line", () => {
    assert.match(sql, /^-- UNAPPLIED\. Needs review before running\./);
  });

  it("allows the two new categories and keeps the earlier eight", () => {
    for (const category of [...PROGRESS_CATEGORIES, "limited"]) {
      assert.ok(statements.includes(`'${category}'`), category);
    }
    assert.match(statements, /drop constraint if exists user_badges_category;/);
    assert.match(statements, /add constraint user_badges_category check/);
  });

  it("touches only the user_badges check: no profiles change and no grant at all", () => {
    assert.doesNotMatch(statements, /profiles/i);
    assert.doesNotMatch(statements, /\bgrant\b/i);
    assert.doesNotMatch(statements, /create\s+(or replace\s+)?(function|trigger|table|policy|index)/i);
    assert.doesNotMatch(statements, /\b(insert|update|delete)\b/i);
    assert.equal((statements.match(/alter table/gi) ?? []).length, 2);
  });
});
