"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, MessageCircle } from "lucide-react";
import { goBack } from "@/components/nav-motion";
import { Avatar } from "@/components/avatar";
import { outlineButton, solidButton } from "@/components/button-styles";
import { ProfileShareButton } from "@/components/profile/profile-share-button";
import { ProfileSpotlight } from "@/components/profile/spotlight-carousel";
import { useProfileCards } from "@/components/profile/use-profile-cards";
import { LoadMore } from "@/components/load-more";
import { MentionText } from "@/components/mention-text";
import { PullToRefresh } from "@/components/pull-to-refresh";
import { FeedItem } from "@/components/timeline-ui";
import { usePagedTimeline } from "@/components/use-paged-timeline";
import { EmptyState, LoadingRows, ProfileSkeleton } from "@/components/status";
import { FollowButton } from "@/components/follow-button";
import { SafetyMenu } from "@/components/safety-menu";
import { unblockAccount } from "@/lib/safety/actions";
import { loadSupabaseBrowser } from "@/lib/supabase/browser-lazy";
import { useCollection } from "@/components/collection-provider";
import { useSocial } from "@/components/social-provider";
import { loginPath, signupPath } from "@/lib/auth/safe-next";
import { userHref } from "@/lib/social/user-href";
import { useFollowCounts } from "@/lib/social/use-follow-counts";
import { useProfiles } from "@/lib/social/use-profiles";
import { ReadRetry } from "@/components/read-retry";
import { SheetLoadFailed } from "@/components/part-load-failed";
import { afterFirstIdle } from "@/lib/ui/idle";
import { lazyPart } from "@/lib/ui/lazy-part";
import { ShareIconButton } from "@/components/share-button";
import { ReplyPhotos } from "@/components/reply-photos";
import { Tweet } from "@/components/tweet";
import { normalizeUsername } from "@/lib/social/usernames";
import { ilikeExact } from "@/lib/social/username-taken";
import { addUnblockedProfiles, presentPagedItems } from "@/lib/social/paged-items";
import { profileTimeline } from "@/lib/social/timeline";
import { loadPostById } from "@/lib/social/load-feed-page";
import {
  PROFILE_TAB_LABELS,
  profileCardCount,
  profileCardsPath,
  profileCardsRedirect,
  profileMediaItems,
  profileTabFromQuery,
  visibleReplyParentIds,
  withPinnedFirst,
  type ProfileTab,
} from "@/lib/social/profile-tabs";
import type { Post } from "@/lib/social/types";
import { sortSpotlightCards } from "@/lib/profile/spotlight";
import { useCardValues } from "@/lib/value/use-card-values";
import type { ServerCardCount } from "@/lib/social/profile-card-count";
import { InviteButton } from "@/components/invite/invite-button";
import { TrustLine } from "@/components/vouches/trust-line";
import { InvitedLine } from "@/components/invite/invited-line";
import type { ServerInvitedCount } from "@/lib/invites/qualified";
import { TeamBadge } from "@/components/team-badge";

/**
 * Reply parents after supabase-js failed to load: none visible, the same as a
 * read error in visibleReplyParentIds. Keyed to the current replies, so the
 * Replies tab leaves its loading state.
 */
/*
 * Only the owner opens this, and only on a tap, so it is its own chunk and the
 * profile's first load doesn't carry it. On your own profile it is fetched at
 * the first idle moment and again on the press, so it is in hand before the tap lands.
 */
const ProfileEditSheet = lazyPart(
  () => import("@/components/profile-edit-sheet").then((mod) => mod.ProfileEditSheet),
  null,
  { name: "profile-edit-sheet", failed: SheetLoadFailed },
);

export function failedReplyParents(key: string): { key: string; ids: ReadonlySet<string> } {
  return { key, ids: new Set() };
}

export function ProfileView({
  username,
  cardCount: serverCardCount = null,
  invited = null,
}: {
  username?: string;
  /** Invites that count, read on the server. Null when this viewer may not see them. The line shows from 1 up. */
  invited?: ServerInvitedCount | null;
  /** Read on the server, so Cards never shows 0 while the lists load. */
  cardCount?: ServerCardCount | null;
}) {
  const router = useRouter();
  const pathname = usePathname() || "/";
  const social = useSocial();
  const { cards, reload, ready: cardsReady } = useCollection();
  const {
    ready,
    mode,
    user,
    posts,
    reposts,
    profiles,
    refresh,
    blockedIds,
    safetyAccounts,
    applySafetyChange,
    rememberPosts,
    removedPostIds,
    repliesBy,
    loadRepliesBy,
  } = social;

  const profile = username ? social.profileByUsername(username) : user;
  // Someone the snapshot didn't bring is read by handle before "not found".
  const profileRead = useProfiles(username && !profile ? { usernames: [username] } : null);
  const counts = useFollowCounts(profile?.id ?? null);
  const isOwn = Boolean(profile && user && profile.id === user.id);
  const searchParams = useSearchParams();
  const [editing, setEditing] = useState(false);
  const [openedEdit, setOpenedEdit] = useState(false);
  const [tab, setTab] = useState<ProfileTab>(() => profileTabFromQuery(searchParams.get("tab")));
  const [pinnedExtra, setPinnedExtra] = useState<Post | null>(null);
  const [replyParents, setReplyParents] = useState<{ key: string; ids: ReadonlySet<string> } | null>(
    null,
  );
  const pagedPosts = usePagedTimeline({
    enabled: mode === "supabase" && Boolean(profile?.id),
    scope: "profile",
    profileId: profile?.id,
    viewerId: user?.id ?? null,
    refreshKey: 0,
    rememberPosts,
  });

  // The carousel's cards: public only, the same list the grid at /u/<handle>/cards shows.
  const { collection, loaded: cardsLoaded, fromView: cardsFromView, reload: reloadCards } = useProfileCards(profile);
  const collectionIds = useMemo(() => collection.map((card) => card.id), [collection]);
  const { values: cardValues, loading: valuesLoading } = useCardValues(collectionIds);
  // Most valuable first, then newest: the order of /u/<handle>/collection.
  const spotlight = useMemo(() => sortSpotlightCards(collection, cardValues), [collection, cardValues]);
  // Old links to the Cards tab open the full grid.
  const cardsRedirect = profileCardsRedirect(searchParams.get("tab"), username ?? user?.username);
  useEffect(() => {
    if (cardsRedirect) router.replace(cardsRedirect);
  }, [cardsRedirect, router]);
  useEffect(() => {
    if (isOwn) return afterFirstIdle(ProfileEditSheet.warm);
  }, [isOwn]);
  const editFromLink = searchParams.get("edit") === "1" && isOwn;
  if (editFromLink && !openedEdit) {
    setOpenedEdit(true);
    setEditing(true);
  }

  const pinTarget =
    profile?.pinnedPostId && !removedPostIds.has(profile.pinnedPostId) ? profile.pinnedPostId : null;
  const pinInMemory = Boolean(
    pinTarget &&
      (posts.some((post) => post.id === pinTarget) ||
        pagedPosts.posts.some((post) => post.id === pinTarget) ||
        pagedPosts.items.some((item) => item.post.id === pinTarget)),
  );

  const replyAuthorId = profile?.id ?? "";
  // Hosted: this person's replies are read for their profile, not site-wide.
  const [repliesRead, setRepliesRead] = useState<string | null>(null);
  /** This person's replies didn't load: with none on screen, that is Try again, not "hasn't replied yet". */
  const [repliesFailed, setRepliesFailed] = useState<string | null>(null);
  const [repliesAttempt, setRepliesAttempt] = useState(0);
  useEffect(() => {
    if (mode !== "supabase" || !replyAuthorId) return;
    let cancelled = false;
    loadRepliesBy(replyAuthorId)
      .then(() => {
        if (!cancelled) setRepliesFailed(null);
      })
      .catch(() => {
        if (!cancelled) setRepliesFailed(replyAuthorId);
      })
      .finally(() => {
        if (!cancelled) setRepliesRead(replyAuthorId);
      });
    return () => {
      cancelled = true;
    };
  }, [loadRepliesBy, mode, replyAuthorId, repliesAttempt]);
  const loadedReplies = replyAuthorId ? repliesBy(replyAuthorId) : [];
  const replyParentKey = loadedReplies.map((reply) => `${reply.id}:${reply.postId}`).join("|");
  const replyParentsReady =
    mode !== "supabase" ||
    (repliesRead === replyAuthorId && (loadedReplies.length === 0 || replyParents?.key === replyParentKey));
  const replies = replyParentsReady
    ? mode === "supabase" && replyParents
      ? loadedReplies.filter((reply) => replyParents.ids.has(reply.postId))
      : loadedReplies
    : [];

  useEffect(() => {
    if (mode !== "supabase" || !replyAuthorId || !replyParentKey) return;
    const ids = replyParentKey.split("|").map((part) => part.slice(part.indexOf(":") + 1));
    let cancelled = false;
    void loadSupabaseBrowser().then((supabase) => {
      if (!supabase || cancelled) return;
      void visibleReplyParentIds(supabase, ids).then((idsVisible) => {
        if (!cancelled) setReplyParents({ key: replyParentKey, ids: idsVisible });
      });
    }).catch(() => {
      // supabase-js failed to load: no parents visible, as on a read error, so Replies settles.
      if (!cancelled) setReplyParents(failedReplyParents(replyParentKey));
    });
    return () => {
      cancelled = true;
    };
  }, [mode, replyAuthorId, replyParentKey]);

  useEffect(() => {
    const ownerId = profile?.id;
    if (!pinTarget || pinInMemory || mode !== "supabase" || !ownerId) return;
    let cancelled = false;
    void loadSupabaseBrowser().then((supabase) => {
      if (!supabase || cancelled) return;
      void loadPostById(supabase, pinTarget, user?.id ?? null).then((result) => {
        if (cancelled) return;
        const loaded = result?.post;
        if (!loaded || loaded.authorId !== ownerId || loaded.hiddenAt) {
          setPinnedExtra(null);
          return;
        }
        setPinnedExtra(loaded);
        if (result) rememberPosts([loaded, ...result.relatedPosts], result.profiles);
      });
    }).catch(() => {
      // supabase-js failed to load: no pinned post from the server.
      if (!cancelled) setPinnedExtra(null);
    });
    return () => {
      cancelled = true;
    };
  }, [mode, pinInMemory, pinTarget, profile?.id, rememberPosts, user?.id]);

  // On its way to the grid: no flash of the Posts tab first.
  if (!ready || cardsRedirect) return <ProfileSkeleton />;

  if (!username && !user) {
    return (
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Profile</h1>
        <EmptyState
          title="Your profile"
          detail="Sign in to post, follow collectors, and share cards from your book."
        >
          <Link href={loginPath(pathname)} className={solidButton}>
            Log in
          </Link>
          <Link href={signupPath(pathname)} className={outlineButton}>
            Sign up
          </Link>
        </EmptyState>
      </div>
    );
  }

  const blockedProfile = username
    ? safetyAccounts.find(
        (person) =>
          person.id !== user?.id &&
          blockedIds.includes(person.id) &&
          person.username.toLowerCase() === username.toLowerCase(),
      )
    : undefined;

  if (blockedProfile) {
    return (
      <BlockedAccount
        username={blockedProfile.username}
        onUnblock={async () => {
          const result = await unblockAccount(blockedProfile.id);
          if (!result.ok) return result.error;
          applySafetyChange({ type: "unblock", userId: blockedProfile.id });
          await refresh();
          return null;
        }}
      />
    );
  }

  if (!profile && profileRead.failed) return <ReadRetry title="Couldn't load this profile" onRetry={profileRead.retry} />;
  if (!profile && !profileRead.ready) return <ProfileSkeleton />;
  if (!profile) {
    return <MissingProfile username={username ?? ""} mode={social.mode} />;
  }

  const blocked = new Set(blockedIds);
  const authors = new Map(profiles.map((person) => [person.id, person]));
  authors.set(profile.id, profile);
  addUnblockedProfiles(authors, pagedPosts.profiles, blocked);
  const postsById = new Map(posts.map((post) => [post.id, post]));
  const activity =
    mode === "supabase"
      ? presentPagedItems(pagedPosts.items, {
          removedPostIds,
          blockedIds: blocked,
          postsById,
          reposts,
          viewerId: user?.id ?? null,
        })
      : profileTimeline(posts, reposts, profiles, profile.id);
  const pinnedPost = (() => {
    if (!pinTarget) return null;
    const fromActivity = activity.find((item) => item.post.id === pinTarget)?.post;
    const known =
      fromActivity ??
      posts.find((post) => post.id === pinTarget) ??
      pagedPosts.posts.find((post) => post.id === pinTarget) ??
      (pinnedExtra?.id === pinTarget ? pinnedExtra : undefined);
    if (!known || known.authorId !== profile.id || known.hiddenAt) return null;
    return known;
  })();
  const remote = mode === "supabase";
  const cardCount = profileCardCount({
    own: isOwn,
    server:
      serverCardCount && serverCardCount.username.toLowerCase() === profile.username.toLowerCase()
        ? serverCardCount.count
        : null,
    publicLoaded: !remote || cardsFromView ? collection.length : null,
    ownTotal: cardsReady ? cards.length : null,
  });
  // The order needs the values, so the row waits for them: it never reshuffles under a thumb.
  const spotlightLoading = !cardsLoaded || (collection.length > 1 && valuesLoading && cardValues.size === 0);
  // Someone with no public cards gets no row, so no room is held for one.
  const spotlightHidden = !isOwn && !cardsLoaded && cardCount === 0;
  const shownActivity =
    tab === "media"
      ? profileMediaItems(activity, profile.id)
      : withPinnedFirst(activity, tab === "posts" ? pinnedPost : null, profile);
  const postsLoading = mode === "supabase" && pagedPosts.loading && shownActivity.length === 0;

  return (
    <>
    <PullToRefresh
      disabled={editing}
      onRefresh={async () => {
        reload();
        reloadCards();
        // The posts list stays on screen while the newest page loads over it.
        await Promise.all([refresh(), pagedPosts.refresh()]);
      }}
      className="-mx-4 -mt-5"
    >
    <div inert={editing ? true : undefined} className="min-w-0 overflow-x-hidden">
      {/* Short on purpose: on an 844px-tall phone the whole centered card of the carousel clears the tab bar. */}
      <div data-profile-banner="" className="relative h-28 overflow-hidden bg-zinc-200 dark:bg-zinc-800">
        {!isOwn ? (
          <button
            type="button"
            onClick={() => goBack({ push: () => router.push("/") })}
            aria-label="Back"
            className="tap absolute top-1 left-1 z-[1] grid h-11 w-11 place-items-center rounded-full focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none"
          >
            <span className="grid h-9 w-9 place-items-center rounded-full bg-zinc-950/60 text-white">
              <ArrowLeft className="h-5 w-5" />
            </span>
          </button>
        ) : null}
        {profile.coverDataUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={profile.coverDataUrl} alt="" className="h-full w-full object-cover" />
        ) : (
          <div
            className="h-full w-full"
            style={{
              background: `linear-gradient(115deg, ${profile.accent}, #18181b 72%)`,
            }}
          />
        )}
      </div>
      <div className="px-4">
        <div className="flex items-end justify-between big:flex-col big:items-start big:gap-3">
          <Avatar
            name={profile.displayName}
            image={profile.avatarDataUrl}
            accent={profile.accent}
            className="-mt-14 h-24 w-24 shrink-0 text-xl ring-4 ring-[var(--background)]"
          />
          <div className="mb-1 flex max-w-[17rem] flex-wrap items-center justify-end gap-2 big:max-w-full big:justify-start">
            {isOwn ? (
              // Your own profile: Share profile and the "Share my collection" actions, in one sheet.
              <ProfileShareButton
                username={profile.username}
                path={userHref(profile.username)}
                title={`${profile.displayName} (@${profile.username})`}
                label={`Share ${profile.displayName}`}
              />
            ) : (
              <ShareIconButton
                path={userHref(profile.username)}
                title={`${profile.displayName} (@${profile.username})`}
                label={`Share ${profile.displayName}`}
              />
            )}
            {isOwn ? (
              <>
                <InviteButton username={profile.username} className={outlineButton} />
                <button type="button" onPointerDown={ProfileEditSheet.warm} onClick={() => setEditing(true)} className={outlineButton}>
                  Edit profile
                </button>
              </>
            ) : (
              <>
                <SafetyMenu
                  targetType="user"
                  targetId={profile.id}
                  reportedUserId={profile.id}
                  username={profile.username}
                />
                <Link
                  href={user ? userHref(profile.username, "messages") : signupPath(pathname)}
                  className={outlineButton}
                >
                  Message
                </Link>
                <FollowButton userId={profile.id} />
              </>
            )}
          </div>
        </div>
        <h1 className="mt-3 text-[1.375rem] leading-7 font-semibold tracking-tight break-words">
          {profile.displayName}
          <TeamBadge username={profile.username} size="md" className="ml-1.5 align-[-3px]" />
        </h1>
        <p className="text-15 leading-5 font-medium text-zinc-500">@{profile.username}</p>
        {profile.bio ? (
          <p className="mt-2.5 text-15 leading-[1.4] break-words text-zinc-800 dark:text-zinc-200">
            {profile.bio}
          </p>
        ) : null}
        <div className="mt-2 flex flex-wrap items-center gap-x-1 text-sm">
          <Link
            href={profileCardsPath(profile.username)}
            className="inline-flex min-h-11 items-center gap-1 rounded-md pr-1 hover:underline"
          >
            {cardCount == null ? (
              <span
                className="inline-block h-4 w-5 skeleton-shimmer rounded"
                aria-hidden
              />
            ) : (
              <span className="font-semibold tabular-nums">{cardCount}</span>
            )}
            <span className="text-zinc-500">{cardCount === 1 ? "Card" : "Cards"}</span>
          </Link>
          <span aria-hidden className="text-zinc-400 dark:text-zinc-600">
            ·
          </span>
          <CountLink
            href={`${username ? userHref(profile.username) : "/profile"}/followers`}
            count={counts.followers}
            label="Followers"
          />
          <span aria-hidden className="text-zinc-400 dark:text-zinc-600">
            ·
          </span>
          <CountLink
            href={`${username ? userHref(profile.username) : "/profile"}/following`}
            count={counts.following}
            label="Following"
          />
        </div>
        <TrustLine userId={profile.id} username={profile.username} />
        <InvitedLine
          count={invited && invited.username.toLowerCase() === profile.username.toLowerCase() ? invited.count : null}
        />
      </div>

      {spotlightHidden ? null : (
        <ProfileSpotlight
          cards={spotlight}
          loading={spotlightLoading}
          own={isOwn}
          username={profile.username}
          displayName={profile.displayName}
          values={cardValues}
        />
      )}

      <div
        role="tablist"
        aria-label="Profile"
        className="relative mt-3 grid min-w-0 grid-cols-3 overflow-x-hidden border-b border-zinc-200 text-13 min-[400px]:text-15 big:text-[19px] dark:border-white/10"
      >
        {PROFILE_TAB_LABELS.map((item) => (
          <ProfileTab
            key={item.id}
            active={tab === item.id}
            onClick={() => setTab(item.id)}
          >
            {item.label}
          </ProfileTab>
        ))}
        {/* One underline that slides between tabs, so a switch never flashes. */}
        <span
          data-profile-underline=""
          aria-hidden="true"
          className="pointer-events-none absolute bottom-0 left-0 flex h-1 w-1/3 justify-center transition-transform duration-[180ms] ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform motion-reduce:transition-none"
          style={{ transform: `translateX(${Math.max(0, PROFILE_TAB_LABELS.findIndex((item) => item.id === tab)) * 100}%)` }}
        >
          <span className="block h-full w-8 max-w-[70%] rounded-full bg-zinc-900 dark:bg-zinc-100" />
        </span>
      </div>

      {/* Keeps its height while a tab swaps in, so the page never jumps. */}
      <div data-profile-panel="" className="min-h-[40dvh]">
      {tab === "replies" ? (
        !replyParentsReady ? (
          <LoadingRows />
        ) : replies.length === 0 && repliesFailed === replyAuthorId ? (
          <ReadRetry title="Couldn't load replies" compact onRetry={() => setRepliesAttempt((attempt) => attempt + 1)} />
        ) : replies.length === 0 ? (
          <EmptyState
            icon={<MessageCircle className="h-5 w-5" />}
            title="No replies yet"
            detail={
              isOwn ? "Replies you post will show up here." : "This collector hasn't replied yet."
            }
          />
        ) : (
          <div className="min-w-0">
            {replies.map((reply) => (
              <article
                key={reply.id}
                className="min-w-0 border-b border-zinc-200 px-4 py-3 dark:border-white/10"
              >
                <p className="text-13 font-medium text-zinc-500">Reply</p>
                {reply.body.trim() ? (
                  <p className="mt-1 text-15 leading-5 break-words whitespace-pre-wrap">
                    <MentionText text={reply.body} />
                  </p>
                ) : null}
                <ReplyPhotos images={reply.images} />
                <Link
                  href={`/posts/${reply.postId}`}
                  className="mt-1 inline-block text-13 font-medium text-violet-700 decoration-violet-700/70 dark:text-violet-300 dark:decoration-violet-300/80 hover:underline"
                >
                  View post
                </Link>
              </article>
            ))}
          </div>
        )
      ) : postsLoading ? (
        <LoadingRows count={3} />
      ) : pagedPosts.error && shownActivity.length === 0 ? (
        <p className="px-4 py-8 text-center text-sm text-rose-600 dark:text-rose-400">
          {pagedPosts.error}
        </p>
      ) : shownActivity.length === 0 ? (
        <>
          <EmptyState
            icon={<MessageCircle className="h-5 w-5" />}
            title={tab === "media" ? "No photos yet" : "No posts yet"}
            detail={
              tab === "media"
                ? isOwn
                  ? "Posts with photos will show up here."
                  : "This collector hasn't posted a photo yet."
                : isOwn
                  ? "Share a pickup, a comp, or what you're holding."
                  : "This collector hasn't posted yet."
            }
          >
            {isOwn && tab === "posts" ? (
              <Link href="/compose" className={solidButton}>
                Post something
              </Link>
            ) : null}
          </EmptyState>
          {mode === "supabase" && tab === "media" ? (
            <LoadMore
              hasMore={pagedPosts.hasMore}
              loading={pagedPosts.loadingMore}
              failed={Boolean(pagedPosts.error)}
              onLoadMore={pagedPosts.loadMore}
            />
          ) : null}
        </>
      ) : (
        <>
          {shownActivity.map((item) => {
            const author = authors.get(item.post.authorId);
            if (!author) return null;
            return (
              <FeedItem key={item.key} itemKey={`profile:${item.key}`} delay={null}>
                <Tweet
                  post={item.post}
                  author={author}
                  pinned={item.key.startsWith("pinned:")}
                  repostedBy={item.repostedBy}
                  extraPosts={pagedPosts.relatedPosts}
                  extraProfiles={pagedPosts.profiles}
                />
              </FeedItem>
            );
          })}
          {mode === "supabase" ? (
            <LoadMore
              hasMore={pagedPosts.hasMore}
              loading={pagedPosts.loadingMore}
              failed={Boolean(pagedPosts.error)}
              onLoadMore={pagedPosts.loadMore}
            />
          ) : null}
          {pagedPosts.error ? (
            <p className="px-4 py-3 text-center text-sm text-rose-600 dark:text-rose-400">
              {pagedPosts.error}
            </p>
          ) : null}
        </>
      )}
      </div>
    </div>
    </PullToRefresh>
    {editing && isOwn ? (
      <ProfileEditSheet
        profile={profile}
        onClose={() => setEditing(false)}
        onSaved={(nextUsername) => {
          setEditing(false);
          if (username && normalizeUsername(username) !== nextUsername) {
            router.replace(userHref(nextUsername));
          }
        }}
      />
    ) : null}
    </>
  );
}

function CountLink({ href, count, label }: { href: string; count: number | null; label: string }) {
  return (
    <Link href={href} className="inline-flex min-h-11 items-center gap-1 rounded-md px-1 hover:underline">
      {count == null ? (
        <span
          className="inline-block h-4 w-5 skeleton-shimmer rounded"
          aria-hidden
        />
      ) : (
        <span className="font-semibold tabular-nums">{count}</span>
      )}
      <span className="text-zinc-500">{label}</span>
    </Link>
  );
}

function BlockedAccount({
  username,
  onUnblock,
}: {
  username: string;
  onUnblock: () => Promise<string | null>;
}) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  return (
    <EmptyState title={`You've blocked @${username}`} detail="You can't interact with this account.">
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          void onUnblock().then((message) => {
            setBusy(false);
            setError(message);
          });
        }}
        className={outlineButton}
      >
        Unblock
      </button>
      {error ? <p className="text-sm text-rose-600">{error}</p> : null}
    </EmptyState>
  );
}

function MissingProfile({
  username,
  mode,
}: {
  username: string;
  mode: "local" | "supabase";
}) {
  const [state, setState] = useState<"loading" | "missing" | "unavailable">("loading");

  useEffect(() => {
    let cancelled = false;
    if (mode !== "supabase") {
      setState("missing");
      return;
    }
    void (async () => {
      const supabase = await loadSupabaseBrowser();
      if (cancelled) return;
      if (!supabase) {
        setState("missing");
        return;
      }
      const { data } = await supabase
        .from("profiles")
        .select("id")
        .ilike("username", ilikeExact(username))
        .maybeSingle();
      if (cancelled) return;
      if (!data?.id) {
        setState("missing");
        return;
      }
      const { data: sessionData } = await supabase.auth.getSession();
      const me = sessionData.session?.user.id;
      if (!me || data.id === me) {
        setState("missing");
        return;
      }
      const interact = await supabase.rpc("can_interact", { other: data.id as string });
      if (cancelled) return;
      setState(interact.data === false ? "unavailable" : "missing");
    })().catch(() => {
      // A failed load or read must not leave the skeleton up for good.
      if (!cancelled) setState("missing");
    });
    return () => {
      cancelled = true;
    };
  }, [mode, username]);

  if (state === "loading") return <ProfileSkeleton />;
  if (state === "unavailable") {
    return (
      <EmptyState title="This account isn't available" detail="You can't interact with this account.">
        <Link href="/" className="text-sm font-semibold">
          Back to Home
        </Link>
      </EmptyState>
    );
  }
  return (
    <EmptyState
      title={`No collector named @${username}`}
      detail={
        mode === "supabase"
          ? "That profile isn't on Slabhold."
          : "That profile isn't on this device."
      }
    >
      <Link href="/" className="text-sm font-semibold">
        Back to Home
      </Link>
    </EmptyState>
  );
}

function ProfileTab({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: string;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={`tap-fade relative min-w-0 truncate px-1 py-3.5 font-medium ${active ? "font-semibold" : "text-zinc-500"}`}
    >
      {children}
    </button>
  );
}
