import type { SupabaseClient } from "@supabase/supabase-js";
import { loadHiddenAuthorIds } from "@/lib/safety/filters";
import { cancellable } from "./inbox-first";
import { emptyInboxCursors, loadMessagePage, mergeNewestPage, type InboxCursors, type InboxPage } from "./inbox-pages";
import type { DirectMessage, FollowEdge, Profile, SocialSnapshot } from "./types";

/**
 * A message thread or a profile opened cold (a push tap, a reload, a shared
 * link) reads what its first screen shows while the site snapshot loads, so
 * the header and the messages draw without waiting on the feed. The snapshot
 * lands after and fills in the rest.
 */
export type ScreenFirstRead = {
  /** Null for a visitor looking at someone's profile. */
  user: Profile | null;
  profiles: Profile[];
  /** The viewer's follow of `followsFor`, when there is one. */
  follows: FollowEdge[];
  /** Whose profile the follow read was for. Null: no follow read (a thread, your own profile, a visitor). */
  followsFor: string | null;
  /** A thread's newest page, as read, with where Load older continues. */
  thread: { partnerId: string; page: InboxPage<DirectMessage> } | null;
};

/** Which first screen a path names. `username` null: the viewer's own profile at /profile. */
export type ScreenFirst = { screen: "thread"; username: string } | { screen: "profile"; username: string | null };

/** The first screen `pathname` opens, or null for every screen that has no first read (see isScreenFirstPath). */
export function screenFirstFor(pathname: string): ScreenFirst | null {
  if (/^\/profile\/*$/.test(pathname)) return { screen: "profile", username: null };
  const match = /^\/(u|messages)\/([^/]+)\/*$/.exec(pathname);
  if (!match) return null;
  try {
    return { screen: match[1] === "u" ? "profile" : "thread", username: decodeURIComponent(match[2]) };
  } catch {
    return null;
  }
}

const handle = (name: string) => name.trim().replace(/^@+/, "").toLowerCase();

/**
 * The viewer and the person the screen names in one round trip, then that
 * thread's newest page or the viewer's follow of that person. The same loaders
 * and block filter the snapshot uses. Null when this read has nothing to draw
 * (a visitor's thread or own profile, someone missing or hidden from the
 * viewer, a thread with yourself): the snapshot then answers as before.
 */
export async function loadScreenFirst(
  client: SupabaseClient,
  request: ScreenFirst,
  signal?: AbortSignal,
): Promise<ScreenFirstRead | null> {
  const supabase = signal ? cancellable(client, signal) : client;
  const { data } = await supabase.auth.getSession();
  const session = data.session?.user ?? null;
  if (!session && (request.screen === "thread" || !request.username)) return null;
  const viewer = session ? { id: session.id, email: session.email ?? "" } : null;
  // The hosted reads are a large chunk the provider is already fetching. Asked
  // for here, never imported at the top, so this file stays off the first load.
  const remote = import("./remote");
  // Awaited below. A read that fails first must not leave this one unhandled.
  void remote.catch(() => {});
  const name = request.username ? handle(request.username) : null;
  // Hidden people are dropped below instead of in the query, so the two reads share a round trip.
  const [hidden, profiles] = await Promise.all([
    viewer ? loadHiddenAuthorIds(supabase, false) : Promise.resolve<string[]>([]),
    remote.then((lib) =>
      lib.loadVisibleProfiles(supabase, { ids: viewer ? [viewer.id] : [], usernames: name ? [name] : [] }, viewer, []),
    ),
  ]);
  const user = viewer ? (profiles.find((profile) => profile.id === viewer.id) ?? null) : null;
  if (viewer && !user) return null;
  const target = name ? profiles.find((profile) => profile.username.toLowerCase() === name) : user;
  if (!target || hidden.includes(target.id)) return null;

  if (request.screen === "thread") {
    if (!viewer || target.id === viewer.id) return null;
    const page = await loadMessagePage(supabase, viewer.id, { cursor: null, blockedHidden: hidden, partnerId: target.id });
    return { user, profiles, follows: [], followsFor: null, thread: { partnerId: target.id, page } };
  }

  if (!viewer || target.id === viewer.id) return { user, profiles, follows: [], followsFor: null, thread: null };
  const edge = await supabase
    .from("follows")
    .select("follower_id, following_id, created_at")
    .eq("follower_id", viewer.id)
    .eq("following_id", target.id)
    .limit(1);
  if (edge.error) throw new Error(edge.error.message);
  const follows = ((edge.data ?? []) as { follower_id: string; following_id: string; created_at: string }[]).map(
    (row): FollowEdge => ({ followerId: row.follower_id, followingId: row.following_id, createdAt: row.created_at }),
  );
  return { user, profiles, follows, followsFor: target.id, thread: null };
}

/**
 * The first read over whatever is in memory: the viewer is set, the people,
 * the follow edge and the thread's page are added, everything else stays.
 * A snapshot that already holds another viewer is left alone.
 */
export function applyScreenFirst<S extends Pick<SocialSnapshot, "user" | "profiles" | "follows" | "messages">>(
  existing: S,
  loaded: ScreenFirstRead,
): S {
  if (existing.user && existing.user.id !== loaded.user?.id) return existing;
  const viewerId = loaded.user?.id ?? null;
  const read = new Set(loaded.profiles.map((profile) => profile.id));
  const subject = loaded.followsFor;
  const partnerId = loaded.thread?.partnerId ?? null;
  const pair = (message: DirectMessage) =>
    (message.senderId === viewerId && message.receiverId === partnerId) ||
    (message.senderId === partnerId && message.receiverId === viewerId);
  return {
    ...existing,
    user: loaded.user ?? existing.user,
    profiles: [...loaded.profiles, ...existing.profiles.filter((profile) => !read.has(profile.id))],
    follows: subject
      ? [
          ...existing.follows.filter((edge) => !(edge.followerId === viewerId && edge.followingId === subject)),
          ...loaded.follows,
        ]
      : existing.follows,
    messages: loaded.thread
      ? mergeNewestPage(existing.messages, loaded.thread.page.rows, {
          complete: !loaded.thread.page.next,
          order: "oldest",
          within: pair,
        })
      : existing.messages,
  };
}

/** The thread's Load older cursor after the first read, so the thread screen does not read its page again. */
export function cursorsAfterScreenFirst(current: InboxCursors, loaded: ScreenFirstRead): InboxCursors {
  const viewerId = loaded.user?.id ?? null;
  if (!loaded.thread || !viewerId) return current;
  const base = current.viewerId === viewerId ? current : { ...emptyInboxCursors(), viewerId };
  return { ...base, threads: { ...base.threads, [loaded.thread.partnerId]: loaded.thread.page.next } };
}

/**
 * The first read for the screen at `pathname`, ready for the provider to lay
 * over what it holds. `ok` false: nothing to draw early, and both steps leave
 * what they are given as it is.
 */
export async function readScreenFirst(client: SupabaseClient, pathname: string, signal?: AbortSignal) {
  const request = screenFirstFor(pathname);
  const loaded = request ? await loadScreenFirst(client, request, signal) : null;
  return {
    ok: Boolean(loaded),
    apply: <S extends Pick<SocialSnapshot, "user" | "profiles" | "follows" | "messages">>(existing: S): S =>
      loaded ? applyScreenFirst(existing, loaded) : existing,
    cursors: (current: InboxCursors): InboxCursors => (loaded ? cursorsAfterScreenFirst(current, loaded) : current),
  };
}
