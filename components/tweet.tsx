"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { memo, useRef, useState, useTransition } from "react";
import { BadgeCheck, Ellipsis, Heart, MessageCircle, Pencil, Pin, PinOff, Quote, Repeat2, Send, Trash2 } from "lucide-react";
import { MenuSheet, MenuSheetIcon, menuSheetItem } from "@/components/menu-sheet";
import { Avatar } from "@/components/avatar";
import { useCollection } from "@/components/collection-provider";
import { useImageLightbox, type LightboxOptions } from "@/components/image-lightbox";
import { PostCardTile, postCardHref } from "@/components/post-card-tile";
import { PostPhotoGrid } from "@/components/post-photo-grid";
import { PostGifPlayer } from "@/components/post-gif";
import { PostVideoPlayer } from "@/components/post-video";
import { PostPoll } from "@/components/post-poll";
import { isInThread } from "@/lib/social/threads";
import { ReplyPhotos } from "@/components/reply-photos";
import { MentionText } from "@/components/mention-text";
import { QuotedPostEmbed } from "@/components/quoted-post-embed";
import { SafetyMenu } from "@/components/safety-menu";
import { ShareToStoryItem } from "@/components/post-story-item";
import { SendPostSheet } from "@/components/send-post-sheet";
import { ShareAction } from "@/components/share-button";
import { useSocial } from "@/components/social-provider";
import { signupPath } from "@/lib/auth/safe-next";
import { exactTime, timeAgo } from "@/lib/format";
import { imagesFromPost, photosBesideCard } from "@/lib/social/post-photos";
import { quoteCount } from "@/lib/social/quotes";
import { canSendPost } from "@/lib/social/post-dm";
import type { Post, PostComment, Profile, PublicCard } from "@/lib/social/types";
import { userHref } from "@/lib/social/user-href";
import { MailDayCard } from "@/components/mail-day-card";
import { shareTitleForPost } from "@/lib/social/mail-day-copy";
import { useAttachedChip } from "@/lib/social/use-attachment-label";
import { PostBody, PostPill, useReducedMotion } from "@/components/timeline-ui";
import { isOfficialUpdatesAccount } from "@/lib/social/official-updates";
import { TeamBadge } from "@/components/team-badge";
import { postPill } from "@/lib/ui/timeline";
import { useCloseOnOutsideTap } from "@/lib/ui/menu-outside-tap";
import type { CardValueResult } from "@/lib/value/types";
import { haptic } from "@/lib/ios/haptics";

/**
 * One post row. Memoized: the feed re-renders on scroll-driven state (tabs,
 * the new-posts pill), and rows with the same props skip that work.
 */
export const Tweet = memo(function Tweet({
  post,
  author,
  variant = "feed",
  onReply,
  onQuotesClick,
  repostedBy = null,
  extraPosts,
  extraProfiles,
  cardValues,
  cardValuesLoading,
  pinned = false,
  firstScreen = false,
  threadAbove = false,
  threadBelow = false,
}: {
  post: Post;
  author: Profile;
  variant?: "feed" | "detail";
  onReply?: () => void;
  onQuotesClick?: () => void;
  repostedBy?: Profile | null;
  extraPosts?: Post[];
  extraProfiles?: Profile[];
  /** Extra trusted values when posts were loaded outside the main feed batch. */
  cardValues?: Map<string, CardValueResult>;
  cardValuesLoading?: boolean;
  /** Profile Posts tab. The same post is not repeated under this label. */
  pinned?: boolean;
  /** On the first screen: its photos load at once, at high priority. */
  firstScreen?: boolean;
  /** On the post page: the thread's line runs in from the post above. */
  threadAbove?: boolean;
  /** On the post page: the thread's line runs on to the post below. */
  threadBelow?: boolean;
}) {
  const router = useRouter();
  const openImage = useImageLightbox();
  const photos = photosBesideCard(imagesFromPost(post), post.card?.photoDataUrl);
  const { user, commentsFor, findPost } = useSocial();
  const comments = commentsFor(post.id);
  const quoteAvailable = Boolean(findPost(post.id));
  const [sendOpen, setSendOpen] = useState(false);
  const sendable = canSendPost(post, user?.id ?? null);

  const prefetched = useRef(false);

  /**
   * Warm the page a finger lands on, so the tap opens it at once. Links in a
   * row don't prefetch as they scroll by; that was a lot of work per row.
   */
  function warmPost(event: React.PointerEvent<HTMLElement>) {
    if (variant !== "feed") return;
    const link = (event.target as HTMLElement).closest<HTMLAnchorElement>("a[href^='/']");
    if (link) {
      router.prefetch(link.getAttribute("href") ?? "/");
      return;
    }
    if (prefetched.current) return;
    prefetched.current = true;
    router.prefetch(`/posts/${post.id}`);
  }

  function openPost(event: React.MouseEvent<HTMLElement>) {
    if (variant !== "feed") return;
    const target = event.target as HTMLElement;
    if (target.closest("a, button")) return;
    router.push(`/posts/${post.id}`);
  }

  function openReplies() {
    if (onReply) {
      onReply();
      return;
    }
    router.push(`/posts/${post.id}#reply`);
  }

  /** The photo viewer shows this post's actions along the bottom, like X. */
  function openPhoto(src: string, alt: string, gallery?: readonly string[], options?: LightboxOptions) {
    openImage(src, alt, gallery, {
      ...options,
      footer: (close) => (
        <Engagement
          media
          targetId={post.id}
          replyCount={comments.length}
          onReply={() => {
            close();
            openReplies();
          }}
          sharePath={`/posts/${post.id}`}
          shareTitle={shareTitleForPost(post)}
          shareText={post.body}
          quoteAvailable={quoteAvailable}
        />
      ),
    });
  }

  const bodyClass = variant === "detail" ? "text-17 leading-6" : "text-15 leading-[1.4]";
  const pill = postPill(post);
  const inThreadView = threadAbove || threadBelow;

  return (
    <article
      onClick={openPost}
      onPointerDown={warmPost}
      data-nav-href={variant === "feed" ? `/posts/${post.id}` : undefined}
      data-thread-row={inThreadView ? "" : undefined}
      className={`relative ${threadBelow ? "" : "border-b border-zinc-200/70 dark:border-white/[0.07]"} ${
        variant === "feed"
          ? "tap-row cursor-pointer hover:bg-zinc-900/[0.015] dark:hover:bg-white/[0.015]"
          : ""
      }`}
    >
      {pinned ? (
        <p className="flex items-center gap-3 px-4 pt-3 text-13 font-medium text-zinc-500 dark:text-zinc-400">
          <span className="grid w-10 shrink-0 place-items-center">
            <Pin className="h-4 w-4" aria-hidden="true" />
          </span>
          Pinned
        </p>
      ) : null}
      {repostedBy ? (
        <Link
          prefetch={false}
          href={userHref(repostedBy.username)}
          className="flex items-center gap-3 px-4 pt-3 text-13 font-medium text-zinc-500 dark:text-zinc-400"
        >
          <span className="grid w-10 shrink-0 place-items-center">
            <Repeat2 className="h-4 w-4" />
          </span>
          <span className="truncate hover:underline">{repostedBy.displayName} reposted</span>
        </Link>
      ) : null}
      {threadAbove ? (
        <span
          aria-hidden
          data-thread-line="above"
          className="absolute top-0 left-[35px] h-2.5 w-0.5 rounded-b-full bg-zinc-200 dark:bg-white/15"
        />
      ) : null}
      {threadBelow ? (
        <span
          aria-hidden
          data-thread-line="below"
          className="absolute top-[58px] bottom-0 left-[35px] w-0.5 rounded-t-full bg-zinc-200 dark:bg-white/15"
        />
      ) : null}
      <div className={`flex gap-3 px-4 pb-1.5 ${pinned || repostedBy ? "pt-1" : "pt-3.5"}`}>
      <Link prefetch={false} href={userHref(author.username)} aria-label={`${author.displayName}'s profile`} className="relative shrink-0 self-start">
        <Avatar name={author.displayName} image={author.avatarDataUrl} accent={author.accent} />
      </Link>
      <div className="min-w-0 flex-1">
        <div className="flex items-start gap-2">
          <AuthorLine
            name={author.displayName}
            username={author.username}
            href={userHref(author.username)}
            createdAt={post.createdAt}
            official={isOfficialUpdatesAccount(author.id)}
          />
          <PostMenu post={post} />
        </div>
        {post.body ? (
          <div className="mt-1">
            <PostBody text={post.body} className={bodyClass} collapsible={variant === "feed"} />
          </div>
        ) : null}
        {pill && post.postType === "mail_day" ? (
          <div className="mt-3 -mb-1">
            <PostPill label={pill} />
          </div>
        ) : null}
        {post.postType === "mail_day" && post.card ? (
          <MailDayCard
            post={post}
            username={author.username}
            variant={variant}
            cardValues={cardValues}
            cardValuesLoading={cardValuesLoading}
          />
        ) : (
          <>
            {photos.length ? (
              <PostPhotoGrid
                images={photos}
                onOpen={openPhoto}
                eager={firstScreen || variant === "detail"}
                fit={variant === "detail" ? "full" : "feed"}
              />
            ) : null}
            {post.poll ? <PostPoll poll={post.poll} authorId={post.authorId} /> : null}
            {post.gif && !photos.length ? <PostGifPlayer gif={post.gif} /> : null}
            {post.video && !photos.length && !post.gif ? (
              <PostVideoPlayer video={post.video} fit={variant === "detail" ? "full" : "feed"} />
            ) : null}
            {post.card ? (
              <CardMedia
                card={post.card}
                username={author.username}
                cardValues={cardValues}
                cardValuesLoading={cardValuesLoading}
                eager={firstScreen}
              />
            ) : null}
          </>
        )}
        {post.quotedPostId ? (
          <QuotedPostEmbed
            quotedPostId={post.quotedPostId}
            extraPosts={extraPosts}
            extraProfiles={extraProfiles}
            cardValues={cardValues}
            cardValuesLoading={cardValuesLoading}
          />
        ) : null}
        <Engagement
          targetId={post.id}
          replyCount={comments.length}
          onReply={openReplies}
          sharePath={`/posts/${post.id}`}
          shareTitle={shareTitleForPost(post)}
          shareText={post.body}
          quoteAvailable={quoteAvailable}
          onQuotesClick={variant === "detail" ? onQuotesClick : undefined}
          onSend={
            sendable
              ? () => {
                  void SendPostSheet.preload().catch(() => {});
                  setSendOpen(true);
                }
              : undefined
          }
        />
        {sendOpen && sendable ? <SendPostSheet post={post} onClose={() => setSendOpen(false)} /> : null}
        {variant === "feed" && !inThreadView && isInThread(post) ? (
          <Link
            prefetch={false}
            href={`/posts/${post.id}`}
            data-show-thread=""
            className="-mt-1 mb-1 inline-flex min-h-11 items-center text-15 font-medium text-violet-600 hover:underline dark:text-[#A78BFA]"
          >
            Show thread
          </Link>
        ) : null}
        {variant === "feed" ? <CommentPreview postId={post.id} comments={comments} /> : null}
      </div>
      </div>
    </article>
  );
});

function CommentPreview({ postId, comments }: { postId: string; comments: PostComment[] }) {
  const { profiles } = useSocial();
  if (comments.length === 0) return null;
  const preview = comments.slice(-2);
  const authors = new Map(profiles.map((profile) => [profile.id, profile]));

  return (
    <div className="mt-1 mb-2 space-y-2 border-l-2 border-zinc-200/70 pl-2.5 dark:border-white/[0.07]">
      {preview.map((comment) => {
        const person = authors.get(comment.authorId);
        const name = person?.displayName ?? "Collector";
        const href = person ? userHref(person.username) : null;
        return (
          <div key={comment.id} className="flex min-w-0 gap-2">
            {href ? (
              <Link
                prefetch={false}
                href={href}
                aria-label={`${name}'s profile`}
                className={`${person?.avatarDataUrl ? "" : "hit-44"} mt-0.5 inline-flex shrink-0`}
              >
                <Avatar
                  name={name}
                  image={person?.avatarDataUrl}
                  accent={person?.accent}
                  className="h-6 w-6 text-11"
                />
              </Link>
            ) : (
              <Avatar name={name} className="mt-0.5 h-6 w-6 text-11" />
            )}
            <div className="min-w-0">
              <div className="flex min-w-0 items-center gap-1">
                {href ? (
                  <Link prefetch={false} href={href} className="block truncate text-13 leading-5 font-semibold hover:underline">
                    {name}
                  </Link>
                ) : (
                  <p className="truncate text-13 leading-5 font-semibold">{name}</p>
                )}
                <TeamBadge username={person?.username} />
              </div>
              {comment.body ? (
                <p className="line-clamp-2 text-13 leading-5 text-zinc-600 dark:text-zinc-300">
                  <MentionText text={comment.body} />
                </p>
              ) : null}
              <ReplyPhotos images={comment.images} />
              {comment.gif ? <PostGifPlayer gif={comment.gif} size="reply" /> : null}
              {comment.video && !comment.gif ? <PostVideoPlayer video={comment.video} size="reply" /> : null}
            </div>
          </div>
        );
      })}
      {comments.length > preview.length ? (
        <Link
          prefetch={false}
          href={`/posts/${postId}`}
          className="inline-block text-13 font-medium text-violet-600 hover:underline dark:text-[#A78BFA]"
        >
          View all comments
        </Link>
      ) : null}
    </div>
  );
}

export function AuthorLine({
  name,
  username,
  href,
  createdAt,
  official = false,
}: {
  name: string;
  username: string;
  href: string;
  createdAt: string;
  /** The official updates account, matched by profile id. */
  official?: boolean;
}) {
  const relative = timeAgo(createdAt);
  const exact = exactTime(createdAt);

  return (
    <div className="flex min-w-0 flex-1 items-baseline gap-x-1 text-15 big:flex-wrap">
      <Link prefetch={false} href={href} className="max-w-[52%] truncate font-semibold tracking-tight hover:underline big:max-w-full">
        {name}
      </Link>
      {official ? (
        <BadgeCheck
          data-official-mark=""
          role="img"
          aria-label="Official Slabhold account"
          className="h-4 w-4 shrink-0 self-center fill-violet-600 text-white dark:fill-violet-500 dark:text-[#09090B]"
        />
      ) : (
        <TeamBadge username={username} />
      )}
      <span className="min-w-0 truncate text-14 text-zinc-500 big:hidden dark:text-zinc-400">@{username}</span>
      {relative ? (
        <time
          dateTime={createdAt}
          title={exact || undefined}
          className="shrink-0 text-14 whitespace-nowrap text-zinc-500 dark:text-zinc-400"
        >
          · {relative}
        </time>
      ) : null}
    </div>
  );
}

function PostMenu({ post }: { post: Post }) {
  const router = useRouter();
  const pathname = usePathname();
  const { user, profiles, deletePost, pinPost, unpinPost } = useSocial();
  const author = profiles.find((profile) => profile.id === post.authorId);
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [pinning, setPinning] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const mine = Boolean(user && user.id === post.authorId);

  function close() {
    setOpen(false);
    setConfirming(false);
  }

  if (!user) return null;
  if (!mine) {
    if (!author) return null;
    return (
      <SafetyMenu
        targetType="post"
        targetId={post.id}
        reportedUserId={author.id}
        username={author.username}
        // No askPriceHref while selling is on hold. The menu row and lib/social/post-dm.ts stay.
        extraItem={(done) => <ShareToStoryItem post={post} username={author.username} onDone={done} />}
      />
    );
  }

  return (
    <div ref={rootRef} className="relative -mt-1 shrink-0">
      <button
        type="button"
        aria-label="More"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          if (!mine) return;
          setConfirming(false);
          setOpen((value) => !value);
        }}
        className="hit-44 grid h-8 w-8 place-items-center rounded-full text-zinc-500 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-white/10"
      >
        <Ellipsis className="h-5 w-5" />
      </button>
      {open && mine ? (
        <MenuSheet label="Post options" onClose={close} cancel={!confirming}>
          {confirming ? (
            <div className="px-5 pt-2 pb-2">
              <p className="text-base font-semibold">Delete this post?</p>
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    void deletePost(post.id).then((result) => {
                      close();
                      if (!result.error && pathname === `/posts/${post.id}`) router.replace("/");
                    });
                  }}
                  className="tap min-h-12 flex-1 rounded-full bg-rose-600 text-base font-semibold text-white"
                >
                  Delete
                </button>
                <button
                  type="button"
                  onClick={() => setConfirming(false)}
                  className="tap min-h-12 flex-1 rounded-full border border-zinc-300 text-base font-semibold dark:border-white/20"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <>
              <ShareToStoryItem post={post} username={user.username} onDone={close} />
              {user.pinnedPostId === post.id ? (
                <button
                  type="button"
                  role="menuitem"
                  disabled={pinning}
                  onClick={() => {
                    if (!user) return;
                    setPinning(true);
                    void unpinPost().finally(() => {
                      setPinning(false);
                      close();
                    });
                  }}
                  className={menuSheetItem}
                >
                  <MenuSheetIcon icon={PinOff} />
                  Unpin
                </button>
              ) : post.hiddenAt ? null : (
                <button
                  type="button"
                  role="menuitem"
                  disabled={pinning}
                  onClick={() => {
                    if (!user) return;
                    setPinning(true);
                    void pinPost(post.id).finally(() => {
                      setPinning(false);
                      close();
                    });
                  }}
                  className={menuSheetItem}
                >
                  <MenuSheetIcon icon={Pin} />
                  Pin to profile
                </button>
              )}
              {/* Like X, a poll post can't be edited once it's up. */}
              {post.poll ? null : (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    close();
                    router.push(`/compose?edit=${post.id}`);
                  }}
                  className={menuSheetItem}
                >
                  <MenuSheetIcon icon={Pencil} />
                  Edit post
                </button>
              )}
              <button
                type="button"
                role="menuitem"
                onClick={() => setConfirming(true)}
                className={`${menuSheetItem} text-rose-600 dark:text-rose-400`}
              >
                <MenuSheetIcon icon={Trash2} />
                Delete post
              </button>
            </>
          )}
        </MenuSheet>
      ) : null}
    </div>
  );
}

export function Engagement({
  targetId,
  replyCount = 0,
  onReply,
  sharePath,
  shareTitle,
  shareText,
  quoteAvailable = true,
  onQuotesClick,
  onSend,
  media = false,
}: {
  targetId: string;
  replyCount?: number;
  onReply: () => void;
  sharePath?: string;
  shareTitle?: string;
  shareText?: string;
  /** False when the post is unavailable and Quote should be disabled. */
  quoteAvailable?: boolean;
  onQuotesClick?: () => void;
  /** Opens the Send in a DM sheet. Left out when the post can't be sent. */
  onSend?: () => void;
  /** Over a fullscreen photo: light icons on black. */
  media?: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname() || "/";
  const {
    user,
    posts,
    toggleLike,
    toggleRepost,
    isLiked,
    isReposted,
    likeCount,
    repostCount,
    tapsHeld,
  } = useSocial();
  // A tap shows its heart and count at once; the feed-wide update that follows
  // runs as a transition so it never holds up the tap (it was ~1s on a slow phone).
  const [likeTap, setLikeTap] = useState<{ liked: boolean; count: number } | null>(null);
  const [likeLanding, startTransition] = useTransition();
  const storedLiked = isLiked(targetId);
  const storedLikes = likeCount(targetId);
  // Once that update has landed, the stored heart is the truth, even when it
  // didn't change: a save that failed at once was already taken back. A tap
  // held for later (tapsHeld) hasn't been sent yet, so it keeps its heart.
  if (likeTap && (likeTap.liked === storedLiked || (!likeLanding && tapsHeld !== true))) setLikeTap(null);
  const liked = likeTap?.liked ?? storedLiked;
  const likes = likeTap?.count ?? storedLikes;
  const reposted = isReposted(targetId);
  const quotes = quoteCount(posts, targetId);
  const [repostMenuOpen, setRepostMenuOpen] = useState(false);
  const repostMenuRef = useRef<HTMLDivElement>(null);
  const reduceMotion = useReducedMotion();
  /** Bumped to replay the heart pop or repost bounce. Stays 0 under reduced motion. */
  const [likeBurst, setLikeBurst] = useState(0);
  const [repostBurst, setRepostBurst] = useState(0);

  useCloseOnOutsideTap(repostMenuOpen, repostMenuRef, () => setRepostMenuOpen(false));

  function requireUser() {
    if (user) return true;
    router.push(signupPath(pathname));
    return false;
  }

  return (
    <div
      data-engagement=""
      className={`mt-0.5 -ml-2.5 flex min-w-0 items-center ${media ? "text-white/85" : "text-zinc-500 dark:text-zinc-400"}`}
    >
      <ActionButton label="Reply" count={replyCount} active={false} tone="violet" onClick={onReply}>
        <MessageCircle className="h-[18px] w-[18px]" />
      </ActionButton>
      <div ref={repostMenuRef} className="relative flex min-h-11 min-w-0 flex-1 items-center">
        <ActionButton
          label={reposted ? "Repost options" : "Repost"}
          count={repostCount(targetId)}
          active={reposted}
          pressed={reposted}
          tone="violet"
          burst={reposted ? repostBurst : 0}
          burstKind="bounce"
          onClick={() => {
            if (!requireUser()) return;
            setRepostMenuOpen((open) => !open);
          }}
        >
          <Repeat2 className="h-[18px] w-[18px]" />
        </ActionButton>
        {repostMenuOpen ? (
          <div
            role="menu"
            className="menu-pop origin-bottom-left absolute bottom-10 left-0 z-30 w-44 overflow-hidden rounded-2xl border border-zinc-200 bg-[var(--background)] py-1 shadow-lg dark:border-white/10"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setRepostMenuOpen(false);
                if (!reposted && !reduceMotion) setRepostBurst((count) => count + 1);
                if (!reposted) haptic("like");
                toggleRepost(targetId);
              }}
              className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-15 font-semibold hover:bg-zinc-100 dark:hover:bg-white/10"
            >
              <Repeat2 className="h-4 w-4" />
              {reposted ? "Undo repost" : "Repost"}
            </button>
            <button
              type="button"
              role="menuitem"
              disabled={!quoteAvailable}
              onClick={() => {
                if (!quoteAvailable) return;
                setRepostMenuOpen(false);
                router.push(`/compose?quote=${encodeURIComponent(targetId)}`);
              }}
              className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-15 font-semibold hover:bg-zinc-100 disabled:opacity-40 dark:hover:bg-white/10"
            >
              <Quote className="h-4 w-4" />
              Quote
            </button>
          </div>
        ) : null}
      </div>
      <ActionButton
        label={liked ? "Unlike" : "Like"}
        count={likes}
        active={liked}
        pressed={liked}
        tone="rose"
        burst={liked ? likeBurst : 0}
        burstKind="pop"
        onClick={() => {
          if (!requireUser()) return;
          if (!liked && !reduceMotion) setLikeBurst((count) => count + 1);
          if (!liked) haptic("like");
          setLikeTap({ liked: !liked, count: Math.max(0, likes + (liked ? -1 : 1)) });
          startTransition(() => toggleLike(targetId));
        }}
      >
        <Heart className={`h-[18px] w-[18px] ${liked ? "fill-current" : ""}`} />
      </ActionButton>
      {onQuotesClick ? (
        <ActionButton
          label="Quotes"
          count={quotes}
          active={false}
          tone="violet"
          onClick={onQuotesClick}
        >
          <Quote className="h-[18px] w-[18px]" />
        </ActionButton>
      ) : null}
      {onSend ? (
        <ActionButton label="Send in a DM" count={0} active={false} tone="violet" onClick={onSend}>
          <Send className="h-[18px] w-[18px]" />
        </ActionButton>
      ) : null}
      {sharePath ? (
        <ShareAction path={sharePath} title={shareTitle ?? "Slabhold"} text={shareText} />
      ) : null}
    </div>
  );
}

function ActionButton({
  label,
  count,
  active,
  pressed,
  tone,
  burst = 0,
  burstKind,
  onClick,
  children,
}: {
  label: string;
  count: number;
  active: boolean;
  pressed?: boolean;
  /** Violet for reply, repost and share (brand purple, never green). Rose is the like heart. */
  tone: "violet" | "rose";
  /** Above 0 plays the pop or bounce once; a new number replays it. */
  burst?: number;
  burstKind?: "pop" | "bounce";
  onClick: () => void;
  children: React.ReactNode;
}) {
  const color = tone === "violet" ? "hover:text-violet-500" : "hover:text-rose-500";
  const on = tone === "violet" ? "text-violet-600 dark:text-violet-400" : "text-rose-500";
  const wash = tone === "violet" ? "group-hover:bg-violet-500/10" : "group-hover:bg-rose-500/10";
  const reduceMotion = useReducedMotion();

  return (
    <button
      type="button"
      aria-label={count > 0 ? `${label}, ${count}` : label}
      aria-pressed={pressed}
      onClick={onClick}
      className={`group inline-flex min-h-11 min-w-0 flex-1 items-center transition-colors duration-150 ${active ? on : color}`}
    >
      <span
        className={`relative grid h-9 w-9 shrink-0 place-items-center rounded-full transition-[color,background-color,transform] duration-150 group-active:scale-90 motion-reduce:transform-none ${wash}`}
      >
        {burst > 0 && burstKind === "pop" ? <LikeBurst key={burst} /> : null}
        {burst > 0 && burstKind ? (
          <span
            key={burst}
            data-like-pop={burstKind === "pop" ? "" : undefined}
            data-repost-bounce={burstKind === "bounce" ? "" : undefined}
            className={`grid place-items-center ${
              burstKind === "pop"
                ? "motion-safe:animate-[like-pop_380ms_cubic-bezier(0.2,0.7,0.2,1)]"
                : "motion-safe:animate-[repost-bounce_360ms_ease-out]"
            }`}
          >
            {children}
          </span>
        ) : (
          children
        )}
      </span>
      <TickCount value={count} animate={!reduceMotion} />
    </button>
  );
}

const BURST_SPARKS = [0, 60, 120, 180, 240, 300];

/** A purple ring and six sparks around the heart, once. Only mounted when motion is allowed. */
function LikeBurst() {
  return (
    <span data-like-burst="" aria-hidden="true" className="pointer-events-none absolute inset-0">
      <span className="absolute inset-0 rounded-full border-2 border-violet-500 opacity-0 motion-safe:animate-[like-ring_460ms_cubic-bezier(0.2,0.7,0.2,1)_both]" />
      {BURST_SPARKS.map((angle) => (
        <span
          key={angle}
          className="absolute top-1/2 left-1/2 h-1 w-1 rounded-full bg-[#A78BFA] opacity-0 motion-safe:animate-[like-spark_520ms_cubic-bezier(0.2,0.7,0.2,1)_both]"
          style={{ "--spark-angle": `${angle}deg` } as React.CSSProperties}
        />
      ))}
    </span>
  );
}

/** The count beside an action. A change rolls the new number in from below (up) or above (down). */
function TickCount({ value, animate }: { value: number; animate: boolean }) {
  const [shown, setShown] = useState<{ value: number; dir: "up" | "down" | null }>({ value, dir: null });
  let current = shown;
  if (shown.value !== value) {
    current = { value, dir: animate ? (value > shown.value ? "up" : "down") : null };
    setShown(current);
  }
  if (value <= 0) return null;
  return (
    <span className="min-w-0 overflow-hidden pr-1 text-13 tabular-nums">
      <span
        key={value}
        data-count=""
        data-count-dir={current.dir ?? undefined}
        className={`block truncate ${
          current.dir === "up"
            ? "motion-safe:animate-[count-up_240ms_cubic-bezier(0.2,0.7,0.2,1)]"
            : current.dir === "down"
              ? "motion-safe:animate-[count-down_240ms_cubic-bezier(0.2,0.7,0.2,1)]"
              : ""
        }`}
      >
        {value}
      </span>
    </span>
  );
}

function CardMedia({
  card,
  username,
  cardValues,
  cardValuesLoading,
  eager = false,
}: {
  card: PublicCard;
  username: string;
  cardValues?: Map<string, CardValueResult>;
  cardValuesLoading?: boolean;
  eager?: boolean;
}) {
  const { cards } = useCollection();
  const chip = useAttachedChip(card, {
    values: cardValues,
    loading: cardValuesLoading,
  });
  const owned = cards.some((item) => item.id === card.id);
  return (
    <PostCardTile
      card={card}
      href={postCardHref({ cardId: card.id, username, owned })}
      priceText={chip.text}
      priceName={chip.name}
      salesLine={chip.sales}
      eager={eager}
    />
  );
}
