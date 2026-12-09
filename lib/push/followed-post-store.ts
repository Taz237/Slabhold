import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { attachedCardIds, trendingPostPrivacy, type TrendingCardRow } from "@/lib/social/trending";
import type { AlertLogRow, FollowedPost, FollowedPostStore } from "./followed-posts";
import { prefsFromRow, type NotificationPrefs, type PrefsRow } from "./prefs";

const LOG = "followed_post_push_log";
const ID_CHUNK = 200;
/** Posts read for one flush: a 10-post thread and a few more. */
const POST_LIMIT = 20;
const LOG_KEEP_DAYS = 30;

function check(error: { message: string } | null, label: string) {
  if (error) throw new Error(`${label}: ${error.message}`);
}

function chunks<T>(items: readonly T[], size: number): T[][] {
  const groups: T[][] = [];
  for (let index = 0; index < items.length; index += size) groups.push(items.slice(index, index + size));
  return groups;
}

type PostRow = {
  id: string;
  user_id: string;
  created_at: string;
  hidden_at: string | null;
  quoted_post_id: string | null;
  thread_position: number | null;
  card: unknown;
  meta: unknown;
};

type LogRow = {
  recipient_id: string;
  author_id: string;
  post_id: string;
  sent_at: string;
  sent_on: string;
  day_slot: number;
};

/** user_id values of `table` among these ids. `optional`: a missing table reads as none. */
async function owners(admin: SupabaseClient, table: string, userIds: readonly string[], optional: boolean) {
  const found: string[] = [];
  for (const group of chunks(userIds, ID_CHUNK)) {
    const { data, error } = await admin.from(table).select("user_id").in("user_id", group);
    // push_apns_devices may not exist on an older database: none.
    if (error && optional) return [];
    check(error, table);
    for (const row of (data ?? []) as { user_id: string | null }[]) if (row.user_id) found.push(row.user_id);
  }
  return found;
}

/**
 * The service-role reads and the one write behind the followed-post alert.
 * It reads who follows, blocks and mutes whom, and never changes any of it.
 */
export function followedPostStore(admin: SupabaseClient): FollowedPostStore {
  return {
    async recentPosts(authorId, since) {
      const { data, error } = await admin
        .from("posts")
        .select("id, user_id, created_at, hidden_at, quoted_post_id, thread_position, card, meta")
        .eq("user_id", authorId)
        .gte("created_at", since)
        .order("created_at", { ascending: false })
        .limit(POST_LIMIT);
      check(error, "posts");
      const rows = (data ?? []) as PostRow[];
      if (rows.length === 0) return [];

      const linked = new Map<string, string[]>();
      const links = await admin
        .from("post_cards")
        .select("post_id, card_id, position")
        .in("post_id", rows.map((row) => row.id))
        .order("position", { ascending: true });
      check(links.error, "post_cards");
      for (const row of (links.data ?? []) as { post_id: string; card_id: string }[]) {
        linked.set(row.post_id, [...(linked.get(row.post_id) ?? []), row.card_id]);
      }

      const attached = new Map(
        rows.map((row) => [row.id, attachedCardIds({ card: row.card, meta: row.meta, linked: linked.get(row.id) })]),
      );
      const cardIds = [...new Set([...attached.values()].flat())];
      const cards = new Map<string, TrendingCardRow>();
      for (const group of chunks(cardIds, ID_CHUNK)) {
        const found = await admin.from("cards").select("id, is_public, player").in("id", group);
        check(found.error, "cards");
        for (const row of (found.data ?? []) as { id: string; is_public: boolean | null; player: string | null }[]) {
          cards.set(row.id, { id: row.id, isPublic: row.is_public === true, player: row.player ?? "" });
        }
      }

      // Who wrote each quoted post: they already get the quote push.
      const quotedIds = [...new Set(rows.map((row) => row.quoted_post_id).filter((id): id is string => Boolean(id)))];
      const quotedAuthors = new Map<string, string>();
      if (quotedIds.length > 0) {
        const quoted = await admin.from("posts").select("id, user_id").in("id", quotedIds);
        check(quoted.error, "posts");
        for (const row of (quoted.data ?? []) as { id: string; user_id: string }[]) quotedAuthors.set(row.id, row.user_id);
      }

      return rows.map((row): FollowedPost => {
        const ids = attached.get(row.id) ?? [];
        return {
          id: row.id,
          authorId: row.user_id,
          createdAt: row.created_at,
          hidden: row.hidden_at !== null,
          quotedAuthorId: row.quoted_post_id ? (quotedAuthors.get(row.quoted_post_id) ?? null) : null,
          threadPosition: row.thread_position,
          // The same rule as Trending: one private card keeps the whole post out.
          privateContent: trendingPostPrivacy(ids, cards).privateContent,
          hasCard: ids.some((id) => cards.get(id)?.isPublic === true),
        };
      });
    },
    async postAlerted(postId) {
      const { count, error } = await admin.from(LOG).select("id", { count: "exact", head: true }).eq("post_id", postId);
      // No table yet: this throws, and the run sends nothing.
      check(error, LOG);
      return (count ?? 0) > 0;
    },
    async postVisible(postId) {
      const { data, error } = await admin.from("posts").select("id, hidden_at").eq("id", postId).maybeSingle();
      check(error, "posts");
      return Boolean(data) && (data as { hidden_at: string | null }).hidden_at === null;
    },
    async author(authorId) {
      const { data, error } = await admin
        .from("profiles")
        .select("id, display_name, username, avatar_url")
        .eq("id", authorId)
        .maybeSingle();
      check(error, "profiles");
      if (!data) return null;
      const row = data as { id: string; display_name: string | null; username: string | null; avatar_url: string | null };
      return { id: row.id, displayName: row.display_name, username: row.username, avatarUrl: row.avatar_url };
    },
    async followerIds(authorId, limit) {
      const { data, error } = await admin
        .from("follows")
        .select("follower_id")
        .eq("following_id", authorId)
        .order("created_at", { ascending: true })
        .limit(limit);
      check(error, "follows");
      return ((data ?? []) as { follower_id: string | null }[]).map((row) => row.follower_id ?? "").filter(Boolean);
    },
    async withDevices(userIds) {
      const [web, iphone] = await Promise.all([
        owners(admin, "push_subscriptions", userIds, false),
        owners(admin, "push_apns_devices", userIds, true),
      ]);
      return new Set([...web, ...iphone]);
    },
    async blockedWith(authorId, userIds) {
      const found = new Set<string>();
      for (const group of chunks(userIds, ID_CHUNK)) {
        const [theirs, own] = await Promise.all([
          admin.from("blocks").select("blocker_id").eq("blocked_id", authorId).in("blocker_id", group),
          admin.from("blocks").select("blocked_id").eq("blocker_id", authorId).in("blocked_id", group),
        ]);
        check(theirs.error, "blocks");
        check(own.error, "blocks");
        for (const row of (theirs.data ?? []) as { blocker_id: string }[]) found.add(row.blocker_id);
        for (const row of (own.data ?? []) as { blocked_id: string }[]) found.add(row.blocked_id);
      }
      return found;
    },
    async mutedBy(authorId, userIds) {
      const found = new Set<string>();
      for (const group of chunks(userIds, ID_CHUNK)) {
        const { data, error } = await admin.from("mutes").select("muter_id").eq("muted_id", authorId).in("muter_id", group);
        check(error, "mutes");
        for (const row of (data ?? []) as { muter_id: string }[]) found.add(row.muter_id);
      }
      return found;
    },
    async prefs(userIds) {
      // No row means the defaults.
      const out = new Map<string, NotificationPrefs>(userIds.map((id) => [id, prefsFromRow(null)]));
      for (const group of chunks(userIds, ID_CHUNK)) {
        const { data, error } = await admin.from("notification_prefs").select("*").in("user_id", group);
        check(error, "notification_prefs");
        for (const row of (data ?? []) as (PrefsRow & { user_id: string })[]) out.set(row.user_id, prefsFromRow(row));
      }
      return out;
    },
    async history(userIds, since) {
      const out: AlertLogRow[] = [];
      for (const group of chunks(userIds, ID_CHUNK)) {
        const { data, error } = await admin
          .from(LOG)
          .select("recipient_id, author_id, post_id, sent_at, sent_on, day_slot")
          .gte("sent_at", since)
          .in("recipient_id", group);
        // No table yet: claim() fails too, so nothing sends.
        check(error, LOG);
        for (const row of (data ?? []) as LogRow[]) {
          out.push({
            recipientId: row.recipient_id,
            authorId: row.author_id,
            postId: row.post_id,
            sentAt: row.sent_at,
            sentOn: row.sent_on,
            daySlot: row.day_slot,
          });
        }
      }
      return out;
    },
    async claim(row) {
      try {
        // A plain insert: either unique key (the post, or the day's slot)
        // already taken is an error, and that reads as "not yours".
        const { data, error } = await admin
          .from(LOG)
          .insert({
            recipient_id: row.recipientId,
            author_id: row.authorId,
            post_id: row.postId,
            sent_at: row.sentAt,
            sent_on: row.sentOn,
            day_slot: row.daySlot,
          })
          .select("recipient_id");
        if (error) return false;
        return Array.isArray(data) && data.length === 1;
      } catch {
        return false;
      }
    },
  };
}

/** Drops log rows older than 30 days. Never throws (the table may not exist yet). */
export async function pruneFollowedPostLog(admin: SupabaseClient, now: number): Promise<void> {
  try {
    const before = new Date(now - LOG_KEEP_DAYS * 24 * 60 * 60 * 1000).toISOString();
    await admin.from(LOG).delete().lt("sent_at", before);
  } catch {
    // Bookkeeping only.
  }
}
