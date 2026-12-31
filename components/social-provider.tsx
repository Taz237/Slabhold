"use client";

import {
  createContext,
  startTransition,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { withFollowEdge } from "@/lib/social/follow-edge";
import { usePathname } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import { trackEvent } from "@/lib/analytics";
import { pingBadgeCheck } from "@/lib/badges/client";
import { clearNewCardDraft } from "@/lib/cards/new-card-draft";
import { clearComposeDraft } from "@/lib/social/compose-draft";
import { clearSignedOutDevice } from "@/lib/auth/sign-out-cleanup";
import { profileChangeRefreshesBoard } from "@/lib/leaderboard/profile-refresh";
import { revalidateValueBoardForAccount } from "@/lib/leaderboard/revalidate";
import { activityFrom, emptyActivity, loadActivity, saveActivity, type ActivityStore } from "@/lib/social/activity";
import {
  createRememberedPosts,
  findKnownPost,
  forgetRememberedPost,
  mergeRememberedSnapshot,
  storeRemembered,
} from "@/lib/social/remembered-posts";
import type { LocalDb } from "@/lib/social/local-db";
import { canDeleteReply, stateAfterReplyDelete } from "@/lib/social/reply-delete";
import {
  likesMigratedFlag,
  loadViewerReplyLikes,
  markLikesMigrated,
  migrateStoredLikes,
  optimisticLikeCount,
  replyLikeTap,
  viewerLikes,
  withDeviceLike,
  type ReplyLikeState,
} from "@/lib/social/likes";
import { authSnapshotReload } from "@/lib/social/auth-snapshot";
import { type LoadedPostPage, loadPostById, loadPostEngagement, loadPostPage, loadThread } from "@/lib/social/load-feed-page";
import type { PostGif } from "@/lib/social/gifs";
import type { PostVideo } from "@/lib/social/videos";
import { orderThread, postsAfterThreadDelete } from "@/lib/social/threads";
import { loadRealtimePatch } from "@/lib/social/realtime-slices";
import { newestReplyAt } from "@/lib/social/reply-paging";
import {
  applyRealtimePatch,
  createRealtimeScheduler,
  REALTIME_DEBOUNCE_MS,
  realtimeBindings,
  shouldFetchPublicCatalog,
} from "@/lib/social/realtime-sync";
import { createSnapshotRefresher } from "@/lib/social/snapshot-refresh";
import { postIdFromPath } from "@/lib/social/post-route";
import { collectAttachedCardIds } from "@/lib/social/post-card-value";
import {
  followSuggestionFetchLimit,
  followSuggestions,
} from "@/lib/social/follow-suggestions";
import { loadServerSuggestions } from "@/lib/social/load-suggestions";
import {
  followAllIds,
  mergeRankedSuggestions,
  type ServerSuggestion,
  type SuggestedProfile,
} from "@/lib/social/suggestion-order";
import { unreadGroupCount } from "@/lib/social/group-notifications";
import { followingTimeline, type TimelineItem } from "@/lib/social/timeline";
import { preloadOnHint, sessionHinted } from "@/lib/auth/session-hint";
import { seedsViewer } from "@/lib/auth/route-access";
import { onPollsSettled } from "@/lib/social/poll-meta";
import { loadSupabaseBrowser } from "@/lib/supabase/browser-lazy";
import {
  cursorsAfterRefresh,
  emptyInboxCursors,
  keepLoadedInbox,
  loadMessagePage,
  loadNotificationPage,
  mergeById,
  mergeNewestPage,
  type InboxCursors,
} from "@/lib/social/inbox-pages";
import { INBOX_FIRST_CAP_MS, capped, isInboxFirstPath } from "@/lib/social/inbox-first-path";
import { isScreenFirstPath } from "@/lib/social/screen-first-path";
import { loadHiddenAuthorIds } from "@/lib/safety/filters";
import { droppedProfileKeys, keepLoadedProfiles, profileKeys } from "@/lib/social/profile-cache";
import { engagementKeys, keepLoadedEngagement, mergeEngagement, postIdsFromKeys } from "@/lib/social/engagement";
import {
  cardsForKeys,
  createKeyBatcher,
  createPublicCardBatcher,
  emptyPublicCardCache,
  failPublicCards,
  mergePublicCards,
  publicCardsFailed as cacheFailed,
  publicCardsSettled,
  retryPublicCards,
  type PublicCardCache,
} from "@/lib/social/public-card-cache";
import { getSupabaseConfig } from "@/lib/supabase/client";
import type { CardValueResult } from "@/lib/value/types";
import { useCardValues } from "@/lib/value/use-card-values";
import { afterFirstIdle } from "@/lib/ui/idle";
import { runSignOutHook } from "@/lib/auth/sign-out-hook";
import { emitSocialAction } from "@/lib/social/action-signal";
import type {
  AuthResult,
  CardMessagePreview,
  DirectMessage,
  FollowEdge,
  Notification,
  Post,
  PostComment,
  PostLike,
  PostRepost,
  Profile,
  ProfilePatch,
  SignUpInput,
  SocialSnapshot,
} from "@/lib/social/types";
import { draftPostPhotos, type PostWrite } from "@/lib/social/post-photos";
import { profileReplies, profileWithPin } from "@/lib/social/profile-tabs";
import { createHeartLedger } from "@/lib/social/heart-ledger";
import { isOptimisticReply, optimisticReply, withoutOptimisticReply } from "@/lib/social/reply-images";
import { createStartupWatch } from "@/lib/startup/boot";
import { CONNECT_ERROR, NOT_READY, friendlyError } from "@/lib/errors/friendly";
import { waitForClient } from "@/lib/supabase/wait-for-client";

/** Sending and reading DMs, from its own chunk: fetched at the first idle moment, or on first use. */
const loadDmActions = () => import("@/lib/social/dm-actions");
// The hosted reads and writes come with the Supabase client, off the first load.
const loadRemote = () => import("@/lib/social/remote");
/** Fetched only when Notifications or Messages opens cold, so it stays off every other first load. */
const loadInboxFirstLib = () => import("@/lib/social/inbox-first");
/** Fetched only when a message thread or a profile opens cold. */
const loadScreenFirstLib = () => import("@/lib/social/screen-first");

export type SocialContextValue = {
  ready: boolean;
  /**
   * Notifications or Messages opened cold: true once the viewer and their two
   * lists are in memory, which is before `ready`. Those two screens draw on it.
   */
  inboxReady: boolean;
  /**
   * A message thread or a profile opened cold: true once that screen's own
   * first read (the viewer, the person, the thread's newest messages or the
   * viewer's follow of them) is in memory, which is before `ready`. True for
   * the screen it was read for only.
   */
  screenReady: boolean;
  /** That first read is still on its way: the screen does not ask for the same person itself. */
  screenPending: boolean;
  /** True after the site snapshot is in memory. A cold post page leaves this false. */
  hasFullSnapshot: boolean;
  /** Taps on this screen wait until the provider is ready, then go out (SeededSocial). Left out: they go now. */
  tapsHeld?: boolean;
  /** Set while a post screen is fetching a post that is not in memory yet. */
  loadingPostId: string | null;
  mode: "local" | "supabase";
  user: Profile | null;
  profiles: Profile[];
  posts: Post[];
  /**
   * Public cards read so far (hosted), or every public card on this device
   * (local). Ask for the ones a screen needs with requestPublicCards.
   */
  publicCards: SocialSnapshot["publicCards"];
  /** Reads public cards by key (see publicCardKeys). Same-tick asks share one batch. */
  requestPublicCards: (keys: readonly string[]) => void;
  /** True once every key has been read, found or not. Always true on local accounts. */
  publicCardsReady: (keys: readonly string[]) => boolean;
  /** Any of these keys' last read failed. Asking again (requestPublicCards) retries. */
  publicCardsFailed: (keys: readonly string[]) => boolean;
  /** Forgets every public card read, so screens read them again (a visibility change). */
  resetPublicCards: () => void;
  /** Reads people by key (see profileKeys) into `profiles`. Same-tick asks share one batch. */
  requestProfiles: (keys: readonly string[]) => void;
  /** True once every key has been read, found or not. Always true on local accounts. */
  profilesReady: (keys: readonly string[]) => boolean;
  /** Any of these keys' last read failed. Asking again (requestProfiles) retries. */
  profilesFailed: (keys: readonly string[]) => boolean;
  status: string | null;
  /** Hosted start-up failed or ran past BOOT_TIMEOUT_MS before the app was ready. */
  startupFailed: boolean;
  /** The post whose read failed on this screen, so it shows Try again, never "gone". */
  postLoadFailedId: string | null;
  /** Read that post again. */
  retryPost: (postId: string) => void;
  /** Try start-up again: a fresh load of the page. */
  retryStartup: () => void;
  refresh: () => Promise<Notification[]>;
  signUp: (input: SignUpInput) => Promise<AuthResult>;
  signIn: (email: string, password: string, captchaToken?: string) => Promise<AuthResult>;
  signOut: () => Promise<void>;
  updateProfile: (patch: ProfilePatch) => Promise<AuthResult>;
  toggleFollow: (userId: string) => Promise<AuthResult>;
  isFollowing: (userId: string) => boolean;
  followerCount: (userId: string) => number;
  followingCount: (userId: string) => number;
  followersOf: (userId: string) => Profile[];
  followingOf: (userId: string) => Profile[];
  /** `videoRemoved`: the save failed and its uploaded video was deleted with it. */
  createPost: (input: PostWrite) => Promise<AuthResult & { postId?: string; videoRemoved?: boolean }>;
  /** Two to ten posts, saved together in the order given. `postId` is the first. */
  createThread: (inputs: readonly PostWrite[]) => Promise<AuthResult & { postId?: string }>;
  /** The posts of one thread, first to last. Loads the ones not on this device yet. */
  threadPosts: (threadId: string) => Post[];
  loadThreadPosts: (threadId: string) => Promise<void>;
  updatePost: (
    postId: string,
    input: {
      body: string;
      imageDataUrl: string | null;
      images?: readonly string[] | null;
      gif?: PostGif | null;
      /** The post's video, unchanged by an edit. */
      video?: PostVideo | null;
    },
  ) => Promise<AuthResult>;
  deletePost: (postId: string) => Promise<AuthResult>;
  pinPost: (postId: string) => Promise<AuthResult>;
  unpinPost: () => Promise<AuthResult>;
  deleteComment: (commentId: string) => Promise<AuthResult>;
  toggleLike: (postId: string) => void;
  toggleRepost: (postId: string) => void;
  addComment: (
    postId: string,
    body: string,
    images?: readonly string[],
    gif?: PostGif | null,
    /** One uploaded video. A reply has photos, a GIF or a video, never a mix. */
    video?: PostVideo | null,
  ) => Promise<AuthResult>;
  isLiked: (postId: string) => boolean;
  isReposted: (postId: string) => boolean;
  likeCount: (postId: string) => number;
  repostCount: (postId: string) => number;
  reposts: PostRepost[];
  commentsFor: (postId: string) => PostComment[];
  repliesBy: (userId: string) => ReturnType<typeof profileReplies>;
  notifications: Notification[];
  unreadCount: number;
  markNotificationsRead: (ids?: readonly string[]) => void;
  messages: DirectMessage[];
  unreadMessageCount: number;
  sendMessage: (
    receiverId: string,
    content: string,
    preview?: CardMessagePreview | null,
  ) => Promise<AuthResult>;
  markThreadRead: (partnerId: string) => void;
  /** Whether Load more has older notifications or inbox messages to read. */
  inboxMore: { notifications: boolean; messages: boolean };
  loadOlderNotifications: () => Promise<void>;
  loadOlderMessages: () => Promise<void>;
  /** Reads one thread's newest page (first call) or its next older page (`older`). */
  loadThreadMessages: (partnerId: string, older?: boolean) => Promise<void>;
  /** True when a thread has older messages to load. */
  threadMore: (partnerId: string) => boolean;
  /** Reads one person's newest replies (their profile's Replies tab) into `commentsFor` / `repliesBy`. */
  loadRepliesBy: (userId: string) => Promise<void>;
  /**
   * Opening Notifications or Messages: their newest pages and unread rows only,
   * merged over what is loaded. Returns the notifications. Local accounts: `refresh`.
   */
  refreshInbox: () => Promise<Notification[]>;
  /** Opening a follow list: the viewer's own follow edges. */
  refreshFollows: () => Promise<void>;
  feed: TimelineItem[];
  follows: FollowEdge[];
  /** Merge posts loaded by a paged feed so likes, quotes, and edits can see them. */
  rememberPosts: (posts: Post[], profiles?: Profile[], likes?: PostLike[] | null) => void;
  /** Snapshot posts plus posts remembered past the newest 100. */
  findPost: (postId: string) => Post | undefined;
  /** Posts deleted this session, hidden until the next full reload. */
  removedPostIds: ReadonlySet<string>;
  homePosts: Post[];
  homeReposts: PostRepost[];
  blockedIds: string[];
  mutedIds: string[];
  safetyAccounts: Profile[];
  applySafetyChange: (change: {
    type: "block" | "unblock" | "mute" | "unmute";
    userId: string;
  }) => void;
  suggestions: SuggestedProfile[];
  suggestionsReady: boolean;
  refreshSuggestions: () => void;
  followMany: (userIds: readonly string[]) => Promise<AuthResult>;
  profileByUsername: (username: string) => Profile | undefined;
  /** Trusted card_values for every card attached to a loaded post, one batch. */
  postCardValues: Map<string, CardValueResult>;
  postCardValuesLoading: boolean;
  /** Set when the home feed's price check is rate-limited. */
  postCardValuesMessage: string | null;
  /** Prices on posts read longer ago than `ms`: read them again. They show as loading meanwhile, never as an old number. */
  rereadPostCardValues: (ms: number) => void;
};

export const SocialContext = createContext<SocialContextValue | null>(null);

type LocalAccounts = typeof import("@/lib/social/local-db");
let localAccounts: LocalAccounts | null = null;

/**
 * On-device accounts (no Supabase keys). Loaded only in that mode, before its
 * database exists, so hosted screens never download it.
 */
function loadLocalAccounts(): Promise<LocalAccounts> {
  return import("@/lib/social/local-db").then((lib) => (localAccounts = lib));
}

/**
 * Hosted mode also keeps a few on-device records (reply hearts, the activity
 * fallback) with the same helpers. Runs at once when the code is in (it is
 * fetched at the first idle moment), else right after it loads.
 */
function withLocalAccounts(run: (lib: LocalAccounts) => void) {
  if (localAccounts) run(localAccounts);
  else void loadLocalAccounts().then(run);
}

/** The on-device accounts code. Only called once local mode has loaded it. */
function localLib(): LocalAccounts {
  if (!localAccounts) throw new Error("Local accounts are not loaded.");
  return localAccounts;
}

// A session cookie says someone is signed in: start fetching the client now,
// while the page hydrates, so the snapshot read starts as early as before.
// A screen the server drew for this viewer fetches it after hydration instead.
if (preloadOnHint()) void loadSupabaseBrowser();
if (preloadOnHint()) void loadRemote();

/** Signed in on a screen the server drew: the snapshot read can wait for idle. */
function deferUntilIdle(): boolean {
  return sessionHinted() && seedsViewer(window.location.pathname);
}

/** Share one in-flight read across a strict-mode remount of the same route. */
function loadOnce<T>(
  inflight: Map<string, Promise<unknown>>,
  key: string,
  load: () => Promise<T>,
): Promise<T> {
  const existing = inflight.get(key);
  if (existing) return existing as Promise<T>;
  const task = load();
  inflight.set(key, task);
  void task.finally(() => {
    if (inflight.get(key) === task) inflight.delete(key);
  });
  return task;
}

function notificationsFor(user: { id: string } | null, notes: Notification[]): Notification[] {
  if (!user) return [];
  return notes
    .filter((note) => note.recipientId === user.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

function patchRememberedLike(post: Post, incoming: Post | undefined, pending: boolean): Post {
  if (pending || !incoming) return post;
  return {
    ...post,
    ...(typeof incoming.likeCount === "number" ? { likeCount: incoming.likeCount } : {}),
    ...(typeof incoming.viewerLiked === "boolean" ? { viewerLiked: incoming.viewerLiked } : {}),
  };
}

/** Replace this viewer's likes for the posts that were just loaded. */
function viewerLikeSlice(
  existing: SocialSnapshot,
  likes: PostLike[] | null,
  posts: readonly Post[],
): Pick<SocialSnapshot, "likes" | "likesReady"> {
  if (likes === null) return { likes: existing.likes, likesReady: existing.likesReady };
  const userId = existing.user?.id;
  if (!userId) return { likes: existing.likes, likesReady: true };
  const ids = new Set(posts.map((post) => post.id));
  return {
    likes: [
      ...existing.likes.filter((like) => like.userId !== userId || !ids.has(like.postId)),
      ...likes.filter((like) => like.userId === userId && ids.has(like.postId)),
    ],
    likesReady: true,
  };
}

const emptySnapshot: SocialSnapshot = {
  user: null,
  profiles: [],
  posts: [],
  follows: [],
  likes: [],
  reposts: [],
  comments: [],
  notifications: [],
  messages: [],
  publicCards: [],
};

/** The same set without `keys`, or the same object when none were in it. */
function withoutKeys(set: ReadonlySet<string>, keys: readonly string[]): ReadonlySet<string> {
  if (!keys.some((key) => set.has(key))) return set;
  const next = new Set(set);
  for (const key of keys) next.delete(key);
  return next;
}

/** An action's result with its `error` in plain English: the raw reason never reaches the screen. */
function plainResult<R extends { error?: string }>(result: R): R {
  return result?.error ? { ...result, error: friendlyError(result.error) } : result;
}

/** How long a sign-in tap waits for the data client on a slow start. */
const AUTH_CLIENT_WAIT_MS = 10_000;

export function SocialProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || "/";
  const [ready, setReady] = useState(false);
  const [inboxReady, setInboxReady] = useState(false);
  /** The screen whose own first read settled, and whether it brought anything to draw. */
  const [screenFirstRead, setScreenFirstRead] = useState<{ path: string; ok: boolean } | null>(null);
  const [loadingPostId, setLoadingPostId] = useState<string | null>(null);
  const [resolvedPostId, setResolvedPostId] = useState<string | null>(null);
  /** The post screen whose read failed (not a post that is gone). Try again clears it. */
  const [failedPostId, setFailedPostId] = useState<string | null>(null);
  const [postRetryKey, setPostRetryKey] = useState(0);
  const [hasFullSnapshot, setHasFullSnapshot] = useState(false);
  const [snapshotError, setSnapshotError] = useState(false);
  const [mode, setMode] = useState<"local" | "supabase">("local");
  const [local, setLocal] = useState<LocalDb | null>(null);
  const [remote, setRemote] = useState<SocialSnapshot>(emptySnapshot);
  const [status, setStatus] = useState<string | null>(null);
  const [startupFailed, setStartupFailed] = useState(false);
  const startupWatchRef = useRef<ReturnType<typeof createStartupWatch> | null>(null);
  const [suggestionResult, setSuggestionResult] = useState<{
    key: string;
    rows: ServerSuggestion[] | null;
  } | null>(null);
  const [suggestionEpoch, setSuggestionEpoch] = useState(0);
  const [activity, setActivity] = useState<ActivityStore>(emptyActivity);
  const [likesMigrated, setLikesMigrated] = useState(false);
  /** Reply hearts the comment_likes read answered for. See viewerLikes. */
  const [replyLikes, setReplyLikes] = useState<ReplyLikeState | null>(null);
  /** Replies with a heart tap still on the way, so a late read can't undo it. */
  const pendingReplyLikes = useRef(new Set<string>());
  const [removedPostIds, setRemovedPostIds] = useState<ReadonlySet<string>>(() => new Set());
  const supabaseRef = useRef<SupabaseClient | null>(null);
  const localRef = useRef<LocalDb | null>(null);
  const likeQueue = useRef(Promise.resolve());
  const likeGeneration = useRef(new Map<string, number>());
  const pendingLikes = useRef(new Map<string, number>());
  /** What is really saved for each heart with taps on the way: where a failed save goes back to. */
  const [savedHearts] = useState(() => createHeartLedger<{ liked: boolean; count: number }>());
  const snapshotRef = useRef(emptySnapshot);
  const repostQueue = useRef(Promise.resolve());
  const rememberedRef = useRef(createRememberedPosts());
  const removedRef = useRef<ReadonlySet<string>>(new Set());
  const fullSnapshotRef = useRef(false);
  const snapshotErrorRef = useRef(false);
  const requestRef = useRef(0);
  const snapshotRefreshRef = useRef(createSnapshotRefresher<SocialSnapshot>());
  const appliedRemoteRef = useRef<SocialSnapshot | null>(null);
  const inflightRef = useRef(new Map<string, Promise<unknown>>());
  const reloadRef = useRef<(client: SupabaseClient) => Promise<void>>(async () => {});
  const lastUserIdRef = useRef<string | null>(null);
  // Set below, once the people batcher exists (see forgetPeople).
  const forgetPeopleRef = useRef<(keys: readonly string[]) => void>(() => {});
  // Set below, once requestProfiles exists: live replies read their authors through it.
  const requestProfilesRef = useRef<(keys: readonly string[]) => void>(() => {});
  // Signed-out visitors don't need realtime or card prices for the first
  // paint. That work waits for the first idle moment after load.
  const [firstIdle, setFirstIdle] = useState(false);
  /** Where each notifications / messages Load more continues from. */
  const [inboxCursors, setInboxCursors] = useState<InboxCursors>(emptyInboxCursors);
  localRef.current = local;

  if (ready && startupFailed) setStartupFailed(false);
  // A fresh document load: a failed chunk or client import isn't retried in place by the browser.
  const retryStartup = useCallback(() => window.location.reload(), []);
  const retryPost = useCallback((postId: string) => {
    setFailedPostId((current) => (current === postId ? null : current));
    setResolvedPostId((current) => (current === postId ? null : current));
    setPostRetryKey((key) => key + 1);
  }, []);
  useEffect(() => {
    if (ready) startupWatchRef.current?.ready();
  }, [ready]);

  const screenReady = screenFirstRead?.path === pathname && screenFirstRead.ok;
  const screenPending =
    getSupabaseConfig().configured &&
    !hasFullSnapshot &&
    !snapshotError &&
    screenFirstRead?.path !== pathname &&
    isScreenFirstPath(pathname);

  const routePostId = postIdFromPath(pathname);
  const routePostKnown =
    routePostId !== null && remote.posts.some((post) => post.id === routePostId);
  if (mode === "supabase" && !routePostId && !hasFullSnapshot && !snapshotError && ready) {
    setReady(false);
  }
  if (resolvedPostId && resolvedPostId !== routePostId) {
    setResolvedPostId(null);
  }
  if (
    mode === "supabase" &&
    routePostId &&
    !routePostKnown &&
    loadingPostId !== routePostId &&
    resolvedPostId !== routePostId
  ) {
    setLoadingPostId(routePostId);
  }

  useEffect(() => {
    removedRef.current = removedPostIds;
  }, [removedPostIds]);

  useEffect(() => afterFirstIdle(() => setFirstIdle(true)), []);
  // Hosted mode keeps reply hearts on this device with the local helpers:
  // have them in hand before the first tap, off the first load.
  useEffect(() => {
    if (firstIdle) void loadLocalAccounts().catch(() => {});
  }, [firstIdle]);

  const refreshRemote = useCallback(async (client: SupabaseClient) => {
    await snapshotRefreshRef.current(
      () => loadRemote().then((remote) => remote.loadSocialSnapshot(client)),
      (snapshot) => {
        const hadError = snapshotErrorRef.current;
        snapshotErrorRef.current = false;
        fullSnapshotRef.current = true;
        const merged = mergeRememberedSnapshot(snapshot, rememberedRef.current, removedRef.current);
        appliedRemoteRef.current = merged;
        const shown = snapshotRef.current;
        const dropped = droppedProfileKeys(shown.profiles, keepLoadedProfiles(shown, merged).profiles);
        // The whole app redraws on a new snapshot. As a transition React
        // yields between rows, so it never blocks a tap or a frame.
        startTransition(() => {
          if (hadError) setStatus(null);
          setSnapshotError(false);
          setHasFullSnapshot(true);
          // Older notification and message pages the viewer loaded stay.
          // People a screen already read stay too, for the same viewer, and so do
          // replies and reposts read for posts this reload did not bring.
          setRemote((existing) => keepLoadedEngagement(existing, keepLoadedProfiles(existing, keepLoadedInbox(existing, merged))));
          // Anyone the reload dropped is read again, never "ready" with nobody.
          forgetPeopleRef.current(dropped);
          setInboxCursors((current) => cursorsAfterRefresh(current, snapshot.inbox, snapshot.user?.id ?? null));
          if (!postIdFromPath(window.location.pathname)) setReady(true);
        });
      },
    );
  }, []);

  const applyPostPage = useCallback((page: LoadedPostPage) => {
    const posts: Post[] = [];
    const seen = new Set<string>();
    for (const post of [page.post, ...page.relatedPosts, ...page.quotingPosts]) {
      if (!post || seen.has(post.id)) continue;
      seen.add(post.id);
      posts.push(post);
    }
    const blocked = new Set(page.blockedIds);
    const pending = pendingLikes.current;
    const kept = posts.map((post) => {
      if (!pending.has(post.id)) return post;
      const held =
        rememberedRef.current.posts.get(post.id) ??
        snapshotRef.current.posts.find((item) => item.id === post.id);
      return held ? { ...post, likeCount: held.likeCount, viewerLiked: held.viewerLiked } : post;
    });
    storeRemembered(rememberedRef.current, kept, page.profiles, blocked);
    for (const removedId of removedRef.current) forgetRememberedPost(rememberedRef.current, removedId);
    setRemote((existing) => {
      if (fullSnapshotRef.current) {
        const incoming = new Map(kept.map((post) => [post.id, post]));
        const patch = (post: Post) =>
          patchRememberedLike(post, incoming.get(post.id), pending.has(post.id));
        return mergeRememberedSnapshot(
          {
            ...existing,
            posts: existing.posts.map(patch),
            homePosts: existing.homePosts?.map(patch),
            ...viewerLikeSlice(existing, page.likes, kept),
          },
          rememberedRef.current,
          removedRef.current,
        );
      }
      return {
        user: page.user,
        profiles: page.profiles,
        posts: kept,
        follows: [],
        likes: page.likes ?? [],
        likesReady: page.likes !== null,
        reposts: page.reposts,
        comments: page.comments,
        notifications: page.notifications,
        messages: page.messages,
        publicCards: [],
        homePosts: [],
        homeReposts: [],
        blockedIds: page.blockedIds,
        mutedIds: page.mutedIds,
        safetyAccounts: [],
      };
    });
  }, []);

  useEffect(() => {
    reloadRef.current = async (client) => {
      const id = postIdFromPath(window.location.pathname);
      if (id && !fullSnapshotRef.current) {
        const page = await loadPostPage(client, id);
        applyPostPage(page);
        return;
      }
      await refreshRemote(client);
    };
  }, [applyPostPage, refreshRemote]);

  useEffect(() => {
    let cancelled = false;
    let unsubscribe = () => {};
    setActivity(loadActivity());
    if (!getSupabaseConfig().configured) {
      const { issue } = getSupabaseConfig();
      if (issue) setStatus(issue);
      loadLocalAccounts()
        .then((lib) => lib.loadOrCreateLocalDb())
        .then((db) => {
        if (cancelled) return;
        setMode("local");
        setLocal(db);
        setReady(true);
      });
      return () => {
        cancelled = true;
      };
    }

    // supabase-js loads in its own chunk, after hydration. The mode flips once
    // the client is in hand, so every effect keyed on it finds supabaseRef set.
    // A screen the server drew for this viewer already shows its data, so
    // there the client and the snapshot read wait for the first idle moment
    // and stay off the main thread while the page hydrates and paints.
    // A load that fails, or never lands, shows Try again instead of a blank screen.
    const watch = createStartupWatch({
      onFail: () => {
        if (!cancelled) setStartupFailed(true);
      },
      schedule: (fn, ms) => window.setTimeout(fn, ms),
      cancel: (id) => window.clearTimeout(id),
    });
    startupWatchRef.current = watch;
    watch.start();
    const startClient = (run: () => void) => (deferUntilIdle() ? afterFirstIdle(run) : (run(), () => {}));
    // The hosted reads and writes load alongside the client, so the first read doesn't wait on them.
    const startHosted = () => {
      void loadRemote().catch(() => {});
      return loadSupabaseBrowser();
    };
    const stopStart = startClient(() => void startHosted().then((client) => {
      if (cancelled) return;
      if (!client) {
        watch.fail();
        return;
      }
      supabaseRef.current = client;
      setMode("supabase");
      // INITIAL_SESSION would repeat the first load. Sign-in and sign-out still refresh.
      // SIGNED_IN also fires on load and whenever a tab becomes visible. Remember the
      // session user first so those repeats do not reload public_cards.
      void client.auth
        .getSession()
        .then(({ data: sessionData }) => {
          if (!cancelled) lastUserIdRef.current = sessionData.session?.user?.id ?? null;
        })
        .finally(() => {
          if (cancelled) return;
          const { data } = client.auth.onAuthStateChange((event, session) => {
            if (event !== "SIGNED_IN" && event !== "SIGNED_OUT") return;
            // Also an expired session: nothing of this person stays for the next one.
            if (event === "SIGNED_OUT") {
              clearSignedOutDevice();
              setActivity(loadActivity());
            }
            const decision = authSnapshotReload({
              event,
              nextUserId: session?.user?.id ?? null,
              lastUserId: lastUserIdRef.current,
            });
            lastUserIdRef.current = decision.lastUserId;
            if (!decision.reload) return;
            setTimeout(() => {
              void reloadRef
                .current(client)
                .then(() => setStatus(null))
                .catch((error: unknown) => {
                  setStatus(friendlyError(error, CONNECT_ERROR));
                });
            }, 0);
          });
          unsubscribe = () => data.subscription.unsubscribe();
        });
    }).catch(() => {
      // The data client would not load: the start-up error says so, with Try again.
      if (!cancelled) watch.fail();
    }));

    return () => {
      cancelled = true;
      watch.stop();
      startupWatchRef.current = null;
      stopStart();
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (mode !== "supabase" || !ready) return;
    const client = supabaseRef.current;
    if (!client) return;
    const postId = postIdFromPath(pathname);
    const viewerId = remote.user?.id ?? null;
    // Realtime waits for the first idle moment, for visitors and readers alike.
    if (!firstIdle) return;
    const bindings = realtimeBindings({
      viewerId,
      postId,
      fullSnapshot: fullSnapshotRef.current,
    });
    if (bindings.length === 0) return;

    let cancelled = false;
    /** Replies an edit or delete event named since the last read. */
    const touchedReplies = new Set<string>();
    const fail = (error: unknown) => {
      if (cancelled) return;
      setStatus(friendlyError(error, CONNECT_ERROR));
    };
    const scheduler = createRealtimeScheduler({
      debounceMs: REALTIME_DEBOUNCE_MS,
      hidden: () => document.hidden,
      reload: (slices) => {
        const currentPost = postIdFromPath(window.location.pathname);
        // Every slice patches in place, a cold post screen included: a new
        // reply reads that reply, never the whole post page again.
        const touchedIds = [...touchedReplies];
        touchedReplies.clear();
        const replies = currentPost
          ? { newestAt: newestReplyAt(snapshotRef.current.comments, currentPost, (comment) => isOptimisticReply(comment.id)), touchedIds }
          : undefined;
        void loadRealtimePatch(client, slices, { viewerId, postId: currentPost, replies })
          .then((patch) => {
            if (cancelled) return;
            startTransition(() => setRemote((existing) => applyRealtimePatch(existing, patch)));
            // Someone new replied: read their profile, so the reply never shows a blank author.
            const authors = (patch.replyChanges?.upsert ?? patch.comments ?? []).map((comment) => comment.authorId);
            if (authors.length) requestProfilesRef.current(profileKeys({ ids: authors }));
          })
          .catch(fail);
      },
      schedule: (fn, ms) => window.setTimeout(fn, ms),
      cancel: (id) => window.clearTimeout(id),
    });

    const channel = client.channel(postId ? `post-${postId}` : "social-inbox");
    for (const binding of bindings) {
      channel.on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: binding.table,
          filter: binding.filter,
        },
        (payload: { eventType?: string; old?: { id?: unknown }; new?: { id?: unknown } }) => {
          // An edit or delete names its reply: the next read re-reads just that one.
          if (binding.slice === "comments" && payload?.eventType && payload.eventType !== "INSERT") {
            const id = payload.old?.id ?? payload.new?.id;
            if (typeof id === "string") touchedReplies.add(id);
          }
          scheduler.onEvent(binding.slice);
        },
      );
    }
    channel.subscribe();

    const onVisibility = () => {
      if (!document.hidden) scheduler.onVisible();
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      cancelled = true;
      scheduler.dispose();
      document.removeEventListener("visibilitychange", onVisibility);
      void client.removeChannel(channel);
    };
  }, [applyPostPage, firstIdle, hasFullSnapshot, mode, pathname, ready, remote.user?.id]);

  const baseSnapshot = mode === "local" && local ? localLib().snapshotFromLocal(local) : remote;
  const postIds = new Set(baseSnapshot.posts.map((post) => post.id));
  const viewerId = baseSnapshot.user?.id ?? null;
  // TODO: remove the localStorage likes fallback in 2 weeks (after 2026-11-06).
  // Reply hearts still need it after post likes migrate: see viewerLikes.
  const serverLikesReady = mode === "supabase" && likesMigrated && baseSnapshot.likesReady === true;
  const snapshot =
    mode === "supabase"
      ? {
          ...baseSnapshot,
          likes: viewerLikes({
            server: baseSnapshot.likes,
            device: activity.likes,
            userId: viewerId,
            serverReady: serverLikesReady,
            postIds,
            replies: replyLikes,
          }),
          reposts: [
            ...baseSnapshot.reposts,
            ...activity.reposts.filter((repost) => !postIds.has(repost.postId)),
          ],
        }
      : baseSnapshot;
  snapshotRef.current = snapshot;

  const [cardCache, setCardCache] = useState<PublicCardCache>(emptyPublicCardCache);
  // Every screen part that asks in one tick shares one read (see createPublicCardBatcher).
  const [cardBatcher] = useState(() =>
    createPublicCardBatcher(
      async (keys) => {
        // The reads load on first use, off every screen's first-load JS.
        const [client, { loadPublicCardsForKeys }] = await Promise.all([
          loadSupabaseBrowser(),
          import("@/lib/social/load-public-cards"),
        ]);
        return client ? loadPublicCardsForKeys(client, keys) : [];
      },
      (cards, keys) => startTransition(() => setCardCache((current) => mergePublicCards(current, cards, keys))),
      (keys) => startTransition(() => setCardCache((current) => failPublicCards(current, keys))),
    ),
  );
  // Bumped on reset, so every screen part asks for its cards again.
  const [cardGeneration, setCardGeneration] = useState(0);
  // Hosted vs local accounts is known from the start, unlike `mode`, which
  // reads "local" until the first effect, so nothing counts as read early.
  const hosted = getSupabaseConfig().configured;
  const requestPublicCards = useCallback(
    (keys: readonly string[]) => {
      if (!hosted) return;
      // A failed key asked again is on the way, not failed.
      setCardCache((current) => retryPublicCards(current, keys));
      cardBatcher.request(keys);
    },
    // cardGeneration: a new function after a reset, so screens ask again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cardBatcher, hosted, cardGeneration],
  );
  const publicCardsReady = useCallback(
    (keys: readonly string[]) => !hosted || publicCardsSettled(cardCache, keys),
    [cardCache, hosted],
  );
  const publicCardsFailed = useCallback(
    (keys: readonly string[]) => hosted && cacheFailed(cardCache, keys),
    [cardCache, hosted],
  );
  // Who can see which card changed (a new viewer, a refresh, the viewer's own
  // visibility change): forget every read and drop reads on the way.
  const resetPublicCards = useCallback(() => {
    cardBatcher.reset();
    setCardCache(emptyPublicCardCache());
    setCardGeneration((value) => value + 1);
  }, [cardBatcher]);
  const loadedPublicCards = useMemo(() => cardsForKeys(cardCache), [cardCache]);

  // People by id or handle, for screens that name someone the snapshot didn't bring.
  const [profileSettled, setProfileSettled] = useState<ReadonlySet<string>>(() => new Set());
  // Keys whose last read failed: not settled, so no screen calls the person missing.
  const [profileFailed, setProfileFailed] = useState<ReadonlySet<string>>(() => new Set());
  const [profileBatcher] = useState(() =>
    createKeyBatcher<Profile>(
      async (keys) => {
        const [client, { loadProfilesForKeys }] = await Promise.all([
          loadSupabaseBrowser(),
          import("@/lib/social/profile-cache"),
        ]);
        if (!client) return [];
        const { data } = await client.auth.getSession();
        const user = data.session?.user;
        return loadProfilesForKeys(client, keys, user ? { id: user.id, email: user.email ?? "" } : null);
      },
      (people, keys) =>
        startTransition(() => {
          if (people.length > 0) {
            setRemote((existing) => {
              const byId = new Map(existing.profiles.map((profile) => [profile.id, profile]));
              for (const profile of people) byId.set(profile.id, profile);
              return { ...existing, profiles: [...byId.values()] };
            });
          }
          setProfileSettled((current) => new Set([...current, ...keys]));
          setProfileFailed((current) => withoutKeys(current, keys));
        }),
      (keys) => startTransition(() => setProfileFailed((current) => new Set([...current, ...keys]))),
      // A failed key asked again is on the way, not failed.
      (keys) => setProfileFailed((current) => withoutKeys(current, keys)),
    ),
  );
  // Bumped on reset, so every screen part asks for its people again.
  const [peopleGeneration, setPeopleGeneration] = useState(0);
  const requestProfiles = useCallback(
    (keys: readonly string[]) => {
      if (hosted) profileBatcher.request(keys);
    },
    // peopleGeneration: a new function after a reset, so screens ask again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [hosted, profileBatcher, peopleGeneration],
  );
  // A new viewer sees different people (blocks go both ways): forget every
  // read, failed or not, and drop reads on the way.
  const resetPeople = useCallback(() => {
    profileBatcher.reset();
    setProfileSettled(new Set());
    setProfileFailed(new Set());
    setPeopleGeneration((value) => value + 1);
  }, [profileBatcher]);
  // People a reload dropped: no longer read, so screens that name them ask again.
  const forgetPeople = useCallback(
    (keys: readonly string[]) => {
      if (keys.length === 0) return;
      // None of them read (a sign-out's reset already cleared them): no new generation.
      if (!profileBatcher.forget(keys)) return;
      setProfileSettled((current) => withoutKeys(current, keys));
      setPeopleGeneration((value) => value + 1);
    },
    [profileBatcher],
  );
  useEffect(() => {
    forgetPeopleRef.current = forgetPeople;
  }, [forgetPeople]);
  useEffect(() => {
    requestProfilesRef.current = requestProfiles;
  }, [requestProfiles]);
  // Replies and reposts for posts loaded after the snapshot (another feed page,
  // a card's posts, a profile), read in one batch per tick.
  const [engagementBatcher] = useState(() =>
    createKeyBatcher<{ postIds: string[]; comments: PostComment[]; reposts: PostRepost[] }>(
      async (keys) => {
        const postIds = postIdsFromKeys(keys);
        const client = await loadSupabaseBrowser();
        if (!client || postIds.length === 0) return [];
        const { data } = await client.auth.getSession();
        const viewerId = data.session?.user.id ?? "";
        const [muted, blocked] = viewerId
          ? await Promise.all([loadHiddenAuthorIds(client, true), loadHiddenAuthorIds(client, false)])
          : [[], []];
        const parts = await Promise.all(
          Array.from({ length: Math.ceil(postIds.length / 100) }, (_, index) =>
            loadPostEngagement(client, postIds.slice(index * 100, (index + 1) * 100), viewerId, { muted, blocked }),
          ),
        );
        return [
          {
            postIds,
            comments: parts.flatMap((part) => part.comments),
            reposts: parts.flatMap((part) => part.reposts),
          },
        ];
      },
      (reads) =>
        startTransition(() =>
          setRemote((existing) =>
            reads.reduce(
              (current, read) => mergeEngagement(current, read.postIds, read, isOptimisticReply),
              existing,
            ),
          ),
        ),
      // A failed read keeps what is shown; those posts are read again when asked again.
      () => {},
    ),
  );

  // Everything read for one viewer (public cards, people, which posts'
  // replies and reposts were read): on a refresh, sign-in, sign-up, sign-out,
  // or a new viewer id, it all starts over.
  const resetViewerReads = useCallback(() => {
    resetPublicCards();
    resetPeople();
    engagementBatcher.reset();
  }, [engagementBatcher, resetPeople, resetPublicCards]);
  const viewerReadsId = snapshot.user?.id ?? null;
  const viewerReadsRef = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (viewerReadsRef.current === viewerReadsId) return;
    if (!ready) return;
    const before = viewerReadsRef.current;
    viewerReadsRef.current = viewerReadsId;
    if (before !== undefined) resetViewerReads();
  }, [ready, resetViewerReads, viewerReadsId]);
  const profilesReady = useCallback(
    (keys: readonly string[]) => !hosted || keys.every((key) => profileSettled.has(key)),
    [hosted, profileSettled],
  );
  const profilesFailed = useCallback(
    (keys: readonly string[]) => hosted && keys.some((key) => profileFailed.has(key) && !profileSettled.has(key)),
    [hosted, profileFailed, profileSettled],
  );

  const loadOlderNotifications = useCallback(async () => {
    const client = supabaseRef.current;
    const viewerId = snapshotRef.current.user?.id;
    const cursor = inboxCursors.notifications;
    if (mode !== "supabase" || !client || !viewerId || !cursor) return;
    await loadOnce(inflightRef.current, "older:notifications", async () => {
      const mutedHidden = await loadHiddenAuthorIds(client, true);
      const page = await loadNotificationPage(client, viewerId, { cursor, mutedHidden });
      setRemote((existing) =>
        existing.user?.id === viewerId
          ? { ...existing, notifications: mergeById(existing.notifications, page.rows, "newest") }
          : existing,
      );
      setInboxCursors((current) =>
        current.viewerId === viewerId
          ? { ...current, notifications: page.next, advanced: { ...current.advanced, notifications: true } }
          : current,
      );
    });
  }, [inboxCursors.notifications, mode]);

  const loadOlderMessages = useCallback(async () => {
    const client = supabaseRef.current;
    const viewerId = snapshotRef.current.user?.id;
    const cursor = inboxCursors.messages;
    if (mode !== "supabase" || !client || !viewerId || !cursor) return;
    await loadOnce(inflightRef.current, "older:messages", async () => {
      const blockedHidden = await loadHiddenAuthorIds(client, false);
      const page = await loadMessagePage(client, viewerId, { cursor, blockedHidden });
      setRemote((existing) =>
        existing.user?.id === viewerId
          ? { ...existing, messages: mergeById(existing.messages, page.rows, "oldest") }
          : existing,
      );
      setInboxCursors((current) =>
        current.viewerId === viewerId
          ? { ...current, messages: page.next, advanced: { ...current.advanced, messages: true } }
          : current,
      );
    });
  }, [inboxCursors.messages, mode]);

  const loadThreadMessages = useCallback(
    async (partnerId: string, older = false) => {
      const client = supabaseRef.current;
      const viewerId = snapshotRef.current.user?.id;
      if (mode !== "supabase" || !client || !viewerId || !partnerId) return;
      const cursor = inboxCursors.threads[partnerId];
      // First open reads the newest page once; Load older needs somewhere to continue from.
      if (older ? !cursor : cursor !== undefined) return;
      await loadOnce(inflightRef.current, `thread:${partnerId}:${older ? cursor?.id : "newest"}`, async () => {
        const blockedHidden = await loadHiddenAuthorIds(client, false);
        const page = await loadMessagePage(client, viewerId, {
          cursor: older ? (cursor ?? null) : null,
          blockedHidden,
          partnerId,
        });
        const pair = (message: { senderId: string; receiverId: string }) =>
          (message.senderId === viewerId && message.receiverId === partnerId) ||
          (message.senderId === partnerId && message.receiverId === viewerId);
        setRemote((existing) => {
          if (existing.user?.id !== viewerId) return existing;
          const messages = older
            ? mergeById(existing.messages, page.rows, "oldest")
            : mergeNewestPage(existing.messages, page.rows, { complete: !page.next, order: "oldest", within: pair });
          return { ...existing, messages };
        });
        setInboxCursors((current) =>
          current.viewerId === viewerId
            ? { ...current, threads: { ...current.threads, [partnerId]: page.next } }
            : current,
        );
      });
    },
    [inboxCursors.threads, mode],
  );

  /** After a send: that thread's newest page, merged over what is loaded. */
  const refreshThread = useCallback(async (client: SupabaseClient, viewerId: string, partnerId: string) => {
    const blockedHidden = await loadHiddenAuthorIds(client, false);
    const page = await loadMessagePage(client, viewerId, { cursor: null, blockedHidden, partnerId });
    const pair = (message: { senderId: string; receiverId: string }) =>
      (message.senderId === viewerId && message.receiverId === partnerId) ||
      (message.senderId === partnerId && message.receiverId === viewerId);
    setRemote((existing) =>
      existing.user?.id === viewerId
        ? {
            ...existing,
            messages: mergeNewestPage(existing.messages, page.rows, { complete: !page.next, order: "oldest", within: pair }),
          }
        : existing,
    );
  }, []);

  const threadMore = useCallback(
    (partnerId: string) => Boolean(inboxCursors.threads[partnerId]),
    [inboxCursors.threads],
  );
  const inboxMore = useMemo(
    () => ({
      notifications: mode === "supabase" && Boolean(inboxCursors.notifications),
      messages: mode === "supabase" && Boolean(inboxCursors.messages),
    }),
    [inboxCursors.messages, inboxCursors.notifications, mode],
  );
  const publicCards = hosted ? loadedPublicCards : snapshot.publicCards;

  useEffect(() => {
    if (mode !== "supabase") return;
    const userId = remote.user?.id;
    if (!userId) return;
    const client = supabaseRef.current;
    let cancelled = false;
    if (likesMigratedFlag(userId)) {
      void Promise.resolve().then(() => {
        if (!cancelled) setLikesMigrated(true);
      });
      return () => {
        cancelled = true;
      };
    }
    if (!client) return;
    void migrateStoredLikes(client, userId, loadActivity().likes).then((result) => {
      if (cancelled || !result.ok) return;
      try {
        markLikesMigrated(userId);
      } catch {
        // Quota or disabled storage. The rows are already copied, so don't retry every load.
      }
      setLikesMigrated(true);
      if (result.inserted.length === 0) return;
      const inserted = new Set(result.inserted);
      const bump = (post: Post): Post => {
        if (!inserted.has(post.id) || pendingLikes.current.has(post.id)) return post;
        if (post.viewerLiked === true) return post;
        const likeCount = typeof post.likeCount === "number" ? post.likeCount + 1 : post.likeCount;
        return { ...post, viewerLiked: true, likeCount };
      };
      for (const id of inserted) {
        const held = rememberedRef.current.posts.get(id);
        if (held) rememberedRef.current.posts.set(id, bump(held));
      }
      setRemote((existing) => ({
        ...existing,
        posts: existing.posts.map(bump),
        homePosts: existing.homePosts?.map(bump),
        likes: [
          ...existing.likes,
          ...[...inserted]
            .filter((id) => !existing.likes.some((like) => like.postId === id && like.userId === userId))
            .map((id) => ({ postId: id, userId, createdAt: new Date().toISOString() })),
        ],
      }));
    });
    return () => {
      cancelled = true;
    };
  }, [mode, remote.user?.id]);
  // Reply hearts from comment_likes, for replies on screen that were not asked
  // about yet. A missing table leaves every reply heart to the device copy.
  const replyLikeUserId = mode === "supabase" ? remote.user?.id ?? null : null;
  const replyIdKey = remote.comments.map((comment) => comment.id).join(",");
  useEffect(() => {
    const userId = replyLikeUserId;
    const client = supabaseRef.current;
    if (!userId || !client || !replyIdKey) return;
    if (replyLikes?.userId === userId && replyLikes.missing) return;
    const asked = replyLikes?.userId === userId ? replyLikes.known : null;
    const ids = replyIdKey.split(",").filter((id) => !asked?.has(id));
    if (ids.length === 0) return;
    let cancelled = false;
    void loadViewerReplyLikes(client, userId, ids)
      .then((liked) => {
        if (cancelled) return;
        setReplyLikes((state) => {
          const base: ReplyLikeState =
            state && state.userId === userId ? state : { userId, known: new Map(), missing: false };
          if (liked === null) return { ...base, missing: true };
          const known = new Map(base.known);
          for (const id of ids) {
            // A tap still on the way wins over this read.
            if (pendingReplyLikes.current.has(id)) continue;
            known.set(id, liked.has(id));
          }
          // Nothing new (every id had a tap on the way): keep the same state, so this doesn't read again.
          if (state === base && known.size === base.known.size) return state;
          return { ...base, known };
        });
      })
      .catch(() => {
        // A failed read leaves those hearts to the device copy.
      });
    return () => {
      cancelled = true;
    };
  }, [replyIdKey, replyLikeUserId, replyLikes]);

  const suggestionUserId = snapshot.user?.id ?? null;
  const seenDraftUserId = useRef(suggestionUserId);
  useEffect(() => {
    if (seenDraftUserId.current === suggestionUserId) return;
    seenDraftUserId.current = suggestionUserId;
    clearNewCardDraft();
    clearComposeDraft();
  }, [suggestionUserId]);
  // Once per signed-in session, plus an explicit refresh after picks change.
  // Toggling provider readiness must not call the RPC again.
  const suggestionKey = `${mode}:${suggestionUserId ?? ""}:${suggestionEpoch}`;

  useEffect(() => {
    if (mode !== "supabase" || !suggestionUserId) return;
    const client = supabaseRef.current;
    if (!client) return;
    let cancelled = false;
    const key = suggestionKey;
    void loadServerSuggestions(client).then((rows) => {
      if (!cancelled) startTransition(() => setSuggestionResult({ key, rows }));
    });
    return () => {
      cancelled = true;
    };
  }, [mode, suggestionEpoch, suggestionKey, suggestionUserId]);

  const suggestionsReady =
    mode !== "supabase" || !suggestionUserId || suggestionResult?.key === suggestionKey;
  const rankedRows =
    mode === "supabase" && suggestionUserId && suggestionResult?.key === suggestionKey
      ? suggestionResult.rows
      : null;

  const postCardIdKey = useMemo(() => {
    const ids = collectAttachedCardIds(snapshot.posts);
    if (ids.length === 0) return "";
    return [...ids].sort().join(",");
  }, [snapshot.posts]);
  const holdCardValues = !snapshot.user && !firstIdle;
  const postCardIds = useMemo(
    () => (postCardIdKey && !holdCardValues ? postCardIdKey.split(",") : []),
    [holdCardValues, postCardIdKey],
  );
  const {
    values: postCardValues,
    loading: postCardValuesLoading,
    errorMessage: postCardValuesMessage,
    rereadOlderThan: rereadPostCardValues,
  } = useCardValues(postCardIds);

  const rememberActivity = useCallback((db: LocalDb) => {
    const next = activityFrom(db);
    saveActivity(next);
    setActivity(next);
  }, []);

  const activityShell = useCallback((): LocalDb => {
    const current = snapshotRef.current;
    return {
      users: [],
      sessionUserId: current.user?.id ?? null,
      follows: current.follows,
      posts: current.posts,
      likes: current.likes,
      reposts: current.reposts,
      comments: current.comments,
      notifications: current.notifications,
      messages: current.messages ?? [],
      collections: {},
    };
  }, []);

  const commitLocal = useCallback((db: LocalDb) => {
    localLib().saveLocalDb(db);
    setLocal(db);
  }, []);

  const refresh = useCallback(async (): Promise<Notification[]> => {
    const client = supabaseRef.current;
    if (mode === "supabase" && client) {
      resetViewerReads();
      await refreshRemote(client);
      const merged = appliedRemoteRef.current;
      if (merged?.user) {
        snapshotRef.current = {
          ...snapshotRef.current,
          user: merged.user,
          notifications: merged.notifications,
        };
      }
      return notificationsFor(snapshotRef.current.user, snapshotRef.current.notifications);
    }
    const db = await (await loadLocalAccounts()).loadOrCreateLocalDb();
    localRef.current = db;
    setLocal(db);
    const snap = localLib().snapshotFromLocal(db);
    snapshotRef.current = {
      ...snapshotRef.current,
      user: snap.user,
      notifications: snap.notifications,
    };
    return notificationsFor(snap.user, snap.notifications);
  }, [mode, refreshRemote, resetViewerReads]);

  const refreshInbox = useCallback(async (): Promise<Notification[]> => {
    const client = supabaseRef.current;
    const viewerId = snapshotRef.current.user?.id ?? null;
    if (mode !== "supabase" || !client || !viewerId) return refresh();
    const patch = await loadRealtimePatch(client, new Set(["notifications", "messages"]), {
      viewerId,
      postId: null,
    });
    const merged = applyRealtimePatch(snapshotRef.current, patch);
    snapshotRef.current = { ...snapshotRef.current, notifications: merged.notifications, messages: merged.messages };
    setRemote((existing) => applyRealtimePatch(existing, patch));
    return notificationsFor(merged.user, merged.notifications);
  }, [mode, refresh]);

  // A background settle wrote "Your poll ended" notices: read the inbox once more.
  useEffect(
    () =>
      onPollsSettled((viewerId) => {
        if (snapshotRef.current.user?.id === viewerId) void refreshInbox().catch(() => {});
      }),
    [refreshInbox],
  );

  const refreshFollows = useCallback(async () => {
    const client = supabaseRef.current;
    const viewerId = snapshotRef.current.user?.id;
    if (mode !== "supabase" || !client || !viewerId) return;
    const { data, error } = await client
      .from("follows")
      .select("follower_id, following_id, created_at")
      .or(`follower_id.eq.${viewerId},following_id.eq.${viewerId}`);
    if (error) return;
    const follows = ((data ?? []) as { follower_id: string; following_id: string; created_at: string }[]).map(
      (row): FollowEdge => ({ followerId: row.follower_id, followingId: row.following_id, createdAt: row.created_at }),
    );
    setRemote((existing) => (existing.user?.id === viewerId ? { ...existing, follows } : existing));
    requestProfiles(profileKeys({ ids: follows.flatMap((edge) => [edge.followerId, edge.followingId]) }));
  }, [mode, requestProfiles]);

  /**
   * Sign in and sign up on a slow start: wait for the data client (up to
   * AUTH_CLIENT_WAIT_MS) instead of answering "not ready". Null in local mode,
   * or when it never loads.
   */
  const authClient = useCallback(async (): Promise<SupabaseClient | null> => {
    if (supabaseRef.current) return supabaseRef.current;
    if (!getSupabaseConfig().configured) return null;
    return waitForClient(loadSupabaseBrowser, AUTH_CLIENT_WAIT_MS);
  }, []);

  const signUp = useCallback(
    async (input: SignUpInput): Promise<AuthResult> => {
      const client = await authClient();
      if (client) {
        try {
          const result = await (await loadRemote()).remoteSignUp(client, input);
          if (!result.error && !result.notice) {
            resetViewerReads();
            await refreshRemote(client);
          }
          return result;
        } catch (error) {
          return { error: friendlyError(error, "Could not create that account.") };
        }
      }
      if (getSupabaseConfig().configured) return { error: CONNECT_ERROR };
      const current = localRef.current;
      if (!current) return { error: NOT_READY };
      const result = await localLib().localSignUp(current, input);
      if (!result.error) commitLocal(result.db);
      return { error: result.error };
    },
    [authClient, commitLocal, refreshRemote, resetViewerReads],
  );

  const signIn = useCallback(
    async (email: string, password: string, captchaToken?: string): Promise<AuthResult> => {
      const client = await authClient();
      if (client) {
        try {
          const result = await (await loadRemote()).remoteSignIn(client, email, password, captchaToken);
          if (!result.error) {
            resetViewerReads();
            await refreshRemote(client);
          }
          return result;
        } catch (error) {
          return { error: friendlyError(error, "Could not log in.") };
        }
      }
      if (getSupabaseConfig().configured) return { error: CONNECT_ERROR };
      const current = localRef.current;
      if (!current) return { error: NOT_READY };
      const result = await localLib().localSignIn(current, email, password);
      if (!result.error) commitLocal(result.db);
      return { error: result.error };
    },
    [authClient, commitLocal, refreshRemote, resetViewerReads],
  );

  const signOut = useCallback(async () => {
    // Every logout path (side menu, account deletion) comes through here.
    // A session that ends on its own is cleared on SIGNED_OUT above.
    clearSignedOutDevice();
    // The in-memory copy follows the trimmed store, so dropped reposts leave the feed now.
    setActivity(loadActivity());
    const client = supabaseRef.current;
    if (mode === "supabase" && client) {
      // While the session is still valid: this device stops getting pushes.
      await runSignOutHook();
      await (await loadRemote()).remoteSignOut(client);
      resetViewerReads();
      await refreshRemote(client);
      return;
    }
    if (localRef.current) commitLocal(localLib().localSignOut(localRef.current));
  }, [commitLocal, mode, refreshRemote, resetViewerReads]);

  /** Re-reads these people (even if already loaded) after a change to them. */
  const rereadPeople = useCallback(async (client: SupabaseClient, ids: readonly string[]) => {
    if (ids.length === 0) return;
    const { data } = await client.auth.getSession();
    const user = data.session?.user;
    const viewer = user ? { id: user.id, email: user.email ?? "" } : null;
    const { loadProfilesForKeys } = await import("@/lib/social/profile-cache");
    const people = await loadProfilesForKeys(client, profileKeys({ ids }), viewer);
    if (people.length === 0) return;
    const byId = new Map(people.map((profile) => [profile.id, profile]));
    setRemote((existing) => ({
      ...existing,
      user: existing.user ? (byId.get(existing.user.id) ?? existing.user) : existing.user,
      profiles: [
        ...existing.profiles.map((profile) => byId.get(profile.id) ?? profile),
        ...people.filter((profile) => !existing.profiles.some((known) => known.id === profile.id)),
      ],
    }));
  }, []);

  /** Re-reads one post's replies and reposts after a change to them. */
  const rereadEngagement = useCallback(async (client: SupabaseClient, postId: string) => {
    const viewerId = snapshotRef.current.user?.id ?? "";
    const [muted, blocked] = viewerId
      ? await Promise.all([loadHiddenAuthorIds(client, true), loadHiddenAuthorIds(client, false)])
      : [[], []];
    const fresh = await loadPostEngagement(client, [postId], viewerId, { muted, blocked });
    setRemote((existing) => {
      const next = mergeEngagement(existing, [postId], fresh, isOptimisticReply);
      snapshotRef.current = { ...snapshotRef.current, comments: next.comments, reposts: next.reposts };
      return next;
    });
  }, []);

  /**
   * After a change to one post's replies or reposts: that post's engagement.
   * A cold post page (no snapshot yet) reloads its own page instead.
   */
  const rereadPost = useCallback(
    async (client: SupabaseClient, postId: string) => {
      if (postIdFromPath(window.location.pathname) === postId && !fullSnapshotRef.current) {
        await reloadRef.current(client);
        return;
      }
      await rereadEngagement(client, postId);
    },
    [rereadEngagement],
  );

  const updateProfile = useCallback(
    async (patch: ProfilePatch): Promise<AuthResult> => {
      const client = supabaseRef.current;
      if (mode === "supabase" && client && snapshot.user) {
        try {
          const result = await (await loadRemote()).remoteUpdateProfile(client, snapshot.user.id, patch);
          if (!result.error) {
            // Just the viewer's own profile, as saved (an uploaded photo comes back as its URL).
            await rereadPeople(client, [snapshot.user.id]);
            const before = snapshot.user;
            if (
              profileChangeRefreshesBoard({
                beforeUsername: before.username,
                afterUsername: patch.username,
                beforeAvatar: before.avatarDataUrl,
                afterAvatar: patch.avatarDataUrl,
              })
            ) {
              await revalidateValueBoardForAccount();
            }
          }
          return result;
        } catch (error) {
          return { error: friendlyError(error, "Could not save your profile.") };
        }
      }
      const current = localRef.current;
      if (!current) return { error: NOT_READY };
      const result = localLib().localUpdateProfile(current, patch);
      if (!result.error) commitLocal(result.db);
      return { error: result.error };
    },
    [commitLocal, mode, rereadPeople, snapshot.user],
  );

  const isFollowing = useCallback(
    (userId: string) =>
      Boolean(
        snapshot.user &&
          snapshot.follows.some(
            (edge) => edge.followerId === snapshot.user?.id && edge.followingId === userId,
          ),
      ),
    [snapshot.follows, snapshot.user],
  );

  const toggleFollow = useCallback(
    async (userId: string): Promise<AuthResult> => {
      const current = snapshotRef.current;
      if (!current.user || current.user.id === userId) return {};
      const client = supabaseRef.current;
      if (mode === "supabase" && client) {
        const viewerId = current.user.id;
        const following = current.follows.some(
          (edge) => edge.followerId === viewerId && edge.followingId === userId,
        );
        // Counts and buttons flip now. The server answer confirms or rolls back.
        const paintFollow = (on: boolean) => {
          const follows = withFollowEdge(
            snapshotRef.current.follows,
            viewerId,
            userId,
            on,
            new Date().toISOString(),
          );
          snapshotRef.current = { ...snapshotRef.current, follows };
          setRemote((existing) => ({
            ...existing,
            follows: withFollowEdge(existing.follows, viewerId, userId, on, new Date().toISOString()),
          }));
        };
        paintFollow(!following);
        let saved = false;
        try {
          const result = await (await loadRemote()).remoteToggleFollow(client, viewerId, userId, following);
          saved = !result.error;
          if (result.error) {
            paintFollow(following);
            setStatus(result.error);
            return result;
          }
          if (!following) {
            pingBadgeCheck();
            emitSocialAction("follow");
            // The edge is already painted. Their profile, for the viewer's own following list.
            requestProfiles(profileKeys({ ids: [userId] }));
          }
          setStatus(result.notice ?? null);
          return result;
        } catch (error) {
          if (!saved) paintFollow(following);
          const message = friendlyError(error, "Could not update that follow.");
          setStatus(message);
          return { error: message };
        }
      }
      if (localRef.current) {
        const db = localRef.current;
        const wasFollowing = db.follows.some(
          (edge) => edge.followerId === db.sessionUserId && edge.followingId === userId,
        );
        commitLocal(localLib().localToggleFollow(db, userId));
        if (!wasFollowing) emitSocialAction("follow");
      }
      return {};
    },
    [commitLocal, mode, requestProfiles],
  );

  const followMany = useCallback(
    async (userIds: readonly string[]): Promise<AuthResult> => {
      const current = snapshotRef.current;
      if (!current.user) return {};
      const ids = followAllIds(userIds, {
        viewerId: current.user.id,
        followingIds: current.follows
          .filter((edge) => edge.followerId === current.user?.id)
          .map((edge) => edge.followingId),
        mutedIds: current.mutedIds ?? [],
      });
      if (ids.length === 0) return {};
      const client = supabaseRef.current;
      if (mode === "supabase" && client) {
        const viewerId = current.user.id;
        // Every button flips now. `ids` holds only people not followed yet, so a
        // failed save takes back exactly these and nobody else.
        const paintFollows = (on: boolean) => {
          const at = new Date().toISOString();
          const change = (follows: SocialSnapshot["follows"]) =>
            ids.reduce((edges, id) => withFollowEdge(edges, viewerId, id, on, at), follows);
          snapshotRef.current = { ...snapshotRef.current, follows: change(snapshotRef.current.follows) };
          setRemote((existing) => ({ ...existing, follows: change(existing.follows) }));
        };
        paintFollows(true);
        let saved = false;
        try {
          const result = await (await loadRemote()).remoteFollowAll(client, viewerId, ids);
          saved = !result.error;
          if (result.error) {
            paintFollows(false);
            setStatus(result.error);
            return result;
          }
          pingBadgeCheck();
          emitSocialAction("follow");
          // The edges are already painted. Those people, for the viewer's own following list.
          requestProfiles(profileKeys({ ids }));
          setStatus(result.notice ?? null);
          return result;
        } catch (error) {
          if (!saved) paintFollows(false);
          const message = friendlyError(error, "Could not follow those collectors.");
          setStatus(message);
          return { error: message };
        }
      }
      const db = localRef.current;
      if (!db) return {};
      let next = db;
      for (const id of ids) {
        const already = next.follows.some(
          (edge) => edge.followerId === next.sessionUserId && edge.followingId === id,
        );
        if (!already) next = localLib().localToggleFollow(next, id);
      }
      commitLocal(next);
      return {};
    },
    [commitLocal, mode, requestProfiles],
  );

  const refreshSuggestions = useCallback(() => {
    setSuggestionEpoch((epoch) => epoch + 1);
  }, []);

  const createPost = useCallback(
    async (input: PostWrite): Promise<AuthResult & { postId?: string; videoRemoved?: boolean }> => {
      const client = supabaseRef.current;
      if (mode === "supabase" && client && snapshot.user) {
        try {
          const result = await (await loadRemote()).remoteCreatePost(client, snapshot.user.id, input);
          if (!result.error) {
            trackEvent("post_created");
            pingBadgeCheck();
            emitSocialAction("post");
            // In place: read just the new post and put it on top.
            if (result.postId) {
              const loaded = await loadPostById(client, result.postId, snapshot.user.id).catch(() => null);
              if (loaded) {
                storeRemembered(
                  rememberedRef.current,
                  [loaded.post, ...loaded.relatedPosts],
                  loaded.profiles,
                  new Set(snapshotRef.current.blockedIds ?? []),
                );
                setRemote((existing) =>
                  mergeRememberedSnapshot(
                    {
                      ...existing,
                      posts: [loaded.post, ...existing.posts.filter((post) => post.id !== loaded.post.id)],
                      homePosts: [loaded.post, ...(existing.homePosts ?? []).filter((post) => post.id !== loaded.post.id)],
                    },
                    rememberedRef.current,
                    removedRef.current,
                  ),
                );
              }
            }
            if (result.notice) setStatus(result.notice);
          }
          return result;
        } catch (error) {
          return { error: friendlyError(error, "Could not publish that post.") };
        }
      }
      const current = localRef.current;
      if (!current) return { error: NOT_READY };
      const result = localLib().localCreatePost(current, input);
      if (!result.error) {
        commitLocal(result.db);
        trackEvent("post_created");
        emitSocialAction("post");
      }
      return { error: result.error, postId: result.postId };
    },
    [commitLocal, mode, snapshot.user],
  );

  const loadThreadPosts = useCallback(
    async (threadId: string): Promise<void> => {
      const client = supabaseRef.current;
      if (mode !== "supabase" || !client) return;
      const loaded = await loadOnce(inflightRef.current, `post-thread:${threadId}`, () =>
        loadThread(client, threadId, snapshotRef.current.user?.id ?? null),
      );
      if (loaded.posts.length === 0) return;
      storeRemembered(
        rememberedRef.current,
        [...loaded.posts, ...loaded.relatedPosts],
        loaded.profiles,
        new Set(snapshotRef.current.blockedIds ?? []),
      );
      for (const removedId of removedRef.current) forgetRememberedPost(rememberedRef.current, removedId);
      setRemote((existing) => {
        const next = mergeEngagement(
          mergeRememberedSnapshot(existing, rememberedRef.current, removedRef.current),
          loaded.posts.map((post) => post.id),
          { comments: loaded.comments, reposts: loaded.reposts },
          isOptimisticReply,
        );
        snapshotRef.current = { ...snapshotRef.current, comments: next.comments, reposts: next.reposts };
        return next;
      });
    },
    [mode],
  );

  const createThread = useCallback(
    async (inputs: readonly PostWrite[]): Promise<AuthResult & { postId?: string }> => {
      if (inputs.length === 1) return createPost(inputs[0]!);
      const client = supabaseRef.current;
      if (mode === "supabase" && client && snapshot.user) {
        try {
          const result = await (await loadRemote()).remoteCreateThread(client, snapshot.user.id, inputs);
          const firstId = result.postIds?.[0];
          if (!result.error && firstId) {
            trackEvent("post_created");
            pingBadgeCheck();
            emitSocialAction("post");
            // In place: the first post goes on top. The rest are read with the thread.
            const loaded = await loadPostById(client, firstId, snapshot.user.id).catch(() => null);
            if (loaded) {
              storeRemembered(
                rememberedRef.current,
                [loaded.post, ...loaded.relatedPosts],
                loaded.profiles,
                new Set(snapshotRef.current.blockedIds ?? []),
              );
              setRemote((existing) =>
                mergeRememberedSnapshot(
                  {
                    ...existing,
                    posts: [loaded.post, ...existing.posts.filter((post) => post.id !== loaded.post.id)],
                    homePosts: [loaded.post, ...(existing.homePosts ?? []).filter((post) => post.id !== loaded.post.id)],
                  },
                  rememberedRef.current,
                  removedRef.current,
                ),
              );
              if (loaded.post.threadId) void loadThreadPosts(loaded.post.threadId).catch(() => {});
            }
            if (result.notice) setStatus(result.notice);
          }
          return { error: result.error, notice: result.notice, postId: firstId };
        } catch (error) {
          return { error: friendlyError(error, "Could not publish that thread.") };
        }
      }
      const current = localRef.current;
      if (!current) return { error: NOT_READY };
      const result = localLib().localCreateThread(current, inputs);
      if (!result.error) {
        commitLocal(result.db);
        trackEvent("post_created");
        emitSocialAction("post");
      }
      return { error: result.error, postId: result.postIds?.[0] };
    },
    [commitLocal, createPost, loadThreadPosts, mode, snapshot.user],
  );

  const updatePost = useCallback(
    async (
      postId: string,
      input: {
        body: string;
        imageDataUrl: string | null;
        images?: readonly string[] | null;
        gif?: PostGif | null;
        video?: PostVideo | null;
      },
    ): Promise<AuthResult> => {
      const client = supabaseRef.current;
      if (mode === "supabase" && client && snapshot.user) {
        try {
          const result = await (await loadRemote()).remoteUpdatePost(client, snapshot.user.id, postId, input);
          if (!result.error) {
            const known = findKnownPost(
              snapshotRef.current.posts,
              rememberedRef.current,
              postId,
            );
            const gifEdit = input.gif === undefined ? {} : { gif: input.gif };
            if (known) {
              const photos = input.gif || input.video ? [] : draftPostPhotos(input);
              storeRemembered(
                rememberedRef.current,
                [{
                  ...known,
                  body: input.body,
                  imageDataUrl: photos[0] ?? null,
                  images: photos,
                  ...gifEdit,
                }],
                [],
                new Set(snapshotRef.current.blockedIds ?? []),
              );
            }
            // In place: the edited text and photos on every copy of the post.
            const photos = input.gif || input.video ? [] : draftPostPhotos(input);
            const edit = (post: Post) =>
              post.id === postId
                ? { ...post, body: input.body, imageDataUrl: photos[0] ?? null, images: photos, ...gifEdit }
                : post;
            setRemote((existing) => ({
              ...existing,
              posts: existing.posts.map(edit),
              homePosts: existing.homePosts?.map(edit),
            }));
            if (result.notice) setStatus(result.notice);
          }
          return result;
        } catch (error) {
          return { error: friendlyError(error, "Could not update that post.") };
        }
      }
      const current = localRef.current;
      if (!current) return { error: NOT_READY };
      const result = localLib().localUpdatePost(current, postId, input);
      if (!result.error) commitLocal(result.db);
      return { error: result.error };
    },
    [commitLocal, mode, snapshot.user],
  );

  const deletePost = useCallback(
    async (postId: string): Promise<AuthResult> => {
      const client = supabaseRef.current;
      if (mode === "supabase" && client && snapshot.user) {
        try {
          const result = await (await loadRemote()).remoteDeletePost(client, snapshot.user.id, postId);
          if (!result.error) {
            // The rest of a thread stays: its later posts move up one place.
            const kept = postsAfterThreadDelete([...rememberedRef.current.posts.values()], postId);
            for (const post of kept) rememberedRef.current.posts.set(post.id, post);
            forgetRememberedPost(rememberedRef.current, postId);
            const removed = new Set(removedRef.current);
            removed.add(postId);
            removedRef.current = removed;
            setRemovedPostIds(removed);
            withLocalAccounts((lib) => rememberActivity(lib.localDeletePost(activityShell(), postId).db));
            // In place: off every list (removedPostIds already hides it everywhere else).
            setRemote((existing) => ({
              ...existing,
              posts: postsAfterThreadDelete(existing.posts, postId),
              homePosts: existing.homePosts ? postsAfterThreadDelete(existing.homePosts, postId) : existing.homePosts,
            }));
          }
          return result;
        } catch (error) {
          return { error: friendlyError(error, "Could not delete that post.") };
        }
      }
      const current = localRef.current;
      if (!current) return { error: NOT_READY };
      const result = localLib().localDeletePost(current, postId);
      if (!result.error) commitLocal(result.db);
      return { error: result.error };
    },
    [activityShell, commitLocal, mode, rememberActivity, snapshot.user],
  );

  const pinPost = useCallback(
    async (postId: string): Promise<AuthResult> => {
      const current = snapshotRef.current;
      const userId = current.user?.id;
      if (!userId) return { error: "Log in to pin a post." };
      const known =
        findKnownPost(current.posts, rememberedRef.current, postId, {
          removedIds: removedRef.current,
          blockedIds: new Set(current.blockedIds ?? []),
        }) ?? current.posts.find((post) => post.id === postId);
      if (known && known.authorId !== userId) {
        return { error: "You can only pin your own post." };
      }
      const client = supabaseRef.current;
      if (mode === "supabase" && client) {
        try {
          const result = await (await loadRemote()).remotePinPost(client, postId);
          if (result.error) {
            setStatus(result.error);
            return result;
          }
          setStatus(null);
          setRemote((existing) => ({
            ...existing,
            user: existing.user ? profileWithPin([existing.user], userId, postId)[0]! : existing.user,
            profiles: profileWithPin(existing.profiles, userId, postId),
          }));
          return result;
        } catch (error) {
          const message = friendlyError(error, "Could not pin that post.");
          setStatus(message);
          return { error: message };
        }
      }
      const localDb = localRef.current;
      if (!localDb) return { error: NOT_READY };
      const result = localLib().localPinPost(localDb, postId);
      if (!result.error) commitLocal(result.db);
      else setStatus(result.error);
      return { error: result.error };
    },
    [commitLocal, mode],
  );

  const unpinPost = useCallback(async (): Promise<AuthResult> => {
    const current = snapshotRef.current;
    const userId = current.user?.id;
    if (!userId) return { error: "You can only unpin your own profile." };
    const client = supabaseRef.current;
    if (mode === "supabase" && client) {
      try {
        const result = await (await loadRemote()).remoteUnpinPost(client);
        if (result.error) {
          setStatus(result.error);
          return result;
        }
        setStatus(null);
        setRemote((existing) => ({
          ...existing,
          user: existing.user ? profileWithPin([existing.user], userId, null)[0]! : existing.user,
          profiles: profileWithPin(existing.profiles, userId, null),
        }));
        return result;
      } catch (error) {
        const message = friendlyError(error, "Could not unpin that post.");
        setStatus(message);
        return { error: message };
      }
    }
    const localDb = localRef.current;
    if (!localDb) return { error: NOT_READY };
    const result = localLib().localUnpinPost(localDb);
    if (!result.error) commitLocal(result.db);
    else setStatus(result.error);
    return { error: result.error };
  }, [commitLocal, mode]);

  const deleteComment = useCallback(
    async (commentId: string): Promise<AuthResult> => {
      const current = snapshotRef.current;
      if (!current.user) return { error: "Log in to delete." };

      const before = {
        comments: current.comments,
        likes: current.likes,
        reposts: current.reposts,
        notifications: current.notifications,
      };

      if (mode === "supabase") {
        const client = supabaseRef.current;
        if (!client) return { error: NOT_READY };
        const comment = before.comments.find((item) => item.id === commentId);
        if (!comment) return { error: "That reply is gone." };
        if (!canDeleteReply(current.user.id, comment.authorId)) {
          return { error: "You can only delete your own replies." };
        }
        const shell = activityShell();
        const publish = (patch: typeof before) => {
          setRemote((existing) => ({
            ...existing,
            comments: patch.comments,
            notifications: patch.notifications,
          }));
          rememberActivity({
            ...shell,
            likes: patch.likes,
            reposts: patch.reposts,
            comments: patch.comments,
            notifications: patch.notifications,
          });
        };
        publish(stateAfterReplyDelete(before, commentId, {}));
        try {
          const result = await (await loadRemote()).remoteDeleteComment(client, current.user.id, commentId);
          publish(stateAfterReplyDelete(before, commentId, result));
          // Already removed in place (publish above).
          if (result.error) return result;
          return {};
        } catch (error) {
          const failed = {
            error: friendlyError(error, "Could not delete that reply."),
          };
          publish(stateAfterReplyDelete(before, commentId, failed));
          return failed;
        }
      }

      const db = localRef.current;
      if (!db) return { error: NOT_READY };
      const result = localLib().localDeleteComment(db, commentId);
      if (!result.error) commitLocal(result.db);
      return { error: result.error };
    },
    [activityShell, commitLocal, mode, rememberActivity],
  );

  const toggleLike = useCallback(
    (postId: string) => {
      const current = snapshotRef.current;
      if (!current.user) return;
      if (mode === "supabase") {
        const userId = current.user.id;
        const knownPost = findKnownPost(current.posts, rememberedRef.current, postId, {
          removedIds: removedRef.current,
          blockedIds: new Set(current.blockedIds ?? []),
        });
        // Reply hearts: comments are not posts, so the likes table's foreign key
        // rejects them. They go to comment_likes when it is installed, and the
        // device copy keeps them either way (viewerLikes).
        if (!knownPost) {
          const reply = current.comments.find((comment) => comment.id === postId);
          const { wasLiked, liked: nextLiked } = replyLikeTap(current.likes, postId, userId);
          const setReplyHeart = (liked: boolean) => {
            const store = activityFrom(activityShell());
            const next = { ...store, likes: withDeviceLike(store.likes, postId, userId, liked) };
            try {
              saveActivity(next);
            } catch {
              // Storage full or blocked: the heart still shows for this visit.
            }
            setActivity(next);
            setReplyLikes((state) => {
              if (!state || state.userId !== userId || !state.known.has(postId)) return state;
              const known = new Map(state.known);
              known.set(postId, liked);
              return { ...state, known };
            });
            const latest = snapshotRef.current;
            snapshotRef.current = { ...latest, likes: withDeviceLike(latest.likes, postId, userId, liked) };
          };
          setReplyHeart(nextLiked);
          if (!reply) return;
          pendingReplyLikes.current.add(postId);
          savedHearts.tap(postId, { liked: wasLiked, count: 0 });
          const settleReplyHeart = (saved: boolean) => {
            const now = savedHearts.answer(postId, saved ? () => ({ liked: nextLiked, count: 0 }) : null);
            if (!now) return;
            pendingReplyLikes.current.delete(postId);
            if (now.liked !== nextLiked) setReplyHeart(now.liked);
          };
          const client = supabaseRef.current;
          likeQueue.current = likeQueue.current
            .catch(() => undefined)
            .then(async () => {
              try {
                const { syncReplyLike } = await import("@/lib/social/like-action");
                const result = await syncReplyLike({ commentId: postId, liked: nextLiked, authorId: reply.authorId });
                settleReplyHeart(result.ok);
                if (!result.ok) {
                  setStatus(result.error);
                  return;
                }
              } catch (error) {
                setStatus(friendlyError(error, "Could not update that like."));
                settleReplyHeart(false);
                return;
              }
              // The heart is saved. A notice that fails doesn't undo it.
              if (!client) return;
              try {
                const notice = await (await loadRemote()).remoteSyncLikeNotification(client, {
                  actorId: userId,
                  recipientId: reply.authorId,
                  postId,
                  preview: reply.body,
                  liked: nextLiked,
                });
                if (notice.error) setStatus(notice.error);
              } catch (error) {
                setStatus(friendlyError(error, "Could not update that like."));
              }
            });
          return;
        }

        const wasLiked =
          knownPost.viewerLiked === true ||
          (knownPost.viewerLiked !== false &&
            current.likes.some((like) => like.postId === postId && like.userId === userId));
        const nextLiked = !wasLiked;
        const baseCount =
          typeof knownPost.likeCount === "number"
            ? knownPost.likeCount
            : current.likes.filter((like) => like.postId === postId).length;
        const nextCount = optimisticLikeCount(baseCount, nextLiked);
        const generation = (likeGeneration.current.get(postId) ?? 0) + 1;
        likeGeneration.current.set(postId, generation);
        pendingLikes.current.set(postId, generation);

        const paint = (liked: boolean, count: number) => {
          const patch = (post: Post) =>
            post.id === postId ? { ...post, viewerLiked: liked, likeCount: count } : post;
          const latest = snapshotRef.current;
          const source =
            latest.posts.find((post) => post.id === postId) ??
            rememberedRef.current.posts.get(postId) ??
            knownPost;
          rememberedRef.current.posts.set(postId, patch(source));
          const without = latest.likes.filter((like) => !(like.postId === postId && like.userId === userId));
          const likes = liked
            ? [...without, { postId, userId, createdAt: new Date().toISOString() }]
            : without;
          snapshotRef.current = {
            ...latest,
            likes,
            posts: latest.posts.map(patch),
            homePosts: latest.homePosts?.map(patch),
          };
          setRemote((existing) => ({
            ...existing,
            likes,
            posts: existing.posts.map(patch),
            homePosts: existing.homePosts?.map(patch),
          }));
          rememberActivity(activityShell());
        };

        paint(nextLiked, nextCount);
        savedHearts.tap(postId, { liked: wasLiked, count: baseCount });
        likeQueue.current = likeQueue.current
          .catch(() => undefined)
          .then(async () => {
            try {
              const { syncPostLike } = await import("@/lib/social/like-action");
              const result = await syncPostLike({ postId, liked: nextLiked, authorId: knownPost.authorId });
              const saved = savedHearts.answer(
                postId,
                result.ok
                  ? (before) => ({
                      liked: result.liked,
                      count: result.likeCount ?? (before.liked === result.liked ? before.count : optimisticLikeCount(before.count, result.liked)),
                    })
                  : null,
              );
              if (likeGeneration.current.get(postId) !== generation) return;
              pendingLikes.current.delete(postId);
              if (!result.ok) {
                setStatus(result.error);
                if (saved) paint(saved.liked, saved.count);
                return;
              }
              // Table is not installed yet. Keep the device heart already painted.
              if (result.fallback) return;
              if (result.liked) emitSocialAction("like");
              if (typeof result.likeCount === "number") paint(result.liked, result.likeCount);
            } catch (error) {
              const saved = savedHearts.answer(postId, null);
              if (likeGeneration.current.get(postId) !== generation) return;
              pendingLikes.current.delete(postId);
              setStatus(friendlyError(error, "Could not update that like."));
              if (saved) paint(saved.liked, saved.count);
            }
          });
        return;
      }
      if (!localRef.current) return;
      commitLocal(localLib().localToggleLike(localRef.current, postId));
    },
    [activityShell, commitLocal, mode, rememberActivity, savedHearts],
  );

  const toggleRepost = useCallback(
    (postId: string) => {
      const current = snapshotRef.current;
      if (!current.user) return;
      if (mode === "supabase") {
        const client = supabaseRef.current;
        if (!client) return;
        const userId = current.user.id;
        const post = findKnownPost(current.posts, rememberedRef.current, postId, {
          removedIds: removedRef.current,
          blockedIds: new Set(current.blockedIds ?? []),
        });
        if (!post) {
          withLocalAccounts((lib) => rememberActivity(lib.localToggleRepost(activityShell(), postId)));
          return;
        }
        const reposted = current.reposts.some(
          (repost) => repost.postId === postId && repost.userId === userId,
        );
        const reposts = reposted
          ? current.reposts.filter((repost) => !(repost.postId === postId && repost.userId === userId))
          : [...current.reposts, { postId, userId, createdAt: new Date().toISOString() }];
        const knownPosts = new Set(current.posts.map((item) => item.id));
        snapshotRef.current = { ...current, reposts };
        setRemote((existing) => ({
          ...existing,
          reposts: reposts.filter((repost) => knownPosts.has(repost.postId)),
        }));
        // The server said no: put this one repost back the way it was, without waiting for the re-read.
        const undoRepost = () => {
          const restore = (list: PostRepost[]): PostRepost[] => {
            const rest = list.filter((repost) => !(repost.postId === postId && repost.userId === userId));
            return reposted ? [...rest, { postId, userId, createdAt: new Date().toISOString() }] : rest;
          };
          snapshotRef.current = { ...snapshotRef.current, reposts: restore(snapshotRef.current.reposts) };
          setRemote((existing) => ({ ...existing, reposts: restore(existing.reposts) }));
        };
        repostQueue.current = repostQueue.current
          .catch(() => undefined)
          .then(async () => {
            const result = await (await loadRemote()).remoteToggleRepost(client, {
              userId,
              postId,
              authorId: post.authorId,
              preview: post.body,
              reposted,
            });
            if (result.error || result.notice) setStatus(result.error ?? result.notice ?? null);
            if (result.error) undoRepost();
            if (!result.error && !reposted) emitSocialAction("repost");
            await rereadPost(client, postId);
          })
          .catch((error: unknown) => {
            setStatus(friendlyError(error, "Could not update that repost."));
            undoRepost();
            return rereadPost(client, postId).catch(() => undefined);
          });
        return;
      }
      if (!localRef.current) return;
      commitLocal(localLib().localToggleRepost(localRef.current, postId));
    },
    [activityShell, commitLocal, mode, rememberActivity, rereadPost],
  );

  const addComment = useCallback(
    async (
      postId: string,
      body: string,
      images?: readonly string[],
      gif?: PostGif | null,
      videoInput?: PostVideo | null,
    ): Promise<AuthResult> => {
      const video = gif ? null : (videoInput ?? null);
      const photos = gif || video ? [] : draftPostPhotos({ images: images ?? [] });
      const text = body.trim();
      if (!text && photos.length === 0 && !gif && !video) return { error: "Write a comment." };
      const sendKey = `reply:${postId}:${text}:${photos.join("|")}:${gif?.id ?? ""}:${video?.url ?? ""}`;
      const inflight = inflightRef.current.get(sendKey);
      if (inflight) return inflight as Promise<AuthResult>;
      const run = (async (): Promise<AuthResult> => {
        if (mode === "supabase") {
          const client = supabaseRef.current;
          const current = snapshotRef.current;
          if (!client) return { error: NOT_READY };
          if (!current.user) return { error: "Log in to comment." };
          const optimistic = optimisticReply({
            postId,
            authorId: current.user.id,
            body: text,
            images: photos,
            gif,
            video,
          });
          const replaceComments = (map: (comments: SocialSnapshot["comments"]) => SocialSnapshot["comments"]) => {
            setRemote((existing) => {
              const comments = map(existing.comments);
              snapshotRef.current = { ...snapshotRef.current, comments };
              return { ...existing, comments };
            });
          };
          replaceComments((comments) => [...withoutOptimisticReply(comments, optimistic.id), optimistic]);
          const post = findKnownPost(current.posts, rememberedRef.current, postId, {
            removedIds: removedRef.current,
            blockedIds: new Set(current.blockedIds ?? []),
          });
          try {
            const result = await (await loadRemote()).remoteAddComment(
              client,
              current.user.id,
              postId,
              text,
              post?.authorId ?? null,
              photos,
              gif,
              video,
            );
            if (result.error) {
              replaceComments((comments) => withoutOptimisticReply(comments, optimistic.id));
              return result;
            }
            emitSocialAction("reply");
            try {
              // In place: this post's replies, as saved.
              await rereadPost(client, postId);
              replaceComments((comments) => withoutOptimisticReply(comments, optimistic.id));
            } catch {
              // The reply is already saved. Leave the one local preview in place.
            }
            if (result.notice) setStatus(result.notice);
            return result;
          } catch (error) {
            replaceComments((comments) => withoutOptimisticReply(comments, optimistic.id));
            return { error: friendlyError(error, "Could not post that comment.") };
          }
        }
        if (!localRef.current) return { error: NOT_READY };
        const result = localLib().localAddComment(localRef.current, postId, text, photos, gif);
        if (!result.error) commitLocal(result.db);
        return { error: result.error };
      })();
      inflightRef.current.set(sendKey, run);
      try {
        return await run;
      } finally {
        if (inflightRef.current.get(sendKey) === run) inflightRef.current.delete(sendKey);
      }
    },
    [commitLocal, mode, rereadPost],
  );

  // Kept below the snapshotRef writes. Reading that ref from an earlier effect
  // makes those existing assignments fail react-hooks/immutability.
  useEffect(() => {
    if (mode !== "supabase") return;
    const client = supabaseRef.current;
    if (!client) return;
    const token = ++requestRef.current;
    const postId = postIdFromPath(pathname);
    const alive = () => requestRef.current === token;
    const fail = (error: unknown) => {
      if (!alive()) return;
      setStatus(friendlyError(error, CONNECT_ERROR));
    };

    if (!postId) {
      // public_cards is part of this snapshot. Load it once per mount.
      if (!shouldFetchPublicCatalog({ loaded: fullSnapshotRef.current, source: "mount" })) return;
      // Home and the rest of the app still need the snapshot. Don't paint the
      // feed on a post-only snapshot while a load is in flight, or the New
      // posts pill captures an empty head. A failed load still becomes ready
      // so the status message and Try again can show.
      setReady(false);
      let snapshotFailed = false;
      // Notifications and Messages opened cold read their own lists first and
      // draw on them (inboxReady). The snapshot starts once that read settles,
      // so the feed never holds the list up. Every other screen: the snapshot at once.
      // A read that hangs is dropped at the cap, and the snapshot starts anyway.
      // Its requests are cancelled then: left open, the browser would hold the
      // snapshot's identical reads behind them.
      const stopInboxFirst = new AbortController();
      const inboxFirst =
        isInboxFirstPath(pathname) && !fullSnapshotRef.current
          ? capped(
              loadInboxFirstLib().then(async (lib) => ({ lib, loaded: await lib.loadInboxFirst(client, stopInboxFirst.signal) })),
              INBOX_FIRST_CAP_MS,
            )
              .then((first) => {
                if (!first) stopInboxFirst.abort();
                if (!first?.loaded || !alive() || fullSnapshotRef.current) return;
                const { lib, loaded } = first;
                setRemote((existing) => lib.applyInboxFirst(existing, loaded));
                setInboxCursors((current) => cursorsAfterRefresh(current, loaded.inbox, loaded.user.id));
                setInboxReady(true);
              })
              // A failed read is not an error here: the snapshot answers as before.
              .catch(() => {})
          : Promise.resolve();
      // A message thread or a profile opened cold does the same with its own
      // first screen (screenReady): the viewer, the person, and the thread's
      // newest messages or the viewer's follow of them. Same cap, same cancel.
      const stopScreenFirst = new AbortController();
      const settleScreenFirst = (ok: boolean) => {
        if (alive() && !fullSnapshotRef.current) setScreenFirstRead({ path: pathname, ok });
      };
      const firstRead =
        isScreenFirstPath(pathname) && !fullSnapshotRef.current
          ? capped(
              loadScreenFirstLib().then((lib) => lib.readScreenFirst(client, pathname, stopScreenFirst.signal)),
              INBOX_FIRST_CAP_MS,
            )
              .then((first) => {
                if (!first) stopScreenFirst.abort();
                if (!first?.ok || !alive() || fullSnapshotRef.current) return settleScreenFirst(false);
                setRemote(first.apply);
                setInboxCursors(first.cursors);
                settleScreenFirst(true);
              })
              // A failed read is not an error here: the snapshot answers as before.
              .catch(() => settleScreenFirst(false))
          : inboxFirst;
      void firstRead
        .then(() => (alive() ? loadOnce(inflightRef.current, "snapshot", () => refreshRemote(client)) : undefined))
        .then(() => {
          if (alive()) setStatus(null);
        })
        .catch((error) => {
          if (!alive()) return;
          snapshotFailed = true;
          snapshotErrorRef.current = true;
          setSnapshotError(true);
          fail(error);
        })
        .finally(() => {
          const snapshotError = snapshotErrorRef.current || snapshotFailed;
          if (!alive() || !(fullSnapshotRef.current || snapshotError)) return;
          // Same lane as the snapshot itself, so ready never lands before it.
          if (snapshotError) setReady(true);
          else startTransition(() => setReady(true));
        });
      return;
    }

    const known =
      snapshotRef.current.posts.some((post) => post.id === postId) ||
      rememberedRef.current.posts.has(postId);
    if (fullSnapshotRef.current && known) {
      setLoadingPostId((current) => (current === postId ? null : current));
      return;
    }

    setLoadingPostId(postId);
    const pending = fullSnapshotRef.current
      ? loadOnce(inflightRef.current, `missing:${postId}`, () =>
          loadPostById(client, postId, snapshotRef.current.user?.id ?? null),
        )
      : loadOnce(inflightRef.current, pathname, () => loadPostPage(client, postId));
    void pending
      .then((result) => {
        if (!alive()) return;
        setStatus(null);
        setFailedPostId((current) => (current === postId ? null : current));
        if (fullSnapshotRef.current) {
          const loaded = result as Awaited<ReturnType<typeof loadPostById>>;
          if (!loaded) return;
          const blocked = new Set(snapshotRef.current.blockedIds ?? []);
          storeRemembered(
            rememberedRef.current,
            [loaded.post, ...loaded.relatedPosts],
            loaded.profiles,
            blocked,
          );
          for (const removedId of removedRef.current) {
            forgetRememberedPost(rememberedRef.current, removedId);
          }
          setRemote((existing) =>
            mergeRememberedSnapshot(existing, rememberedRef.current, removedRef.current),
          );
          return;
        }
        applyPostPage(result as LoadedPostPage);
      })
      .catch((error: unknown) => {
        fail(error);
        if (alive()) setFailedPostId(postId);
      })
      .finally(() => {
        if (!alive()) return;
        setResolvedPostId(postId);
        setLoadingPostId((current) => (current === postId ? null : current));
        setReady(true);
      });
  }, [applyPostPage, mode, pathname, postRetryKey, refreshRemote]);

  const isLiked = useCallback(
    (postId: string) => {
      const post = findKnownPost(snapshot.posts, rememberedRef.current, postId, {
        removedIds: removedRef.current,
        blockedIds: new Set(snapshot.blockedIds ?? []),
      });
      if (post?.viewerLiked === true) return true;
      if (post?.viewerLiked === false) return false;
      return Boolean(
        snapshot.user &&
          snapshot.likes.some((like) => like.postId === postId && like.userId === snapshot.user?.id),
      );
    },
    [snapshot.blockedIds, snapshot.likes, snapshot.posts, snapshot.user],
  );

  const isReposted = useCallback(
    (postId: string) =>
      Boolean(
        snapshot.user &&
          snapshot.reposts.some(
            (repost) => repost.postId === postId && repost.userId === snapshot.user?.id,
          ),
      ),
    [snapshot.reposts, snapshot.user],
  );

  const likeCount = useCallback(
    (postId: string) => {
      const post = findKnownPost(snapshot.posts, rememberedRef.current, postId, {
        removedIds: removedRef.current,
        blockedIds: new Set(snapshot.blockedIds ?? []),
      });
      if (typeof post?.likeCount === "number") return post.likeCount;
      return snapshot.likes.filter((like) => like.postId === postId).length;
    },
    [snapshot.blockedIds, snapshot.likes, snapshot.posts],
  );

  const repostCount = useCallback(
    (postId: string) => snapshot.reposts.filter((repost) => repost.postId === postId).length,
    [snapshot.reposts],
  );

  const notifications = useMemo(
    () => notificationsFor(snapshot.user, snapshot.notifications),
    [snapshot.notifications, snapshot.user],
  );

  const unreadCount = useMemo(() => unreadGroupCount(notifications), [notifications]);

  const markNotificationsRead = useCallback((ids?: readonly string[]) => {
    const current = snapshotRef.current;
    if (!current.user) return;
    const userId = current.user.id;
    const only = ids ? new Set(ids) : null;
    if (only && only.size === 0) return;
    const matches = (note: Notification) =>
      note.recipientId === userId && !note.read && (!only || only.has(note.id));
    if (!current.notifications.some(matches)) return;
    if (mode === "supabase") {
      setRemote((existing) => ({
        ...existing,
        notifications: existing.notifications.map((note) =>
          matches(note) ? { ...note, read: true } : note,
        ),
      }));
      const client = supabaseRef.current;
      if (!client) return;
      void loadRemote()
        .then((remote) => remote.remoteMarkNotificationsRead(client, userId, ids))
        .then((result) => {
        if (result.error) setStatus(result.error);
      });
      return;
    }
    if (!localRef.current) return;
    commitLocal(localLib().localMarkNotificationsRead(localRef.current, ids));
  }, [commitLocal, mode]);

  const messages = useMemo(() => {
    if (!snapshot.user) return [];
    const id = snapshot.user.id;
    return (snapshot.messages ?? [])
      .filter((message) => message.senderId === id || message.receiverId === id)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }, [snapshot.messages, snapshot.user]);

  const signedIn = Boolean(snapshot.user);
  useEffect(() => {
    if (firstIdle && signedIn) void loadDmActions().catch(() => {});
  }, [firstIdle, signedIn]);

  const unreadMessageCount = messages.filter(
    (message) => message.receiverId === snapshot.user?.id && !message.read,
  ).length;

  const sendMessage = useCallback(
    async (
      receiverId: string,
      content: string,
      preview?: CardMessagePreview | null,
    ): Promise<AuthResult> => {
      if (!snapshotRef.current.user) return { error: "Log in to send a message." };
      let dm: Awaited<ReturnType<typeof loadDmActions>>;
      try {
        dm = await loadDmActions();
      } catch {
        return { error: "Could not send that message." };
      }
      const { localSendMessage, offerSendError, parseCardPreview, remoteSendMessage } = dm;
      const current = snapshotRef.current;
      if (!current.user) return { error: "Log in to send a message." };
      const cardPreview = preview ? parseCardPreview(preview) : null;
      const refused = offerSendError({
        senderId: current.user.id,
        receiverId,
        blocked: (current.blockedIds ?? []).includes(receiverId),
        muted: (current.mutedIds ?? []).includes(receiverId),
        preview: cardPreview,
      });
      if (refused) return { error: refused };
      if (mode === "supabase") {
        const client = supabaseRef.current;
        if (!client) return { error: NOT_READY };
        try {
          const result = await remoteSendMessage(
            client,
            current.user.id,
            receiverId,
            content,
            cardPreview,
          );
          if (!result.error) {
            emitSocialAction("dm");
            // In place: that thread's newest page, with the saved message.
            await refreshThread(client, current.user.id, receiverId).catch(() => {});
          }
          return result;
        } catch (error) {
          return { error: friendlyError(error, "Could not send that message.") };
        }
      }
      if (!localRef.current) return { error: NOT_READY };
      const result = localSendMessage(localRef.current, receiverId, content, cardPreview);
      if (!result.error) commitLocal(result.db);
      return { error: result.error };
    },
    [commitLocal, mode, refreshThread],
  );

  const markThreadRead = useCallback(
    (partnerId: string) => {
      const current = snapshotRef.current;
      if (!current.user) return;
      const userId = current.user.id;
      const hasUnread = (current.messages ?? []).some(
        (message) => message.senderId === partnerId && message.receiverId === userId && !message.read,
      );
      if (!hasUnread) return;
      if (mode === "supabase") {
        setRemote((existing) => ({
          ...existing,
          messages: (existing.messages ?? []).map((message) =>
            message.senderId === partnerId && message.receiverId === userId
              ? { ...message, read: true }
              : message,
          ),
        }));
        const client = supabaseRef.current;
        if (!client) return;
        void loadDmActions()
          .then(({ remoteMarkThreadRead }) => remoteMarkThreadRead(client, userId, partnerId))
          .then((result) => {
            if (result.error) setStatus(result.error);
          })
          .catch(() => {});
        return;
      }
      if (!localRef.current) return;
      commitLocal(localLib().localMarkThreadRead(localRef.current, partnerId));
    },
    [commitLocal, mode],
  );

  const rememberPosts = useCallback((posts: Post[], profiles: Profile[] = [], likes: PostLike[] | null = null) => {
    if (posts.length === 0 && profiles.length === 0 && likes === null) return;
    if (getSupabaseConfig().configured && posts.length > 0) {
      engagementBatcher.request(engagementKeys(posts.map((post) => post.id)));
    }
    const blocked = new Set(snapshotRef.current.blockedIds ?? []);
    const pending = pendingLikes.current;
    const kept = posts.map((post) => {
      if (!pending.has(post.id)) return post;
      const held =
        rememberedRef.current.posts.get(post.id) ??
        snapshotRef.current.posts.find((item) => item.id === post.id);
      return held ? { ...post, likeCount: held.likeCount, viewerLiked: held.viewerLiked } : post;
    });
    storeRemembered(rememberedRef.current, kept, profiles, blocked);
    for (const postId of removedRef.current) forgetRememberedPost(rememberedRef.current, postId);
    setRemote((existing) => {
      const incoming = new Map(kept.map((post) => [post.id, post]));
      const patch = (post: Post) => patchRememberedLike(post, incoming.get(post.id), pending.has(post.id));
      return mergeRememberedSnapshot(
        {
          ...existing,
          posts: existing.posts.map(patch),
          homePosts: existing.homePosts?.map(patch),
          ...viewerLikeSlice(existing, likes, kept),
        },
        rememberedRef.current,
        removedRef.current,
      );
    });
  }, [engagementBatcher]);

  const loadRepliesBy = useCallback(async (userId: string) => {
    if (!getSupabaseConfig().configured || !userId) return;
    const client = await loadSupabaseBrowser();
    if (!client) return;
    await loadOnce(inflightRef.current, `replies:${userId}`, async () => {
      const { data } = await client.auth.getSession();
      const viewerId = data.session?.user.id ?? null;
      const mutedHidden = viewerId ? await loadHiddenAuthorIds(client, true) : [];
      const { loadUserReplies } = await import("@/lib/social/user-replies");
      const replies = await loadUserReplies(client, { userId, viewerId, mutedHidden });
      startTransition(() =>
        setRemote((existing) => {
          const known = new Set(existing.comments.map((comment) => comment.id));
          return { ...existing, comments: [...existing.comments, ...replies.filter((reply) => !known.has(reply.id))] };
        }),
      );
    });
  }, []);

  const findPost = useCallback(
    (postId: string) =>
      findKnownPost(snapshotRef.current.posts, rememberedRef.current, postId, {
        removedIds: removedRef.current,
        blockedIds: new Set(snapshotRef.current.blockedIds ?? []),
      }),
    [],
  );

  const commentsFor = useCallback(
    (postId: string) =>
      snapshot.comments
        .filter((comment) => comment.postId === postId)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    [snapshot.comments],
  );

  const repliesBy = useCallback(
    (userId: string) =>
      profileReplies(snapshot.comments, userId, {
        posts: snapshot.posts,
        blockedIds: snapshot.blockedIds ?? [],
        viewerId: snapshot.user?.id ?? null,
        dropMissing: mode !== "supabase",
      }),
    [mode, snapshot.blockedIds, snapshot.comments, snapshot.posts, snapshot.user?.id],
  );

  const followerCount = useCallback(
    (userId: string) => snapshot.follows.filter((edge) => edge.followingId === userId).length,
    [snapshot.follows],
  );
  const followingCount = useCallback(
    (userId: string) => snapshot.follows.filter((edge) => edge.followerId === userId).length,
    [snapshot.follows],
  );

  const profilesById = useMemo(
    () => new Map(snapshot.profiles.map((profile) => [profile.id, profile])),
    [snapshot.profiles],
  );

  // Rows that arrive later (an older page, realtime, a new follower) can name
  // someone not read yet. Read them, so nobody shows as "Someone".
  const missingPeopleKey = useMemo(() => {
    if (mode !== "supabase") return "";
    const missing = new Set<string>();
    const need = (id: string | null | undefined) => {
      if (id && !profilesById.has(id)) missing.add(id);
    };
    for (const note of snapshot.notifications) need(note.actorId);
    for (const message of snapshot.messages) {
      need(message.senderId);
      need(message.receiverId);
    }
    for (const post of snapshot.posts) need(post.authorId);
    for (const comment of snapshot.comments) need(comment.authorId);
    return profileKeys({ ids: [...missing] }).join("\n");
  }, [mode, profilesById, snapshot.comments, snapshot.messages, snapshot.notifications, snapshot.posts]);
  useEffect(() => {
    if (missingPeopleKey) requestProfiles(missingPeopleKey.split("\n"));
  }, [missingPeopleKey, requestProfiles]);

  const followersOf = useCallback(
    (userId: string) =>
      snapshot.follows
        .filter((edge) => edge.followingId === userId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .flatMap((edge) => {
          const profile = profilesById.get(edge.followerId);
          return profile ? [profile] : [];
        }),
    [profilesById, snapshot.follows],
  );

  const followingOf = useCallback(
    (userId: string) =>
      snapshot.follows
        .filter((edge) => edge.followerId === userId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .flatMap((edge) => {
          const profile = profilesById.get(edge.followingId);
          return profile ? [profile] : [];
        }),
    [profilesById, snapshot.follows],
  );

  const homePosts = snapshot.homePosts ?? snapshot.posts;
  const homeReposts = snapshot.homeReposts ?? snapshot.reposts;
  const blockedIds = snapshot.blockedIds ?? [];
  const mutedIds = snapshot.mutedIds ?? [];
  const safetyAccounts = snapshot.safetyAccounts ?? [];

  const applySafetyChange = useCallback(
    (change: { type: "block" | "unblock" | "mute" | "unmute"; userId: string }) => {
      setRemote((existing) => {
        const blocked = new Set(existing.blockedIds ?? []);
        const muted = new Set(existing.mutedIds ?? []);
        if (change.type === "block") blocked.add(change.userId);
        if (change.type === "unblock") blocked.delete(change.userId);
        if (change.type === "mute") muted.add(change.userId);
        if (change.type === "unmute") muted.delete(change.userId);
        const me = existing.user?.id;
        const person =
          existing.profiles.find((profile) => profile.id === change.userId) ??
          existing.safetyAccounts?.find((profile) => profile.id === change.userId);
        const accounts = new Map(
          (existing.safetyAccounts ?? []).map((profile) => [profile.id, profile]),
        );
        if (person && (change.type === "block" || change.type === "mute")) {
          accounts.set(person.id, person);
        }
        if (change.type === "unblock" || change.type === "unmute") {
          const still = blocked.has(change.userId) || muted.has(change.userId);
          if (!still) accounts.delete(change.userId);
        }
        return {
          ...existing,
          blockedIds: [...blocked],
          mutedIds: [...muted],
          safetyAccounts: [...accounts.values()],
          profiles: existing.profiles.filter((profile) => !blocked.has(profile.id)),
          posts: existing.posts.filter((post) => !blocked.has(post.authorId)),
          homePosts: (existing.homePosts ?? existing.posts).filter(
            (post) => !blocked.has(post.authorId) && !muted.has(post.authorId),
          ),
          homeReposts: (existing.homeReposts ?? existing.reposts).filter(
            (repost) => !blocked.has(repost.userId) && !muted.has(repost.userId),
          ),
          reposts: existing.reposts.filter((repost) => !blocked.has(repost.userId)),
          comments: existing.comments.filter(
            (comment) => !blocked.has(comment.authorId) && !muted.has(comment.authorId),
          ),
          notifications: existing.notifications.filter(
            (note) => !note.actorId || (!blocked.has(note.actorId) && !muted.has(note.actorId)),
          ),
          follows:
            change.type === "block" && me
              ? existing.follows.filter((edge) => {
                  const pair =
                    (edge.followerId === me && edge.followingId === change.userId) ||
                    (edge.followerId === change.userId && edge.followingId === me);
                  return !pair;
                })
              : existing.follows,
        };
      });
    },
    [],
  );

  const feed = useMemo(() => {
    if (!snapshot.user) return [];
    return followingTimeline(
      homePosts,
      homeReposts,
      snapshot.profiles,
      snapshot.follows,
      snapshot.user.id,
    );
  }, [homePosts, homeReposts, snapshot.follows, snapshot.profiles, snapshot.user]);

  const fallbackSuggestions = useMemo(() => {
    // Hosted: "Who to follow" comes only from the server's ranking (load-suggestions).
    // Local accounts have every profile on the device, so they rank those as before.
    if (mode === "supabase") return [];
    const viewerId = snapshot.user?.id ?? null;
    const followingIds = viewerId
      ? snapshot.follows
          .filter((edge) => edge.followerId === viewerId)
          .map((edge) => edge.followingId)
      : [];
    // Every loaded profile is already in memory. Keep a few extra candidates
    // ahead of the test-account filter so the rail does not come up short.
    const displayLimit = snapshot.profiles.length;
    const candidates = snapshot.profiles.slice(0, followSuggestionFetchLimit(displayLimit));
    return followSuggestions(candidates, { viewerId, followingIds, limit: displayLimit });
  }, [mode, snapshot.follows, snapshot.profiles, snapshot.user]);

  const suggestions = useMemo(() => {
    const viewerId = snapshot.user?.id ?? null;
    const followingIds = viewerId
      ? snapshot.follows
          .filter((edge) => edge.followerId === viewerId)
          .map((edge) => edge.followingId)
      : [];
    return mergeRankedSuggestions({
      fallback: fallbackSuggestions,
      server: rankedRows,
      viewerId,
      followingIds,
      blockedIds: snapshot.blockedIds ?? [],
      mutedIds: snapshot.mutedIds ?? [],
    });
  }, [
    fallbackSuggestions,
    rankedRows,
    snapshot.blockedIds,
    snapshot.follows,
    snapshot.mutedIds,
    snapshot.user,
  ]);

  const profileByUsername = useCallback(
    (username: string) =>
      snapshot.profiles.find((profile) => profile.username === username.trim().toLowerCase()),
    [snapshot.profiles],
  );

  // Every action's error in plain English (lib/errors/friendly.ts), with each wrapper kept stable.
  const friendlySignUp = useCallback(
    async (...args: Parameters<typeof signUp>) => plainResult(await signUp(...args)),
    [signUp],
  );
  const friendlySignIn = useCallback(
    async (...args: Parameters<typeof signIn>) => plainResult(await signIn(...args)),
    [signIn],
  );
  const friendlyUpdateProfile = useCallback(
    async (...args: Parameters<typeof updateProfile>) => plainResult(await updateProfile(...args)),
    [updateProfile],
  );
  const friendlyToggleFollow = useCallback(
    async (...args: Parameters<typeof toggleFollow>) => plainResult(await toggleFollow(...args)),
    [toggleFollow],
  );
  const friendlyCreatePost = useCallback(
    async (...args: Parameters<typeof createPost>) => plainResult(await createPost(...args)),
    [createPost],
  );
  const friendlyCreateThread = useCallback(
    async (...args: Parameters<typeof createThread>) => plainResult(await createThread(...args)),
    [createThread],
  );
  const threadPosts = useCallback(
    (threadId: string) => orderThread(snapshot.posts, threadId),
    [snapshot.posts],
  );
  const friendlyUpdatePost = useCallback(
    async (...args: Parameters<typeof updatePost>) => plainResult(await updatePost(...args)),
    [updatePost],
  );
  const friendlyDeletePost = useCallback(
    async (...args: Parameters<typeof deletePost>) => plainResult(await deletePost(...args)),
    [deletePost],
  );
  const friendlyPinPost = useCallback(
    async (...args: Parameters<typeof pinPost>) => plainResult(await pinPost(...args)),
    [pinPost],
  );
  const friendlyUnpinPost = useCallback(
    async (...args: Parameters<typeof unpinPost>) => plainResult(await unpinPost(...args)),
    [unpinPost],
  );
  const friendlyDeleteComment = useCallback(
    async (...args: Parameters<typeof deleteComment>) => plainResult(await deleteComment(...args)),
    [deleteComment],
  );
  const friendlyAddComment = useCallback(
    async (...args: Parameters<typeof addComment>) => plainResult(await addComment(...args)),
    [addComment],
  );
  const friendlySendMessage = useCallback(
    async (...args: Parameters<typeof sendMessage>) => plainResult(await sendMessage(...args)),
    [sendMessage],
  );
  const friendlyFollowMany = useCallback(
    async (...args: Parameters<typeof followMany>) => plainResult(await followMany(...args)),
    [followMany],
  );

  const value = useMemo<SocialContextValue>(
    () => ({
      ready,
      inboxReady,
      screenReady,
      screenPending,
      hasFullSnapshot,
      loadingPostId,
      mode,
      user: snapshot.user,
      profiles: snapshot.profiles,
      posts: snapshot.posts,
      publicCards,
      requestPublicCards,
      publicCardsReady,
      publicCardsFailed,
      resetPublicCards,
      requestProfiles,
      profilesReady,
      profilesFailed,
      inboxMore,
      loadOlderNotifications,
      loadOlderMessages,
      loadThreadMessages,
      threadMore,
      loadRepliesBy,
      refreshInbox,
      refreshFollows,
      status,
      startupFailed,
      retryStartup,
      postLoadFailedId: failedPostId,
      retryPost,
      refresh,
      signUp: friendlySignUp,
      signIn: friendlySignIn,
      signOut,
      updateProfile: friendlyUpdateProfile,
      toggleFollow: friendlyToggleFollow,
      isFollowing,
      followerCount,
      followingCount,
      followersOf,
      followingOf,
      createPost: friendlyCreatePost,
      createThread: friendlyCreateThread,
      threadPosts,
      loadThreadPosts,
      updatePost: friendlyUpdatePost,
      deletePost: friendlyDeletePost,
      pinPost: friendlyPinPost,
      unpinPost: friendlyUnpinPost,
      deleteComment: friendlyDeleteComment,
      toggleLike,
      toggleRepost,
      addComment: friendlyAddComment,
      isLiked,
      isReposted,
      likeCount,
      repostCount,
      reposts: snapshot.reposts,
      homePosts,
      homeReposts,
      blockedIds,
      mutedIds,
      safetyAccounts,
      applySafetyChange,
      commentsFor,
      repliesBy,
      notifications,
      unreadCount,
      markNotificationsRead,
      messages,
      unreadMessageCount,
      sendMessage: friendlySendMessage,
      markThreadRead,
      feed,
      follows: snapshot.follows,
      rememberPosts,
      findPost,
      removedPostIds,
      suggestions,
      suggestionsReady,
      refreshSuggestions,
      followMany: friendlyFollowMany,
      profileByUsername,
      postCardValues,
      postCardValuesLoading,
      postCardValuesMessage,
      rereadPostCardValues,
    }),
    [
      
      applySafetyChange,
      blockedIds,
      commentsFor,
      repliesBy,
      markNotificationsRead,
      markThreadRead,
      messages,
      notifications,
      
      
      
      
      
      
      feed,
      
      snapshot.follows,
      rememberPosts,
      findPost,
      removedPostIds,
      followerCount,
      followersOf,
      followingOf,
      isLiked,
      isReposted,
      likeCount,
      loadingPostId,
      repostCount,
      snapshot.reposts,
      followingCount,
      hasFullSnapshot,
      homePosts,
      homeReposts,
      isFollowing,
      mode,
      mutedIds,
      profileByUsername,
      postCardValues,
      postCardValuesLoading,
      postCardValuesMessage,
      rereadPostCardValues,
      ready,
      inboxReady,
      screenReady,
      screenPending,
      refresh,
      refreshSuggestions,
      
      signOut,
      safetyAccounts,
      
      
      snapshot.posts,
      snapshot.profiles,
      publicCards,
      requestPublicCards,
      publicCardsReady,
      publicCardsFailed,
      resetPublicCards,
      requestProfiles,
      profilesReady,
      profilesFailed,
      inboxMore,
      loadOlderNotifications,
      loadOlderMessages,
      loadThreadMessages,
      threadMore,
      loadRepliesBy,
      refreshInbox,
      refreshFollows,
      snapshot.user,
      status,
      startupFailed,
      retryStartup,
      failedPostId,
      retryPost,
      suggestions,
      suggestionsReady,
      
      toggleLike,
      toggleRepost,
      unreadCount,
      unreadMessageCount,
      friendlySignUp,
      friendlySignIn,
      friendlyUpdateProfile,
      friendlyToggleFollow,
      friendlyCreatePost,
      friendlyCreateThread,
      threadPosts,
      loadThreadPosts,
      friendlyUpdatePost,
      friendlyDeletePost,
      friendlyPinPost,
      friendlyUnpinPost,
      friendlyDeleteComment,
      friendlyAddComment,
      friendlySendMessage,
      friendlyFollowMany,
    ],
  );

  return <SocialContext.Provider value={value}>{children}</SocialContext.Provider>;
}

export function useSocial() {
  const ctx = useContext(SocialContext);
  if (!ctx) throw new Error("useSocial must be used inside SocialProvider");
  return ctx;
}
