import { FALLBACK_ICON, pushIcon, type PushActor, type PushPayload } from "./payload";
import type { NotificationPrefs } from "./prefs";
import { inQuietHours } from "./quiet-hours";

/**
 * The push a follower gets when someone they follow posts:
 *
 *   "@cardboardking posted a new pickup"   the post has a card attached
 *   "@cardboardking shared a new post"     it has none
 *
 * It opens the post. Only a new post counts: replies and reposts live in
 * their own tables and never get here. A quote post counts too, except for
 * the person quoted, who already gets the quote push. A thread alerts once,
 * for its first post.
 *
 * Limits, per follower:
 *   - one alert about the same person every 6 hours, and
 *   - 3 alerts in any 24 hours, whoever posted.
 *
 * The poster's own app sends /api/push/flush right after posting, and that
 * run sends these. A row in public.followed_post_push_log is written before
 * each send, so a second flush (or two at once) can never send it again.
 * Until that table exists nothing is sent.
 */

/** One alert about the same person per this many hours. */
export const PER_PERSON_HOURS = 6;
/** Alerts one follower may get in any 24 hours, and on one calendar day (UTC). */
export const DAILY_CAP = 3;
/** Only a post this new alerts: the flush comes right after posting. */
export const POST_FRESH_MS = 10 * 60 * 1000;
/** Followers looked at for one post. */
export const FOLLOWER_LIMIT = 1000;
/** Followers worked on at once. */
const BATCH = 8;
/** A run stops starting new followers after this long. */
const BUDGET_MS = 20_000;

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export type FollowedPost = {
  id: string;
  authorId: string;
  createdAt: string;
  /** Hidden by a report or a safety check. */
  hidden: boolean;
  /** A quote post: who wrote the post it quotes. Null on any other post. */
  quotedAuthorId: string | null;
  /** Null on a normal post. 0 is the first post of a thread. */
  threadPosition: number | null;
  /** A card attached to it is private. */
  privateContent: boolean;
  /** At least one public card is attached. */
  hasCard: boolean;
};

/** One row of public.followed_post_push_log. */
export type AlertLogRow = {
  recipientId: string;
  authorId: string;
  postId: string;
  sentAt: string;
  /** UTC date of sentAt. */
  sentOn: string;
  /** 1 to DAILY_CAP: which of that day's alerts this is. */
  daySlot: number;
};

export interface FollowedPostStore {
  /** This account's posts made at or after `since`, read fresh. */
  recentPosts(authorId: string, since: string): Promise<FollowedPost[]>;
  /** An alert about this post was already recorded for someone. */
  postAlerted(postId: string): Promise<boolean>;
  /** The post still exists and is not hidden, read fresh. */
  postVisible(postId: string): Promise<boolean>;
  author(authorId: string): Promise<PushActor | null>;
  followerIds(authorId: string, limit: number): Promise<string[]>;
  /** Those with a web push subscription or an iPhone device. */
  withDevices(userIds: readonly string[]): Promise<Set<string>>;
  /** Those who blocked the author, or whom the author blocked. */
  blockedWith(authorId: string, userIds: readonly string[]): Promise<Set<string>>;
  /** Those who muted the author. */
  mutedBy(authorId: string, userIds: readonly string[]): Promise<Set<string>>;
  prefs(userIds: readonly string[]): Promise<Map<string, NotificationPrefs>>;
  /** Alerts recorded for these people at or after `since`. */
  history(userIds: readonly string[], since: string): Promise<AlertLogRow[]>;
  /**
   * Records the alert. True only for the call that wrote the row: false when
   * the post or the day's slot was already taken, or the write failed. Never throws.
   */
  claim(row: AlertLogRow): Promise<boolean>;
}

/** The newest post that may alert, or null. */
export function alertablePost(posts: readonly FollowedPost[], now: number, authorId?: string): FollowedPost | null {
  const newest = [...posts]
    .filter((post) => !authorId || post.authorId === authorId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    // A thread's posts share one insert: its first post is the one that counts.
    .find((post) => post.threadPosition === null || post.threadPosition === 0);
  if (!newest) return null;
  const created = Date.parse(newest.createdAt);
  if (!Number.isFinite(created) || now - created > POST_FRESH_MS) return null;
  if (newest.hidden || newest.privateContent) return null;
  return newest;
}

/** "@cardboardking posted a new pickup" */
export function alertBody(username: string | null | undefined, hasCard: boolean): string {
  const handle = username?.trim();
  const who = handle ? `@${handle}` : "Someone you follow";
  return hasCard ? `${who} posted a new pickup` : `${who} shared a new post`;
}

export function followedPostPayload(input: { post: FollowedPost; author: PushActor | null; ts: number }): PushPayload {
  return {
    v: 1,
    title: "Slabhold",
    body: alertBody(input.author?.username, input.post.hasCard),
    // One tag per person: a newer alert replaces the older one on the device.
    tag: `followed-post:${input.post.authorId}`,
    url: `/posts/${encodeURIComponent(input.post.id)}`,
    kind: "post",
    badge: 0,
    renotify: true,
    ts: input.ts,
    icon: input.author ? pushIcon(input.author.avatarUrl) : FALLBACK_ICON,
  };
}

export type LimitDecision =
  | { allowed: true; daySlot: number }
  | { allowed: false; reason: "already_sent" | "person_recent" | "daily_cap" };

/** Whether one follower may get this alert, from the alerts already recorded for them. */
export function limitDecision(
  history: readonly Pick<AlertLogRow, "authorId" | "postId" | "sentAt" | "sentOn">[],
  authorId: string,
  postId: string,
  now: number,
): LimitDecision {
  if (history.some((row) => row.postId === postId)) return { allowed: false, reason: "already_sent" };
  const age = (row: { sentAt: string }) => now - Date.parse(row.sentAt);
  if (history.some((row) => row.authorId === authorId && age(row) < PER_PERSON_HOURS * HOUR_MS)) {
    return { allowed: false, reason: "person_recent" };
  }
  if (history.filter((row) => age(row) < DAY_MS).length >= DAILY_CAP) return { allowed: false, reason: "daily_cap" };
  // The slot is unique per follower and day in the database, so two flushes
  // at once can't both take it, and the day can never hold more than the cap.
  const today = new Date(now).toISOString().slice(0, 10);
  const daySlot = history.filter((row) => row.sentOn === today).length + 1;
  if (daySlot > DAILY_CAP) return { allowed: false, reason: "daily_cap" };
  return { allowed: true, daySlot };
}

export type FollowedPostCounts = {
  /** Followers with a device who were looked at. */
  checked: number;
  sent: number;
  /** Held back by a limit, or another flush got there first. */
  limited: number;
  /** Blocked, muted, switched off, in quiet hours, or the person a quote post quotes. */
  skipped: number;
  failed: number;
};

type Outcome = "sent" | "limited" | "skipped" | "failed";

/**
 * Sends the alert for this account's newest post to the followers who may
 * get it. Never throws: a missing table or a bad read sends nothing.
 */
export async function runFollowedPostAlerts(input: {
  store: FollowedPostStore;
  deliver: (userId: string, payload: PushPayload) => Promise<{ delivered: number }>;
  authorId: string;
  now: number;
}): Promise<FollowedPostCounts> {
  const { store, authorId, now } = input;
  const counts: FollowedPostCounts = { checked: 0, sent: 0, limited: 0, skipped: 0, failed: 0 };
  const at = new Date(now).toISOString();

  let post: FollowedPost | null;
  let author: PushActor | null;
  let recipients: string[];
  let blocked: Set<string>;
  let muted: Set<string>;
  let prefs: Map<string, NotificationPrefs>;
  const history = new Map<string, AlertLogRow[]>();
  try {
    const since = new Date(now - POST_FRESH_MS).toISOString();
    post = alertablePost(await store.recentPosts(authorId, since), now, authorId);
    if (!post) return counts;
    // A later flush (the poster liked something) finds the post already done.
    if (await store.postAlerted(post.id)) return counts;
    author = await store.author(authorId);
    if (!author) return counts;
    const followers = (await store.followerIds(authorId, FOLLOWER_LIMIT)).filter((id) => id && id !== authorId);
    const devices = await store.withDevices(followers);
    recipients = followers.filter((id) => devices.has(id));
    if (recipients.length === 0) return counts;
    [blocked, muted, prefs] = await Promise.all([
      store.blockedWith(authorId, recipients),
      store.mutedBy(authorId, recipients),
      store.prefs(recipients),
    ]);
    for (const row of await store.history(recipients, new Date(now - DAY_MS).toISOString())) {
      const rows = history.get(row.recipientId) ?? [];
      rows.push(row);
      history.set(row.recipientId, rows);
    }
  } catch {
    return counts;
  }

  const payload = followedPostPayload({ post, author, ts: Date.parse(post.createdAt) });
  const postId = post.id;
  const quotedAuthorId = post.quotedAuthorId;

  async function one(recipientId: string): Promise<Outcome> {
    // The person quoted already gets the quote push: one push, not two.
    if (recipientId === quotedAuthorId) return "skipped";
    if (blocked.has(recipientId) || muted.has(recipientId)) return "skipped";
    const own = prefs.get(recipientId);
    if (!own || !own.followedPost || inQuietHours(own, new Date(now))) return "skipped";
    const decision = limitDecision(history.get(recipientId) ?? [], authorId, postId, now);
    if (!decision.allowed) return "limited";
    // Claimed first: whatever happens to the send, it never goes out twice.
    const row: AlertLogRow = { recipientId, authorId, postId, sentAt: at, sentOn: at.slice(0, 10), daySlot: decision.daySlot };
    if (!(await store.claim(row))) return "limited";
    const result = await input.deliver(recipientId, payload);
    return result.delivered > 0 ? "sent" : "failed";
  }

  const started = Date.now();
  for (let index = 0; index < recipients.length; index += BATCH) {
    if (Date.now() - started > BUDGET_MS) break;
    // Read again before every batch: a post hidden in the meantime stops here.
    if (!(await store.postVisible(postId).catch(() => false))) break;
    const batch = recipients.slice(index, index + BATCH);
    const results = await Promise.allSettled(batch.map((recipientId) => one(recipientId)));
    for (const result of results) {
      counts.checked += 1;
      counts[result.status === "fulfilled" ? result.value : "failed"] += 1;
    }
  }
  return counts;
}
