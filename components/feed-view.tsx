"use client";

import { scrollBehavior } from "@/lib/ui/scroll-behavior";
import Link from "next/link";
import { ReadRetry } from "@/components/read-retry";
import { usePathname, useRouter } from "next/navigation";
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Compass, ImagePlus, Plus } from "lucide-react";
import { Avatar } from "@/components/avatar";
import { LazyMentionTextarea } from "@/components/mention-textarea-lazy";
import { CharacterRing } from "@/components/character-ring";
import { solidButton } from "@/components/button-styles";
import { useCollection } from "@/components/collection-provider";
import { AddToHomeTip } from "@/components/add-to-home-tip";
import { AttachCardField } from "@/components/attach-card-field";
import { FirstScanBanner } from "@/components/home/first-scan-banner";
import { HomeBrowse } from "@/components/home/home-browse";
import { HomeInviteRow } from "@/components/invite/invite-moment";
import { homeInviteEligible } from "@/lib/invites/moments";
import { GetStartedCard, useGetStartedDismissed, useRememberNewUser } from "@/components/get-started";
import { useOnboardingBusy } from "@/components/onboarding/use-onboarding";
import { useSocial } from "@/components/social-provider";
import { LoadMore } from "@/components/load-more";
import { PullToRefresh } from "@/components/pull-to-refresh";
import { usePagedTimeline } from "@/components/use-paged-timeline";
import { useReturnRecheck } from "@/components/use-return-recheck";
import { EmptyState, PostSkeletonList, TimelineSkeleton } from "@/components/status";
import { CollectorSuggestions, FollowingEmpty, WhoToFollowCard } from "@/components/collector-suggestions";
import {
  FeedItem,
  LaneTabs,
  NewPostsPill,
  useEntranceDelays,
  useLaneScroll,
  useNewPostsAbove,
  type HomeLane,
} from "@/components/timeline-ui";
import { TrendingNow } from "@/components/trending-now";
import { loadTrendingPublic } from "@/lib/social/trending";
import { shouldShowFirstCardWelcome } from "@/lib/collection/welcome";
import { Tweet } from "@/components/tweet";
import { loginPath, signupPath } from "@/lib/auth/safe-next";
import { takeCompose } from "@/lib/compose-handoff";
import { loadSupabaseBrowser } from "@/lib/supabase/browser-lazy";
import { ComposePhotoDrafts } from "@/components/compose-photo-drafts";
import { GifPicker } from "@/components/gif-picker";
import { GifDraft } from "@/components/post-gif";
import { VideoDraftTile } from "@/components/post-video";
import { useVideoDraft } from "@/components/use-video-draft";
import { libraryAccept, planMediaPick, postsSupportVideo } from "@/lib/social/videos";
import { composeDraftKey, keepComposeDraft, threadDraftFromHome } from "@/lib/social/compose-draft";
import { inlinePollButton, startPollInComposer } from "@/lib/social/inline-poll";
import { InlinePollButton } from "@/components/inline-poll-button";
import type { PostGif } from "@/lib/social/gifs";
import { postsSupportGifsAndThreads } from "@/lib/social/threads";
import { PhotoFileInputs } from "@/components/photo-file-inputs";
import { usePostPhotos } from "@/components/use-post-photos";
import { PHOTO_ACCEPT, PHOTO_HEIC_ERROR, readPhotoFile } from "@/lib/photos";
import {
  POST_PHOTO_LIMIT_ERROR,
  POST_PHOTO_SINGLE_ERROR,
  photoAttachFull,
  photoAttachHint,
  postPhotoLimit,
  postsSupportMultipleImages,
} from "@/lib/social/post-photos";
import {
  checklistBlocksAddToHomeTip,
  checklistState,
  defaultHomeTab,
  newUserOnFullSnapshot,
  profileStepDone,
} from "@/lib/social/get-started";
import { toPublicAttachment } from "@/lib/social/card-posts";
import { followingAuthorIds, homeHead, showsNewPosts } from "@/lib/social/feed-page";
import { AT_TOP_PX, TIMELINE_MEMORY_MS } from "@/lib/social/feed-refresh";
import { getStartedHintScript, type HomeSeed } from "@/lib/social/home-seed";
import { presentFollowingFeed, presentForYouFeed } from "@/lib/social/for-you-display";
import { addUnblockedProfiles, presentPagedItems } from "@/lib/social/paged-items";
import { followedAccountIds, publicTimeline } from "@/lib/social/timeline";
import {
  effectiveFollowCount,
  firstRunEligible,
  firstRunPeople,
  firstRunState,
} from "@/lib/social/first-run";
import { officialUpdatesUserId } from "@/lib/social/official-updates";
import { isOverLimit } from "@/lib/ui/compose-limit";
import { useProgressiveRows } from "@/lib/ui/use-progressive-rows";
import { SUGGESTION_RAIL_SIZE, inlineSuggestionPool, whoToFollowAfter } from "@/lib/ui/timeline";
import { POST_LIMIT, type PublicCard } from "@/lib/social/types";
import { haptic } from "@/lib/ios/haptics";

function readComposerPhoto(file: File) {
  return readPhotoFile(file, 960);
}

/**
 * Strict mode calls a state initializer twice. The first call consumes the
 * saved photo, and the second call has to see that same photo.
 */
let heldComposePrefill: string | null = null;

function takeComposePrefill(): string | null {
  try {
    const saved = takeCompose();
    if (saved) heldComposePrefill = saved;
    return saved ?? heldComposePrefill;
  } catch {
    return heldComposePrefill;
  }
}

/** Posts on a phone's first screen. Their photos load at once; the rest load as they scroll in. */
const FIRST_SCREEN_POSTS = 2;

/** Rows the server draws for Home's first screen, a little past a tall phone. */
const SEEDED_ENTRIES = 8;

/** The Home tab you were on, so coming Back from a post keeps it. */
let rememberedLane: { userId: string; lane: HomeLane } | null = null;

export function FeedView({
  seed = null,
}: {
  /** Home's first page, read on the server for this request. */
  seed?: HomeSeed | null;
} = {}) {
  const router = useRouter();
  const pathname = usePathname() || "/";
  const {
    ready,
    hasFullSnapshot,
    user,
    feed: followedFeed,
    posts,
    homePosts,
    homeReposts,
    reposts,
    follows,
    suggestions,
    suggestionsReady,
    profiles,
    followingCount,
    refresh,
    mode,
    postCardValuesMessage,
    rereadPostCardValues,
    rememberPosts,
    removedPostIds,
    blockedIds,
    mutedIds,
  } = useSocial();
  const { cards, ready: cardsReady, syncError } = useCollection();
  const { dismissed, dismiss } = useGetStartedDismissed(user?.id ?? null);
  // First-run setup, "You're in" and the tour come first. Older prompts wait.
  const onboardingBusy = useOnboardingBusy();
  // Chosen follows only: the signup auto-follow of the updates account (and
  // @slabhold) doesn't count, or a real new collector is never "new".
  const following = user ? effectiveFollowCount(followedAccountIds(follows, user.id)) : 0;
  // Drawn from the server's first screen until the full snapshot is in.
  const seededScreen = Boolean(seed) && !hasFullSnapshot;
  // Drawn into the server HTML, where getStartedHintScript ran before paint.
  // A seed the browser read itself goes by this device's checklist instead.
  const serverScreen = seededScreen && seed?.source !== "client";
  // Until the collection loads, the card count the server read stands in.
  const cardCount = cardsReady || !seed ? cards.length : seed.cardCount;
  const cardsKnown = cardsReady || Boolean(seed);
  const countsReady = Boolean(user) && ready && cardsKnown && !syncError;
  const wasNewOnLoad = newUserOnFullSnapshot({
    fullSnapshot: countsReady && (mode !== "supabase" || hasFullSnapshot),
    followingCount: following,
    cardCount,
  });
  const wasNewUser = useRememberNewUser(user?.id ?? null, wasNewOnLoad);
  const profileDone = profileStepDone({
    avatarDataUrl: user?.avatarDataUrl,
    bio: user?.bio,
  });
  const recentChecklist = checklistState({
    cardCount,
    followingCount: following,
    profileDone,
    dismissed,
    ready: countsReady,
    createdAt: user?.createdAt ?? null,
    wasNewUser,
  });
  // First run: also anyone with no cards and no chosen follows, at any age.
  const firstRun = firstRunEligible({
    ready: countsReady,
    dismissed,
    cardCount,
    effectiveFollows: following,
    profileDone,
    checklistVisible: recentChecklist.visible,
  });
  // A card on screen this visit stays up until dismissed, through its "You're set" moment.
  const [sawFirstRun, setSawFirstRun] = useState(false);
  const checklist = firstRunState(recentChecklist, { eligible: firstRun, hold: sawFirstRun && !dismissed && countsReady });
  if (!sawFirstRun && !serverScreen && checklist.visible && !checklist.complete) setSawFirstRun(true);
  // The server's Get started (zeroNow folded in by loadHomeSeed): what
  // localStorage says (dismissed, not new) is applied before the first paint
  // by getStartedHintScript.
  const started = serverScreen && seed ? seed.getStarted : checklist;
  const showAddToHome =
    Boolean(user) &&
    !onboardingBusy &&
    !checklistBlocksAddToHomeTip({
      visible: started.visible,
      complete: started.complete,
      dismissed,
      wasNewUser,
      createdAt: user?.createdAt ?? null,
    });
  // No cards yet: cards to browse right away, and from a later visit one small
  // scan banner (at most twice). Never a popup, and nothing once a card is in.
  const showWelcome =
    Boolean(user) &&
    !onboardingBusy &&
    shouldShowFirstCardWelcome({
      cardCount,
      ready: cardsKnown,
      syncError,
    });
  useEffect(() => {
    if (!seededScreen) delete document.documentElement.dataset.getStartedHidden;
  }, [seededScreen]);
  const [lane, setLaneState] = useState<HomeLane>(() =>
    user && rememberedLane?.userId === user.id ? rememberedLane.lane : (seed?.lane ?? "foryou"),
  );
  const setLane = useCallback(
    (next: HomeLane) => {
      setLaneState(next);
      if (user) rememberedLane = { userId: user.id, lane: next };
    },
    [user],
  );
  const laneStartRef = useRef<HTMLDivElement>(null);
  const laneTop = useCallback(() => {
    const start = laneStartRef.current;
    if (!start) return 0;
    const tabs = start.nextElementSibling;
    const stick = tabs ? parseFloat(getComputedStyle(tabs).top) || 0 : 0;
    return start.getBoundingClientRect().top + window.scrollY - stick;
  }, []);
  const switchLane = useLaneScroll(lane, setLane, laneTop);
  const [refreshKey, setRefreshKey] = useState(0);
  /** Bumps after a soft refresh, so the "New posts" check starts from what is now shown. */
  const [headKey, setHeadKey] = useState(0);
  /** The lane a return check found newer posts for. */
  const [returnNewer, setReturnNewer] = useState<HomeLane | null>(null);
  /** Bumps on every refresh, so a return check that resolves after one is ignored. */
  const refreshGenRef = useRef(0);
  const headEpoch = `${refreshKey}.${headKey}`;
  const [capturedHead, setCapturedHead] = useState<{ key: string; head: ReturnType<typeof homeHead> } | null>(
    null,
  );
  const followingIds = useMemo(
    () => (user ? followingAuthorIds(follows, user.id) : []),
    [follows, user],
  );
  const head = homeHead(homePosts, homeReposts);
  const paging = mode === "supabase" && ready;
  const forYouPage = usePagedTimeline({
    enabled: paging,
    scope: "public",
    viewerId: user?.id ?? null,
    refreshKey,
    blockedIds,
    mutedIds,
    rememberPosts,
    initial: seed?.lane === "foryou" ? seed.page : null,
    keepStale: true,
  });
  const followingPage = usePagedTimeline({
    enabled: paging && Boolean(user),
    scope: "following",
    authorIds: followingIds,
    viewerId: user?.id ?? null,
    refreshKey,
    blockedIds,
    mutedIds,
    rememberPosts,
    initial: seed?.lane === "following" ? seed.page : null,
    keepStale: true,
  });
  // The seeded first screen has no site-wide head yet. "New posts" starts from the full snapshot.
  if (paging && hasFullSnapshot && !forYouPage.loading && (capturedHead === null || capturedHead.key !== headEpoch)) {
    setCapturedHead({ key: headEpoch, head });
  }
  const refreshForYou = forYouPage.refresh;
  const refreshFollowing = followingPage.refresh;
  /** Pull to refresh and the pill: newest posts land on top of the list already shown. */
  const refreshFeeds = useCallback(async () => {
    refreshGenRef.current += 1;
    setReturnNewer(null);
    await Promise.all([refresh(), refreshForYou(), refreshFollowing()]);
    setHeadKey((key) => key + 1);
  }, [refresh, refreshFollowing, refreshForYou]);
  const hasNewPosts =
    paging &&
    capturedHead !== null &&
    capturedHead.key === headEpoch &&
    !forYouPage.loading &&
    showsNewPosts(capturedHead.head, head, user?.id ?? null, removedPostIds);
  const activePage = lane === "following" ? followingPage : forYouPage;
  // Back on Home: quietly ask whether newer posts are in. A yes shows the
  // "New posts" pill. The list and the scroll spot stay as they are.
  const checkActiveNewer = activePage.checkNewer;
  // Posts from before a longer gap draw at once. Their prices don't: ones that
  // old show as loading, from the first frame, until they are read again.
  const drawnFromMemory = activePage.fromMemory;
  useLayoutEffect(() => {
    if (drawnFromMemory) rereadPostCardValues(TIMELINE_MEMORY_MS);
  }, [drawnFromMemory, rereadPostCardValues]);
  /** The lanes this mount drew from old posts. Read again once, on arrival. */
  const staleLanes = useRef({ foryou: forYouPage.stale, following: followingPage.stale });
  const onReturn = useCallback(() => {
    rereadPostCardValues(TIMELINE_MEMORY_MS);
    // At the top of old posts: the newest land on top of them, as on pull to
    // refresh. Further down the list the pill offers them, so nothing moves.
    const { foryou, following: followed } = staleLanes.current;
    staleLanes.current = { foryou: false, following: false };
    if ((lane === "following" ? followed : foryou) && window.scrollY <= AT_TOP_PX) {
      if (foryou) void refreshForYou();
      if (followed) void refreshFollowing();
      return;
    }
    const checkedLane = lane;
    const gen = refreshGenRef.current;
    void checkActiveNewer()
      .then((newer) => {
        if (newer && refreshGenRef.current === gen) setReturnNewer(checkedLane);
      })
      .catch(() => {});
  }, [checkActiveNewer, lane, refreshFollowing, refreshForYou, rereadPostCardValues]);
  useReturnRecheck({
    enabled: paging && !activePage.loading,
    fromMemory: activePage.fromMemory,
    onReturn,
  });
  const showNewPosts = hasNewPosts || returnNewer === lane;
  // Back from a post: the tab you were reading counts as already picked.
  const pickedFor = useRef<string | null>(rememberedLane?.userId ?? null);
  // The order first shown sticks, so following someone doesn't reshuffle the rail.
  const [suggestionIds, setSuggestionIds] = useState<string[] | null>(null);
  // The rail as first drawn, so the seeded rail holds while the provider asks again.
  const [shownSuggestions, setShownSuggestions] = useState<Map<string, (typeof suggestions)[number]> | null>(null);
  if (ready && suggestionsReady && user && suggestionIds === null && suggestions.length > 0) {
    setSuggestionIds(suggestions.map((profile) => profile.id));
    setShownSuggestions(new Map(suggestions.map((profile) => [profile.id, profile])));
  }
  const suggestionById = new Map(suggestions.map((profile) => [profile.id, profile]));
  const rankedIds = suggestionIds ?? (suggestionsReady ? suggestions.map((profile) => profile.id) : []);
  const suggestionFor = (id: string) =>
    suggestionById.get(id) ??
    (suggestionsReady ? undefined : shownSuggestions?.get(id)) ??
    profiles.find((profile) => profile.id === id);
  const suggestionRail = rankedIds
    .slice(0, SUGGESTION_RAIL_SIZE)
    .map(suggestionFor)
    .filter((profile) => profile != null);
  // Inline "Who to follow" cards pick up after the rail, so nobody shows twice.
  const inlineSuggestions = user
    ? inlineSuggestionPool({
        ranked: [...new Set([...rankedIds, ...suggestions.map((profile) => profile.id)])]
          .map(suggestionFor)
          .filter((profile) => profile != null),
        railIds: suggestionRail.map((profile) => profile.id),
        viewerId: user.id,
        officialId: officialUpdatesUserId(),
        followingIds,
        blockedIds,
        mutedIds,
      })
    : [];
  // Get started's inline follow step: three real collectors from the same
  // ranked list, never @slabhold or the updates account.
  const firstRunPicks = started.visible
    ? firstRunPeople(
        rankedIds.map(suggestionFor).filter((profile) => profile != null),
        { viewerId: user?.id ?? null, blockedIds, mutedIds },
      )
    : [];
  const blocked = useMemo(() => new Set(blockedIds), [blockedIds]);
  const muted = useMemo(() => new Set(mutedIds), [mutedIds]);
  const postsById = useMemo(() => new Map(posts.map((post) => [post.id, post])), [posts]);
  const authors = new Map(profiles.map((profile) => [profile.id, profile]));
  addUnblockedProfiles(authors, activePage.profiles, blocked);
  const pageOptions = {
    removedPostIds,
    blockedIds: blocked,
    mutedIds: muted,
    postsById,
    reposts,
    viewerId: user?.id ?? null,
  };
  const clientEveryone = publicTimeline(homePosts, homeReposts, profiles);
  const everyone = paging ? presentPagedItems(forYouPage.items, pageOptions) : clientEveryone;
  const feed = paging ? presentPagedItems(followingPage.items, pageOptions) : followedFeed;
  const visible = !user ? (lane === "following" ? [] : everyone) : lane === "following" ? feed : everyone;
  const feedEntries =
    lane === "foryou"
      ? presentForYouFeed(visible)
      : presentFollowingFeed(visible);
  const activeLoading = paging && activePage.loading && feedEntries.length === 0;
  const followingEmpty =
    Boolean(user) &&
    lane === "following" &&
    !activeLoading &&
    !activePage.error &&
    feedEntries.length === 0;
  // The server-drawn first screen holds only what a phone shows. The rest of
  // the page joins below it a few rows per idle moment once the snapshot is
  // in, so no single commit has to lay out the whole page.
  const rowLimit = useProgressiveRows(feedEntries.length, {
    enabled: Boolean(seed),
    step: SEEDED_ENTRIES,
    hold: seededScreen,
  });
  const shownEntries = feedEntries.slice(0, rowLimit);
  const moreRows = rowLimit < feedEntries.length;
  const feedKeys = Array.from(feedEntries, (entry) => entry.item.key);
  const newAbove = useNewPostsAbove({ lane, keys: feedKeys });
  // Only posts that arrive after the feed is on screen fade in. A feed that
  // is already there on mount (Back from a post) shows at once.
  const entranceDelay = useEntranceDelays(feedKeys, true);

  useEffect(() => {
    if (!ready || !cardsReady || !user) return;
    if (pickedFor.current === user.id) return;
    pickedFor.current = user.id;
    setLaneState(
      defaultHomeTab({
        followingCount: followingCount(user.id),
        cardCount: cards.length,
      }),
    );
  }, [cards.length, cardsReady, followingCount, ready, user]);

  // Ask for the Trending ranking while the timeline is still loading, so the
  // rail knows its answer when it draws and doesn't hold space it won't use.
  useEffect(() => {
    if (lane === "foryou") void loadTrendingPublic("/api/trending-now").catch(() => {});
  }, [lane]);

  function openCollectors() {
    const section = document.getElementById("collectors-to-follow");
    if (section) {
      section.scrollIntoView({ behavior: scrollBehavior(), block: "start" });
      return;
    }
    router.push("/search");
  }

  if (!ready) {
    return (
      <PullToRefresh
        onRefresh={async () => {
          await refresh();
          setRefreshKey((key) => key + 1);
        }}
        className="-mx-4 -mt-5"
      >
        <TimelineSkeleton />
      </PullToRefresh>
    );
  }

  // The tabs sit outside the pull-to-refresh content, so a pull moves only the
  // feed and the header and tabs stay together. The wrapper spans the whole
  // feed, so the tabs stay stuck all the way down.
  return (
    <div className="-mx-4 -mt-5">
      {serverScreen && seed && started.visible ? (
        <script dangerouslySetInnerHTML={{ __html: getStartedHintScript(seed.viewer.id, seed.newNow, seed.zeroNow) }} />
      ) : null}
      {homeInviteEligible({
        ready: countsReady,
        signedIn: Boolean(user),
        following,
        // Get started already asks for follows; one card at a time.
        busy: onboardingBusy || started.visible,
      }) ? (
        <HomeInviteRow />
      ) : null}
      {user && started.visible && !onboardingBusy ? (
        <GetStartedCard
          state={started}
          followingCount={following}
          onDismiss={dismiss}
          onFollow={openCollectors}
          userId={user.id}
          people={firstRunPicks}
          live={!serverScreen}
        />
      ) : null}
      {showAddToHome && user ? <AddToHomeTip userId={user.id} /> : null}
      {showWelcome && user ? <FirstScanBanner userId={user.id} cardCount={cardCount} ready={cardsReady} /> : null}
      {showWelcome ? <HomeBrowse /> : null}
      {postCardValuesMessage ? (
        <p className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
          {postCardValuesMessage}
        </p>
      ) : null}

      <div ref={laneStartRef} aria-hidden="true" />
      <LaneTabs lane={lane} onChange={switchLane} />
      <PullToRefresh onRefresh={refreshFeeds}>
        {showNewPosts || newAbove.show ? (
          <NewPostsPill
            onClick={() => {
              if (showNewPosts) void refreshFeeds();
              newAbove.dismiss();
            }}
          />
        ) : null}

        {lane === "foryou" ? <TrendingNow /> : null}

        {user ? (
          <Composer onPosted={() => void refreshFeeds()} />
        ) : (
          <SignedOutBanner />
        )}

        {suggestionRail.length > 0 && !followingEmpty ? (
          <CollectorSuggestions profiles={suggestionRail} />
        ) : null}

        <div id="home-lane-panel" role="tabpanel" aria-labelledby={`lane-tab-${lane}`}>
          {activeLoading ? (
            <PostSkeletonList count={3} />
          ) : followingEmpty ? (
            <FollowingEmpty profiles={suggestionRail} />
          ) : activePage.error && feedEntries.length === 0 ? (
            <FeedLoadError onRetry={activePage.refresh} />
          ) : feedEntries.length === 0 && !showWelcome ? (
            <EmptyState
              icon={<Compass className="h-5 w-5" />}
              title="No posts yet"
              detail={
                lane === "following"
                  ? "Log in to see posts from people you follow."
                  : "When collectors post, they'll show up here."
              }
            >
              {user ? (
                <Link href="/compose" className={solidButton}>
                  Post something
                </Link>
              ) : (
                <Link href={loginPath(pathname)} className={solidButton}>
                  Log in
                </Link>
              )}
            </EmptyState>
          ) : (
            <>
              {shownEntries.map((entry, index) => {
                const whoToFollow = whoToFollowAfter(index, inlineSuggestions);
                const inline = whoToFollow.length ? <WhoToFollowCard profiles={whoToFollow} /> : null;
                const item = entry.item;
                const author = authors.get(item.post.authorId);
                if (!author) return inline ? <Fragment key={item.key}>{inline}</Fragment> : null;
                return (
                  <Fragment key={item.key}>
                    <FeedItem itemKey={item.key} delay={entranceDelay(item.key)}>
                      <Tweet
                        post={item.post}
                        author={author}
                        repostedBy={item.repostedBy}
                        extraPosts={activePage.relatedPosts}
                        extraProfiles={activePage.profiles}
                        firstScreen={index < FIRST_SCREEN_POSTS}
                      />
                    </FeedItem>
                    {inline}
                  </Fragment>
                );
              })}
              {paging && !seededScreen && !moreRows ? (
                <LoadMore
                  hasMore={activePage.hasMore}
                  loading={activePage.loadingMore}
                  failed={Boolean(activePage.error)}
                  onLoadMore={activePage.loadMore}
                />
              ) : null}
              {activePage.error ? (
                <p className="px-4 py-3 text-center text-sm text-rose-600 dark:text-rose-400">
                  {activePage.error}
                </p>
              ) : null}
            </>
          )}
        </div>
      </PullToRefresh>
    </div>
  );
}

/** An invite for signed-out readers, in brand purple. */
function SignedOutBanner() {
  const pathname = usePathname() || "/";
  return (
    <div className="border-b border-zinc-200/70 px-4 py-4 dark:border-white/[0.07]">
      <div className="relative overflow-hidden rounded-2xl bg-[#7C3AED] p-4 text-white">
        <p className="text-13 font-medium text-white/90">
          Join the collectors
        </p>
        <p className="mt-1 text-[1.1875rem] leading-6 font-semibold tracking-tight text-balance">
          Track your cards and see what collectors are posting.
        </p>
        <p className="mt-1.5 text-sm leading-5 text-white/80">
          Recent sold prices for your collection, plus pickups and pulls from the hobby.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Link
            href={signupPath(pathname)}
            className="inline-flex min-h-11 items-center rounded-full bg-white px-5 text-sm font-semibold text-[#5B21B6] transition-transform active:scale-95 motion-reduce:transform-none"
          >
            Sign up
          </Link>
          <Link
            href={loginPath(pathname)}
            className="inline-flex min-h-11 items-center rounded-full px-5 text-sm font-semibold text-white ring-1 ring-white/40 ring-inset hover:bg-white/10"
          >
            Log in
          </Link>
        </div>
      </div>
    </div>
  );
}

function Composer({ onPosted }: { onPosted?: () => void }) {
  const router = useRouter();
  const { createPost, user, mode } = useSocial();
  const { cards, ready: cardsReady, syncError } = useCollection();
  const libraryRef = useRef<HTMLInputElement>(null);
  const [body, setBody] = useState("");
  /** A post has photos or a GIF, not both. */
  const [gif, setGif] = useState<PostGif | null>(null);
  const [gifOpen, setGifOpen] = useState(false);
  /** GIFs and threads need their database columns. Until those are there, the buttons stay hidden. */
  const [extrasOn, setExtrasOn] = useState(mode !== "supabase");
  /** Videos need Supabase Storage and the posts.video column. */
  const [videoOn, setVideoOn] = useState(false);
  /** Polls need their tables. Until the database has them the button stays hidden. */
  const [pollsOn, setPollsOn] = useState(mode !== "supabase");
  const video = useVideoDraft(user?.id);
  const [composePhoto] = useState(() => takeComposePrefill());
  const {
    images,
    limit,
    photoError,
    readingPhoto,
    addFiles,
    removePhoto,
    replaceAll,
    setLimit,
  } = usePostPhotos(readComposerPhoto, composePhoto);
  const photosFull = photoAttachFull(images.length, limit);
  const photoCapHint = photoAttachHint(limit);

  useEffect(() => {
    heldComposePrefill = null;
  }, []);
  useEffect(() => {
    let cancelled = false;
    void loadSupabaseBrowser().then((supabase) => {
      if (!supabase || cancelled) return;
      void postsSupportMultipleImages(supabase).then((ok) => {
        if (!cancelled) setLimit(postPhotoLimit(ok));
      });
      void postsSupportGifsAndThreads(supabase).then((ok) => {
        if (!cancelled) setExtrasOn(ok);
      });
      void postsSupportVideo(supabase).then((ok) => {
        if (!cancelled) setVideoOn(ok);
      });
      // Its own small chunk, read after the box is up.
      void import("@/lib/social/poll-support")
        .then(({ postsSupportPolls }) => postsSupportPolls(supabase))
        .then((ok) => {
          if (!cancelled) setPollsOn(ok);
        })
        .catch(() => {});
    }).catch(() => {
      // supabase-js failed to load: the photo limit stays at its default.
    });
    return () => {
      cancelled = true;
    };
  }, [setLimit]);
  const [cardId, setCardId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const overLimit = isOverLimit(body, POST_LIMIT);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (overLimit) return;
    const selected = cards.find((card) => card.id === cardId);
    const card: PublicCard | null = selected ? toPublicAttachment(selected) : null;
    if (video.busy) return;
    setSending(true);
    const result = await createPost({
      body,
      imageDataUrl: images[0] ?? null,
      images,
      card,
      gif,
      video: video.draft.video,
    });
    setSending(false);
    if (result.error) {
      // A failed save deleted the uploaded video too: clear the tile so it's added again.
      if ("videoRemoved" in result && result.videoRemoved) video.remove();
      setError(result.error);
      return;
    }
    video.posted();
    clear();
    haptic("post");
    onPosted?.();
  }

  function clear() {
    setBody("");
    replaceAll([]);
    setGif(null);
    video.remove();
    setCardId("");
    setError(null);
  }

  /** A library pick: photos, or one video. Never both, and never with a GIF. */
  function pickFromLibrary(files: File[]) {
    const plan = planMediaPick(files, {
      photos: images.length,
      hasVideo: video.active,
      hasGif: Boolean(gif),
      videoAllowed: videoOn,
    });
    if (plan.kind === "none") return;
    if (plan.kind === "error") {
      video.setError(plan.message);
      return;
    }
    video.setError(null);
    if (plan.kind === "video") void video.pick(plan.file);
    else void addFiles(plan.files);
  }

  const hasDraft = body.trim().length > 0 || images.length > 0 || Boolean(gif) || video.active;

  /**
   * The plus button: what is written here becomes the first post of a thread,
   * and the full composer opens on the second. This box is cleared, so the
   * same words are never posted twice.
   */
  function continueAsThread() {
    if (!hasDraft || overLimit || readingPhoto) return;
    const key = composeDraftKey({ edit: null, quote: null, card: null });
    if (!key) return;
    keepComposeDraft(key, threadDraftFromHome({ body, images, cardId, gif }));
    clear();
    router.push("/compose");
  }

  /** The poll button: the text goes to /compose, which opens with the poll editor. This box is cleared. */
  function startPoll() {
    if (overLimit) return;
    startPollInComposer(body, (href) => router.push(href));
    clear();
  }

  // This box is never a quote, and a thread is written on /compose, so it is always one post.
  const pollButton = inlinePollButton({
    pollsOn,
    quoting: false,
    posts: 1,
    photos: images.length,
    gif: Boolean(gif),
    video: video.active,
    card: Boolean(cardId),
  });

  return (
    <form
      onSubmit={(e) => void submit(e)}
      className="hidden gap-3 border-b border-zinc-200/70 px-4 py-3 md:flex dark:border-white/[0.07]"
    >
      {user ? (
        <Avatar
          name={user.displayName}
          image={user.avatarDataUrl}
          accent={user.accent}
          className="h-10 w-10"
        />
      ) : null}
      <div className="min-w-0 flex-1">
        <LazyMentionTextarea
          value={body}
          onChange={setBody}
          maxLength={POST_LIMIT}
          rows={2}
          placeholder="What's happening?"
          className="w-full resize-none bg-transparent text-15 leading-5 outline-none placeholder:text-zinc-500"
        />
        <ComposePhotoDrafts images={images} onRemove={removePhoto} />
        {gif ? <GifDraft gif={gif} onRemove={() => setGif(null)} /> : null}
        <VideoDraftTile draft={video.draft} onRemove={video.remove} />
        {video.draft.error ? (
          <p role="alert" className="mt-2 text-sm text-rose-600 dark:text-rose-400">
            {video.draft.error}
          </p>
        ) : null}
        {readingPhoto ? <p className="mt-2 text-xs text-zinc-500">Reading photo…</p> : null}
        <div className="mt-2 flex flex-wrap items-center gap-1">
          <PhotoFileInputs
            libraryRef={libraryRef}
            libraryMultiple
            libraryAccept={libraryAccept(PHOTO_ACCEPT, videoOn)}
            onPick={() => undefined}
            onPickMany={pickFromLibrary}
          />
          <button
            type="button"
            disabled={photosFull || Boolean(gif) || video.active}
            aria-describedby={photosFull ? "feed-photo-cap" : undefined}
            onClick={() => libraryRef.current?.click()}
            className="inline-flex min-h-11 items-center gap-1 rounded-full px-2 text-sm text-zinc-500 hover:bg-zinc-100 disabled:opacity-40 dark:hover:bg-white/10"
          >
            <ImagePlus className="h-4 w-4" />
            {videoOn ? "Media" : "Photo"}
          </button>
          {extrasOn ? (
            <button
              type="button"
              aria-label="Add a GIF"
              disabled={Boolean(gif) || images.length > 0 || readingPhoto || video.active}
              onClick={() => {
                void GifPicker.preload().catch(() => {});
                setGifOpen(true);
              }}
              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full px-2 text-zinc-500 hover:bg-zinc-100 disabled:opacity-40 dark:hover:bg-white/10"
            >
              <span
                aria-hidden="true"
                className="rounded-[5px] border-[1.5px] border-current px-[3px] font-mono text-11 leading-[15px] font-semibold"
              >
                GIF
              </span>
            </button>
          ) : null}
          {photosFull ? (
            <span id="feed-photo-cap" className="text-xs text-zinc-500">
              {photoCapHint}
            </span>
          ) : null}
          {cardsReady && !syncError ? (
            <AttachCardField
              cards={cards}
              value={cardId}
              onChange={setCardId}
              selectClassName="max-w-[136px] rounded-full border border-zinc-200 bg-transparent px-2 py-1 text-xs text-zinc-600 dark:border-white/10 dark:text-zinc-300"
            />
          ) : (
            <select
              disabled
              value=""
              aria-label="Attach a card"
              className="max-w-[136px] rounded-full border border-zinc-200 bg-transparent px-2 py-1 text-xs text-zinc-600 dark:border-white/10 dark:text-zinc-300"
            >
              <option value="">Attach a card</option>
            </select>
          )}
          <InlinePollButton state={readingPhoto && pollButton === "on" ? "disabled" : pollButton} onStart={startPoll} />
          <span className="ml-auto flex min-h-11 items-center">
            <CharacterRing length={body.length} limit={POST_LIMIT} />
            <span className="sr-only" aria-live="polite">
              {body.length}/{POST_LIMIT}
            </span>
          </span>
          {extrasOn ? (
            <button
              type="button"
              aria-label="Add another post"
              disabled={!hasDraft || overLimit || readingPhoto || sending || video.active}
              onClick={continueAsThread}
              className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-[#7C3AED] transition-colors hover:bg-violet-500/10 disabled:opacity-40 dark:text-[#A78BFA]"
            >
              <Plus className="h-5 w-5" />
            </button>
          ) : null}
          <button type="submit" disabled={sending || readingPhoto || overLimit || video.busy} className={solidButton}>
            Post
          </button>
        </div>
        {gifOpen ? (
          <GifPicker
            onPick={(picked) => {
              setGif(picked);
              setGifOpen(false);
            }}
            onClose={() => setGifOpen(false)}
          />
        ) : null}
        {photoError ? (
          <p className="mt-2 text-xs text-rose-600 dark:text-rose-400" role="alert">
            {photoError}
            {photoError === PHOTO_HEIC_ERROR ||
            photoError === POST_PHOTO_LIMIT_ERROR ||
            photoError === POST_PHOTO_SINGLE_ERROR ? null : (
              <>
                {" "}
                <button
                  type="button"
                  onClick={() => libraryRef.current?.click()}
                  className="inline-flex min-h-11 items-center font-semibold underline"
                >
                  Try again
                </button>
              </>
            )}
          </p>
        ) : null}
        {error ? <p className="mt-2 text-xs text-rose-600 dark:text-rose-400">{error}</p> : null}
      </div>
    </form>
  );
}

/** A lane whose first page didn't load: Try again reads it again, never "No posts yet". */
export function FeedLoadError({ onRetry }: { onRetry: () => unknown }) {
  return <ReadRetry title="Couldn't load posts" compact onRetry={onRetry} />;
}
