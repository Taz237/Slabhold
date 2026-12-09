import type { SupabaseClient } from "@supabase/supabase-js";
import { loadHiddenAuthorIds } from "@/lib/safety/filters";
import {
  loadMessagePage,
  loadNotificationPage,
  loadUnreadMessages,
  loadUnreadNotifications,
  mergeById,
} from "./inbox-pages";
import type { DirectMessage, Notification, Profile, SocialSnapshot } from "./types";

/**
 * Notifications and Messages opened cold (a push tap, a reload, a shared
 * link) read their own lists before the site snapshot, so the list draws
 * without waiting on the feed. The snapshot follows and fills in the rest.
 */
export type InboxFirst = {
  user: Profile;
  profiles: Profile[];
  notifications: Notification[];
  messages: DirectMessage[];
  /** The pages as read, for the Load more cursors (lib/social/inbox-pages.ts). */
  inbox: NonNullable<SocialSnapshot["inbox"]>;
};

/** The two list screens. A message thread reads its own page and still waits for the snapshot. */
export function isInboxFirstPath(pathname: string): boolean {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  return path === "/notifications" || path === "/messages";
}

/**
 * The signed-in viewer, their newest notification and message pages with
 * every unread row, and the people those rows name: the same reads, filters
 * and merge the snapshot uses for its inbox. Null for a visitor, or when the
 * viewer's own profile did not come back; the snapshot then answers as before.
 */
export async function loadInboxFirst(supabase: SupabaseClient): Promise<InboxFirst | null> {
  const { data } = await supabase.auth.getSession();
  const viewer = data.session?.user;
  if (!viewer) return null;
  // The hosted reads are a large chunk the provider is already fetching. Asked
  // for here, never imported at the top, so this file stays off the first load.
  const remote = import("./remote");
  // Awaited below. A read that fails first must not leave this one unhandled.
  void remote.catch(() => {});
  const [blockedHidden, mutedHidden] = await Promise.all([
    loadHiddenAuthorIds(supabase, false),
    loadHiddenAuthorIds(supabase, true),
  ]);
  const [notePage, unreadNotes, messagePage, unreadMessages] = await Promise.all([
    loadNotificationPage(supabase, viewer.id, { cursor: null, mutedHidden }),
    loadUnreadNotifications(supabase, viewer.id, mutedHidden),
    loadMessagePage(supabase, viewer.id, { cursor: null, blockedHidden }),
    loadUnreadMessages(supabase, viewer.id, blockedHidden),
  ]);
  const notifications = mergeById(notePage.rows, unreadNotes, "newest");
  const messages = mergeById(messagePage.rows, unreadMessages, "oldest");
  const named = new Set<string>([viewer.id]);
  for (const note of notifications) if (note.actorId) named.add(note.actorId);
  for (const message of messages) {
    named.add(message.senderId);
    named.add(message.receiverId);
  }
  const profiles = await (await remote).loadVisibleProfiles(
    supabase,
    { ids: [...named] },
    { id: viewer.id, email: viewer.email ?? "" },
    blockedHidden,
  );
  const user = profiles.find((profile) => profile.id === viewer.id);
  if (!user) return null;
  return {
    user,
    profiles,
    notifications,
    messages,
    inbox: {
      notifications: notePage,
      unreadNotifications: unreadNotes,
      messages: messagePage,
      unreadMessages,
    },
  };
}

/**
 * The inbox-first read over whatever is in memory: the viewer and their two
 * lists are set, the people it read are added, everything else stays. A
 * snapshot that already holds another viewer is left alone.
 */
export function applyInboxFirst<S extends Pick<SocialSnapshot, "user" | "profiles" | "notifications" | "messages">>(
  existing: S,
  loaded: InboxFirst,
): S {
  if (existing.user && existing.user.id !== loaded.user.id) return existing;
  const read = new Set(loaded.profiles.map((profile) => profile.id));
  return {
    ...existing,
    user: loaded.user,
    profiles: [...loaded.profiles, ...existing.profiles.filter((profile) => !read.has(profile.id))],
    notifications: loaded.notifications,
    messages: loaded.messages,
  };
}
