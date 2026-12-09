import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { apnsBody } from "./apns";
import {
  DAILY_CAP,
  FOLLOWER_LIMIT,
  PER_PERSON_HOURS,
  alertBody,
  alertablePost,
  followedPostPayload,
  limitDecision,
  runFollowedPostAlerts,
  type AlertLogRow,
  type FollowedPost,
  type FollowedPostStore,
} from "./followed-posts";
import type { PushPayload } from "./payload";
import { DEFAULT_PREFS, type NotificationPrefs } from "./prefs";

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
/** Wednesday 2026-12-09, 1:00 PM in New York. */
const NOW = Date.parse("2026-12-09T18:00:00.000Z");
const AUTHOR = "author";

function iso(ms: number) {
  return new Date(ms).toISOString();
}

function post(partial: Partial<FollowedPost> = {}): FollowedPost {
  return {
    id: "p1",
    authorId: AUTHOR,
    createdAt: iso(NOW - MIN),
    hidden: false,
    quotedAuthorId: null,
    threadPosition: null,
    privateContent: false,
    hasCard: true,
    ...partial,
  };
}

type World = {
  posts: FollowedPost[];
  author?: { username: string | null; displayName?: string | null } | null;
  followers: string[];
  /** Followers with no device (push off, or never turned on). */
  noDevice?: string[];
  blocked?: string[];
  muted?: string[];
  prefs?: Record<string, Partial<NotificationPrefs>>;
  log?: AlertLogRow[];
  /** The post is hidden by a safety check after the first read. */
  hiddenBeforeSend?: boolean;
  /** The log table is not there yet. */
  noTable?: boolean;
};

function fakeStore(world: World) {
  const log: AlertLogRow[] = [...(world.log ?? [])];
  const calls = { followers: 0 };
  const store: FollowedPostStore = {
    async recentPosts(authorId, since) {
      return world.posts.filter((item) => item.authorId === authorId && item.createdAt >= since);
    },
    async postAlerted(postId) {
      if (world.noTable) throw new Error("relation does not exist");
      return log.some((row) => row.postId === postId);
    },
    async postVisible() {
      return !world.hiddenBeforeSend;
    },
    async author(authorId) {
      if (world.author === null) return null;
      return {
        id: authorId,
        username: world.author?.username ?? "cardboardking",
        displayName: world.author?.displayName ?? "Jordan Hale",
        avatarUrl: null,
      };
    },
    async followerIds(_authorId, limit) {
      calls.followers += 1;
      return world.followers.slice(0, limit);
    },
    async withDevices(userIds) {
      return new Set(userIds.filter((id) => !(world.noDevice ?? []).includes(id)));
    },
    async blockedWith(_authorId, userIds) {
      return new Set(userIds.filter((id) => (world.blocked ?? []).includes(id)));
    },
    async mutedBy(_authorId, userIds) {
      return new Set(userIds.filter((id) => (world.muted ?? []).includes(id)));
    },
    async prefs(userIds) {
      return new Map(userIds.map((id) => [id, { ...DEFAULT_PREFS, ...world.prefs?.[id] }]));
    },
    async history(userIds, since) {
      if (world.noTable) throw new Error("relation does not exist");
      return log.filter((row) => userIds.includes(row.recipientId) && row.sentAt >= since);
    },
    async claim(row) {
      if (world.noTable) return false;
      const taken = log.some(
        (item) =>
          item.recipientId === row.recipientId &&
          (item.postId === row.postId || (item.sentOn === row.sentOn && item.daySlot === row.daySlot)),
      );
      if (taken) return false;
      log.push(row);
      return true;
    },
  };
  return { store, log, calls };
}

async function run(world: World, now = NOW, fake = fakeStore(world)) {
  const sends: { userId: string; payload: PushPayload }[] = [];
  const counts = await runFollowedPostAlerts({
    store: fake.store,
    deliver: async (userId, payload) => {
      sends.push({ userId, payload });
      return { delivered: 1 };
    },
    authorId: AUTHOR,
    now,
  });
  return { sends, counts, fake };
}

function sent(recipientId: string, authorId: string, agoMs: number, daySlot: number, postId = `old-${agoMs}`): AlertLogRow {
  const at = NOW - agoMs;
  return { recipientId, authorId, postId, sentAt: iso(at), sentOn: iso(at).slice(0, 10), daySlot };
}

describe("followed post alert: wording and where it opens", () => {
  it("says who posted, and calls it a pickup only when a card is attached", () => {
    assert.equal(alertBody("cardboardking", true), "@cardboardking posted a new pickup");
    assert.equal(alertBody("cardboardking", false), "@cardboardking shared a new post");
    assert.equal(alertBody(null, true), "Someone you follow posted a new pickup");
  });

  it("opens the post, and a newer alert about the same person replaces the older one", () => {
    const payload = followedPostPayload({
      post: post({ id: "abc" }),
      author: { id: AUTHOR, username: "cardboardking", displayName: "Jordan Hale", avatarUrl: null },
      ts: NOW,
    });
    assert.equal(payload.title, "Slabhold");
    assert.equal(payload.body, "@cardboardking posted a new pickup");
    assert.equal(payload.url, "/posts/abc");
    assert.equal(payload.kind, "post");
    assert.equal(payload.tag, `followed-post:${AUTHOR}`);
  });

  it("leaves the app icon's unread number alone on the iPhone", () => {
    const payload = followedPostPayload({ post: post(), author: null, ts: NOW });
    const aps = (JSON.parse(apnsBody(payload)) as { aps: Record<string, unknown> }).aps;
    assert.equal("badge" in aps, false);
  });

  it("avoids words the brand never uses", () => {
    for (const text of [alertBody("a", true), alertBody("a", false), alertBody(null, false)]) {
      assert.doesNotMatch(text, /\b(best|ai|free|number one|mail day)\b/i);
    }
  });
});

describe("followed post alert: which post counts", () => {
  it("picks the newest fresh post", () => {
    const picked = alertablePost([post({ id: "old", createdAt: iso(NOW - 5 * MIN) }), post({ id: "new" })], NOW);
    assert.equal(picked?.id, "new");
  });

  it("skips hidden posts, later thread posts, private cards and old posts, and keeps quote posts", () => {
    assert.equal(alertablePost([post({ hidden: true })], NOW), null);
    assert.equal(alertablePost([post({ quotedAuthorId: "quoted" })], NOW)?.id, "p1");
    assert.equal(alertablePost([post({ threadPosition: 1 })], NOW), null);
    assert.equal(alertablePost([post({ privateContent: true })], NOW), null);
    assert.equal(alertablePost([post({ createdAt: iso(NOW - 11 * MIN) })], NOW), null);
    assert.equal(alertablePost([post({ threadPosition: 0 })], NOW)?.id, "p1");
  });

  it("never alerts about a post by someone else", () => {
    assert.equal(alertablePost([post({ authorId: "other" })], NOW, AUTHOR), null);
  });
});

describe("followed post alert: limits", () => {
  it("has the limits the settings screen promises", () => {
    assert.equal(PER_PERSON_HOURS, 6);
    assert.equal(DAILY_CAP, 3);
  });

  it("allows the first alert of the day in slot 1", () => {
    assert.deepEqual(limitDecision([], AUTHOR, "p1", NOW), { allowed: true, daySlot: 1 });
  });

  it("holds back a second alert about the same person inside 6 hours", () => {
    const within = limitDecision([sent("f", AUTHOR, 6 * HOUR - MIN, 1)], AUTHOR, "p1", NOW);
    assert.deepEqual(within, { allowed: false, reason: "person_recent" });
    const after = limitDecision([sent("f", AUTHOR, 6 * HOUR, 1)], AUTHOR, "p1", NOW);
    assert.equal(after.allowed, true);
  });

  it("stops at 3 alerts in any 24 hours, whoever posted", () => {
    const three = [sent("f", "a1", 23 * HOUR, 1), sent("f", "a2", 10 * HOUR, 2), sent("f", "a3", 7 * HOUR, 1)];
    assert.deepEqual(limitDecision(three, AUTHOR, "p1", NOW), { allowed: false, reason: "daily_cap" });
    const aged = [sent("f", "a1", 25 * HOUR, 1), sent("f", "a2", 10 * HOUR, 2), sent("f", "a3", 7 * HOUR, 1)];
    assert.equal(limitDecision(aged, AUTHOR, "p1", NOW).allowed, true);
  });

  it("takes the next open slot of the calendar day", () => {
    // NOW is 18:00 UTC: 7 and 10 hours ago are the same UTC day.
    const two = [sent("f", "a2", 10 * HOUR, 1), sent("f", "a3", 7 * HOUR, 2)];
    assert.deepEqual(limitDecision(two, AUTHOR, "p1", NOW), { allowed: true, daySlot: 3 });
  });

  it("never alerts twice about one post", () => {
    const same = [sent("f", "someone-else", 12 * HOUR, 1, "p1")];
    assert.deepEqual(limitDecision(same, AUTHOR, "p1", NOW), { allowed: false, reason: "already_sent" });
  });

  it("sends one alert per follower and records it before sending", async () => {
    const { sends, counts, fake } = await run({ posts: [post()], followers: ["f1", "f2"] });
    assert.deepEqual(sends.map((send) => send.userId).sort(), ["f1", "f2"]);
    assert.equal(sends[0]!.payload.body, "@cardboardking posted a new pickup");
    assert.equal(sends[0]!.payload.url, "/posts/p1");
    assert.equal(counts.sent, 2);
    assert.equal(fake.log.length, 2);
  });

  it("does not alert again when the same person posts twice inside 6 hours", async () => {
    const world: World = { posts: [post()], followers: ["f1"] };
    const fake = fakeStore(world);
    assert.equal((await run(world, NOW, fake)).sends.length, 1);
    world.posts = [post({ id: "p2", createdAt: iso(NOW + HOUR - MIN) })];
    const second = await run(world, NOW + HOUR, fake);
    assert.equal(second.sends.length, 0);
    assert.equal(second.counts.limited, 1);
    world.posts = [post({ id: "p3", createdAt: iso(NOW + 6 * HOUR) })];
    assert.equal((await run(world, NOW + 6 * HOUR + MIN, fake)).sends.length, 1);
  });

  it("stops at the daily cap across different people", async () => {
    const log = [sent("f1", "a1", 20 * HOUR, 1), sent("f1", "a2", 9 * HOUR, 1), sent("f1", "a3", 8 * HOUR, 2)];
    const { sends, counts } = await run({ posts: [post()], followers: ["f1", "f2"], log });
    assert.deepEqual(sends.map((send) => send.userId), ["f2"]);
    assert.equal(counts.limited, 1);
  });

  it("does nothing on a second flush for a post that already went out", async () => {
    const world: World = { posts: [post()], followers: ["f1"] };
    const fake = fakeStore(world);
    await run(world, NOW, fake);
    const again = await run(world, NOW + MIN, fake);
    assert.equal(again.sends.length, 0);
    assert.equal(fake.calls.followers, 1);
  });

  it("loses the race quietly when another flush already recorded the alert", async () => {
    const world: World = { posts: [post()], followers: ["f1"] };
    const fake = fakeStore(world);
    const claim = fake.store.claim;
    fake.store.claim = async (row) => {
      await claim(row);
      return false;
    };
    const { sends, counts } = await run(world, NOW, fake);
    assert.equal(sends.length, 0);
    assert.equal(counts.limited, 1);
  });

  it("looks at a bounded number of followers", async () => {
    const followers = Array.from({ length: FOLLOWER_LIMIT + 50 }, (_, index) => `f${index}`);
    const { sends } = await run({ posts: [post()], followers });
    assert.equal(sends.length, FOLLOWER_LIMIT);
  });
});

describe("followed post alert: opt-out, push off and quiet hours", () => {
  it("skips followers who turned the switch off", async () => {
    const { sends, counts } = await run({
      posts: [post()],
      followers: ["f1", "f2"],
      prefs: { f1: { followedPost: false } },
    });
    assert.deepEqual(sends.map((send) => send.userId), ["f2"]);
    assert.equal(counts.skipped, 1);
  });

  it("skips followers with no device, without recording anything for them", async () => {
    const { sends, fake } = await run({ posts: [post()], followers: ["f1", "f2"], noDevice: ["f1"] });
    assert.deepEqual(sends.map((send) => send.userId), ["f2"]);
    assert.deepEqual(fake.log.map((row) => row.recipientId), ["f2"]);
  });

  it("skips followers inside their quiet hours", async () => {
    const quiet = { quietEnabled: true, quietStart: "12:00", quietEnd: "14:00", timeZone: "America/New_York" };
    const { sends } = await run({ posts: [post()], followers: ["f1", "f2"], prefs: { f1: quiet } });
    assert.deepEqual(sends.map((send) => send.userId), ["f2"]);
  });
});

describe("followed post alert: blocks and mutes", () => {
  it("skips a follower when either side blocked the other", async () => {
    const { sends, fake } = await run({ posts: [post()], followers: ["f1", "f2"], blocked: ["f1"] });
    assert.deepEqual(sends.map((send) => send.userId), ["f2"]);
    assert.deepEqual(fake.log.map((row) => row.recipientId), ["f2"]);
  });

  it("skips a follower who muted the poster", async () => {
    const { sends, counts } = await run({ posts: [post()], followers: ["f1", "f2"], muted: ["f2"] });
    assert.deepEqual(sends.map((send) => send.userId), ["f1"]);
    assert.equal(counts.skipped, 1);
  });
});

describe("followed post alert: who and what never alerts", () => {
  it("never alerts the poster", async () => {
    const { sends } = await run({ posts: [post()], followers: [AUTHOR, "f1"] });
    assert.deepEqual(sends.map((send) => send.userId), ["f1"]);
  });

  it("alerts followers about a quote post", async () => {
    const { sends, counts } = await run({ posts: [post({ quotedAuthorId: "quoted" })], followers: ["f1", "f2"] });
    assert.deepEqual(sends.map((send) => send.userId).sort(), ["f1", "f2"]);
    assert.equal(sends[0]!.payload.url, "/posts/p1");
    assert.equal(counts.sent, 2);
  });

  it("skips the person quoted when they follow the poster: they already get the quote push", async () => {
    const { sends, counts, fake } = await run({ posts: [post({ quotedAuthorId: "f1" })], followers: ["f1", "f2"] });
    assert.deepEqual(sends.map((send) => send.userId), ["f2"]);
    assert.equal(counts.skipped, 1);
    // Nothing recorded for them, so it doesn't use up one of their 3 a day.
    assert.deepEqual(fake.log.map((row) => row.recipientId), ["f2"]);
  });

  it("holds quote posts to the same 6-hour and 3-a-day limits", async () => {
    const world: World = { posts: [post()], followers: ["f1"] };
    const fake = fakeStore(world);
    assert.equal((await run(world, NOW, fake)).sends.length, 1);
    world.posts = [post({ id: "q1", quotedAuthorId: "quoted", createdAt: iso(NOW + HOUR - MIN) })];
    const again = await run(world, NOW + HOUR, fake);
    assert.equal(again.sends.length, 0);
    assert.equal(again.counts.limited, 1);

    const log = [sent("f1", "a1", 20 * HOUR, 1), sent("f1", "a2", 9 * HOUR, 1), sent("f1", "a3", 8 * HOUR, 2)];
    const capped = await run({ posts: [post({ quotedAuthorId: "quoted" })], followers: ["f1"], log });
    assert.equal(capped.sends.length, 0);
    assert.equal(capped.counts.limited, 1);
  });

  it("sends nothing when the newest post is hidden or holds a private card", async () => {
    for (const partial of [{ hidden: true }, { privateContent: true }]) {
      const { sends, fake } = await run({ posts: [post(partial)], followers: ["f1"] });
      assert.equal(sends.length, 0);
      assert.equal(fake.calls.followers, 0);
    }
  });

  it("sends nothing when there is no fresh post (a like, reply or repost caused the flush)", async () => {
    const { sends, fake } = await run({ posts: [], followers: ["f1"] });
    assert.equal(sends.length, 0);
    assert.equal(fake.calls.followers, 0);
  });

  it("stops when a safety check hides the post before the send", async () => {
    const { sends, counts, fake } = await run({ posts: [post()], followers: ["f1", "f2"], hiddenBeforeSend: true });
    assert.equal(sends.length, 0);
    assert.equal(fake.log.length, 0);
    assert.equal(counts.sent, 0);
  });

  it("sends nothing when the poster's account is gone", async () => {
    const { sends } = await run({ posts: [post()], followers: ["f1"], author: null });
    assert.equal(sends.length, 0);
  });

  it("sends nothing, and never throws, before the migration has run", async () => {
    const { sends, counts } = await run({ posts: [post()], followers: ["f1"], noTable: true });
    assert.equal(sends.length, 0);
    assert.equal(counts.sent, 0);
  });

  it("counts a failed delivery and still never sends it twice", async () => {
    const world: World = { posts: [post()], followers: ["f1"] };
    const fake = fakeStore(world);
    const counts = await runFollowedPostAlerts({
      store: fake.store,
      deliver: async () => {
        throw new Error("push service down");
      },
      authorId: AUTHOR,
      now: NOW,
    });
    assert.equal(counts.failed, 1);
    assert.equal((await run(world, NOW + MIN, fake)).sends.length, 0);
  });
});

describe("followed post alert: wiring", () => {
  const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");

  it("runs from the flush the poster's app sends, after the outbox", () => {
    const route = read("app/api/push/flush/route.ts");
    assert.match(route, /runFollowedPostAlerts/);
    assert.ok(route.indexOf("await flushForActor(") < route.indexOf("await alertFollowers("));
  });

  it("ships its database change as an unapplied migration with an undo note", () => {
    const sql = read("supabase/migrations/20261209120000_followed_post_push.sql");
    assert.match(sql, /^-- UNAPPLIED\. Needs review before running\./);
    assert.match(sql, /push_followed_post boolean not null default true/);
    assert.match(sql, /followed_post_push_log/);
    assert.match(sql, /To undo/);
    assert.match(sql, new RegExp(`day_slot between 1 and ${DAILY_CAP}`));
  });
});
