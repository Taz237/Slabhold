"use client";

import Link from "next/link";
import { MessageCircle } from "lucide-react";
import { solidButton } from "@/components/button-styles";
import { LoadMore } from "@/components/load-more";
import { MentionText } from "@/components/mention-text";
import { ReadRetry } from "@/components/read-retry";
import { ReplyPhotos } from "@/components/reply-photos";
import { EmptyState, LoadingRows } from "@/components/status";
import { FeedItem } from "@/components/timeline-ui";
import { Tweet } from "@/components/tweet";
import type { ProfileTab } from "@/lib/social/profile-tabs";
import type { TimelineItem } from "@/lib/social/timeline";
import type { Post, Profile } from "@/lib/social/types";
import type { ProfileReply } from "@/lib/social/profile-tabs";

export type ProfilePanelProps = {
  tab: ProfileTab;
  isOwn: boolean;
  /** Hosted accounts page their posts; accounts on this device have them all. */
  remote: boolean;
  replies: ProfileReply[];
  repliesReady: boolean;
  repliesFailed: boolean;
  onRetryReplies: () => void;
  postsLoading: boolean;
  items: TimelineItem[];
  authors: ReadonlyMap<string, Profile>;
  paged: {
    error: string | null;
    hasMore: boolean;
    loadingMore: boolean;
    loadMore: () => void;
    relatedPosts: Post[];
    profiles: Profile[];
  };
};

/**
 * What a profile's tab shows: posts, replies or photos. Its own chunk (the
 * post row is most of a profile's code), fetched while the header draws.
 */
export function ProfilePanel({
  tab,
  isOwn,
  remote,
  replies,
  repliesReady,
  repliesFailed,
  onRetryReplies,
  postsLoading,
  items,
  authors,
  paged,
}: ProfilePanelProps) {
  if (tab === "replies") {
    if (!repliesReady) return <LoadingRows />;
    if (replies.length === 0 && repliesFailed) {
      return <ReadRetry title="Couldn't load replies" compact onRetry={onRetryReplies} />;
    }
    if (replies.length === 0) {
      return (
        <EmptyState
          icon={<MessageCircle className="h-5 w-5" />}
          title="No replies yet"
          detail={isOwn ? "Replies you post will show up here." : "This collector hasn't replied yet."}
        />
      );
    }
    return (
      <div className="min-w-0">
        {replies.map((reply) => (
          <article key={reply.id} className="min-w-0 border-b border-zinc-200 px-4 py-3 dark:border-white/10">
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
    );
  }
  if (postsLoading) return <LoadingRows count={3} />;
  if (paged.error && items.length === 0) {
    return <p className="px-4 py-8 text-center text-sm text-rose-600 dark:text-rose-400">{paged.error}</p>;
  }
  if (items.length === 0) {
    return (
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
        {remote && tab === "media" ? (
          <LoadMore hasMore={paged.hasMore} loading={paged.loadingMore} failed={Boolean(paged.error)} onLoadMore={paged.loadMore} />
        ) : null}
      </>
    );
  }
  return (
    <>
      {items.map((item) => {
        const author = authors.get(item.post.authorId);
        if (!author) return null;
        return (
          <FeedItem key={item.key} itemKey={`profile:${item.key}`} delay={null}>
            <Tweet
              post={item.post}
              author={author}
              pinned={item.key.startsWith("pinned:")}
              repostedBy={item.repostedBy}
              extraPosts={paged.relatedPosts}
              extraProfiles={paged.profiles}
            />
          </FeedItem>
        );
      })}
      {remote ? (
        <LoadMore hasMore={paged.hasMore} loading={paged.loadingMore} failed={Boolean(paged.error)} onLoadMore={paged.loadMore} />
      ) : null}
      {paged.error ? (
        <p className="px-4 py-3 text-center text-sm text-rose-600 dark:text-rose-400">{paged.error}</p>
      ) : null}
    </>
  );
}
