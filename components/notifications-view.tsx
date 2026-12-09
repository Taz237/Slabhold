"use client";

import Link from "next/link";
import { ReadRetry } from "@/components/read-retry";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { AtSign, BadgeCheck, Bell, ChartBarBig, Handshake, Heart, MessageCircle, Minus, Quote, Repeat2, Reply, SmilePlus, Star, ThumbsDown, ThumbsUp, UserPlus } from "lucide-react";
import { Avatar } from "@/components/avatar";
import { DealConfirmActions, useMyDeals } from "@/components/deal-response";
import { WantAlertOfferLink } from "@/components/open-to-offers";
import { ReplyPhotos } from "@/components/reply-photos";
import { solidButton } from "@/components/button-styles";
import { PullToRefresh } from "@/components/pull-to-refresh";
import { LoadMore, useLoadMore } from "@/components/load-more";
import { EmptyState, LoadingRows } from "@/components/status";
import { useSocial } from "@/components/social-provider";
import { loginPath } from "@/lib/auth/safe-next";
import { groupHref } from "@/lib/social/notification-href";
import { exactTime, timeAgo } from "@/lib/format";
import { groupHeadlineParts, notificationAction, vouchNoticeIcon } from "@/lib/social/notification-copy";
import {
  groupNotifications,
  groupStaysHighlighted,
  unreadNotificationIds,
  type NotificationGroup,
} from "@/lib/social/group-notifications";
import { imagesForReplyNotice } from "@/lib/social/reply-images";
import type { NotificationKind } from "@/lib/social/types";
import { TeamBadge } from "@/components/team-badge";

export function NotificationsView() {
  const pathname = usePathname() || "/";
  const {
    ready,
    inboxReady,
    user,
    profiles,
    notifications,
    markNotificationsRead,
    refresh,
    refreshInbox,
    commentsFor,
    inboxMore,
    loadOlderNotifications,
  } = useSocial();
  const older = useLoadMore(loadOlderNotifications);
  const { deals, refresh: refreshDeals } = useMyDeals();
  const userId = user?.id ?? null;
  // Opened cold, the list draws on its own rows, before the rest of the app is ready.
  // Marking them read still waits for `ready` (below): the snapshot that follows
  // was read before the mark, and would bring the badge back.
  const shown = ready || inboxReady;
  const unreadOnVisit = useRef<{ userId: string; ids: ReadonlySet<string> } | null>(null);
  const [savedUnreadIds, setSavedUnreadIds] = useState<ReadonlySet<string> | null>(null);
  /** The newest page didn't load. With nothing on screen, that is Try again, not "No notifications yet". */
  const [inboxFailed, setInboxFailed] = useState(false);
  const [inboxAttempt, setInboxAttempt] = useState(0);

  useEffect(() => {
    if (!ready || !userId) return;
    let cancelled = false;
    void (async () => {
      try {
        // Opening the list: its newest page and unread rows, not the whole snapshot.
        const loaded = await refreshInbox();
        if (!cancelled) setInboxFailed(false);
        if (cancelled || unreadOnVisit.current?.userId === userId) return;
        const ids = new Set(unreadNotificationIds(loaded));
        unreadOnVisit.current = { userId, ids };
        setSavedUnreadIds(ids);
        markNotificationsRead([...ids]);
      } catch {
        // Leave the badge alone when the refresh fails.
        if (!cancelled) setInboxFailed(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [inboxAttempt, markNotificationsRead, ready, refreshInbox, userId]);

  if (!shown) {
    return (
      <PullToRefresh onRefresh={refresh} className="-mx-4 -mt-5">
        <LoadingRows />
      </PullToRefresh>
    );
  }

  if (!user) {
    return (
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Notifications</h1>
        <EmptyState
          icon={<Bell className="h-5 w-5" />}
          title="Nothing to see yet"
          detail="Log in to see likes, replies, mentions, and new followers."
        >
          <Link href={loginPath(pathname)} className={solidButton}>
            Log in
          </Link>
        </EmptyState>
      </div>
    );
  }

  const authors = new Map(profiles.map((profile) => [profile.id, profile]));
  const groups = groupNotifications(notifications);

  return (
    <PullToRefresh onRefresh={refresh} className="-mx-4 -mt-5">
      <h1 className="px-4 pt-5 text-2xl font-semibold tracking-tight">Notifications</h1>
      {notifications.length === 0 && inboxFailed ? (
        <ReadRetry title="Couldn't load notifications" compact onRetry={() => setInboxAttempt((attempt) => attempt + 1)} />
      ) : notifications.length === 0 ? (
        <EmptyState
          icon={<Bell className="h-5 w-5" />}
          title="No notifications yet"
          detail="Likes, replies, mentions, and new followers will show up here."
        >
          <Link href="/search" className={solidButton}>
            Find collectors
          </Link>
        </EmptyState>
      ) : (
        <>
        <ul className="mt-3 divide-y divide-zinc-200 dark:divide-white/10">
          {groups.map((group) => {
            const href = groupHref(group, authors, user?.username);
            const Icon = groupIcon(group.kind, group.notes);
            const stamp = timeAgo(group.createdAt);
            const names = group.actorIds.map(
              (id) => authors.get(id)?.displayName?.trim() || "Someone",
            );
            const headline = groupHeadlineParts(group.kind, names, group.notes[0]?.metadata);
            const lead = authors.get(group.actorIds[0] ?? "");
            const faces = group.actorIds.slice(0, 2);
            const highlighted = groupStaysHighlighted(group, savedUnreadIds);
            const replyPhotos = photosOnReplyNotice(group, commentsFor);
            return (
              <li key={group.key} className={highlighted ? "bg-violet-500/10 dark:bg-violet-400/15" : undefined}>
                <Link
                  href={href}
                  // A notice that arrived while this list was open is still unread: opening it reads it.
                  onClick={() => {
                    const unread = unreadNotificationIds(group.notes);
                    if (unread.length > 0) markNotificationsRead(unread);
                  }}
                  className="tap-row relative flex w-full min-w-0 items-start gap-3 px-4 py-3"
                >
                  {highlighted ? (
                    <span
                      className="absolute top-7 left-1.5 h-2 w-2 rounded-full bg-violet-600 dark:bg-violet-400"
                      aria-hidden="true"
                    />
                  ) : null}
                  {group.kind === "poll_ended" ? (
                    <span
                      aria-hidden="true"
                      className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-violet-600/10 text-violet-700 dark:bg-violet-400/15 dark:text-[#A78BFA]"
                    >
                      <ChartBarBig className="h-5 w-5" />
                    </span>
                  ) : faces.length > 1 ? (
                    <span className="flex shrink-0 -space-x-3">
                      {faces.map((id) => {
                        const person = authors.get(id);
                        return (
                          <Avatar
                            key={id}
                            name={person?.displayName ?? "Collector"}
                            image={person?.avatarDataUrl}
                            accent={person?.accent}
                            className="h-8 w-8 text-10 ring-2 ring-[var(--background)]"
                            expandable={false}
                          />
                        );
                      })}
                    </span>
                  ) : (
                    <Avatar
                      name={lead?.displayName ?? "Collector"}
                      image={lead?.avatarDataUrl}
                      accent={lead?.accent}
                      expandable={false}
                    />
                  )}
                  <span className="min-w-0 flex-1">
                    {highlighted ? <span className="sr-only">Unread. </span> : null}
                    <span className="block text-15 leading-5">
                      {group.kind === "want_alert" || group.kind === "deal_confirm" ? (
                        <span>{group.preview}</span>
                      ) : group.kind === "poll_ended" ? (
                        <span>{notificationAction("poll_ended")}</span>
                      ) : (
                        <>
                          <span className="font-semibold">{headline.lead}</span>
                          <TeamBadge username={lead?.username} inLink className="ml-1 align-[-3px]" />
                          {headline.rest}
                        </>
                      )}
                      {stamp ? (
                        <time
                          dateTime={group.createdAt}
                          title={exactTime(group.createdAt)}
                          className="whitespace-nowrap text-zinc-500"
                        >
                          {" "}· {stamp}
                        </time>
                      ) : null}
                    </span>
                    {group.preview && group.kind !== "want_alert" && group.kind !== "deal_confirm" ? (
                      <span className="mt-0.5 block truncate text-sm text-zinc-500">{group.preview}</span>
                    ) : null}
                  </span>
                  <Icon className="mt-1 h-4 w-4 shrink-0 text-zinc-400" />
                </Link>
                {replyPhotos.length > 0 ? (
                  <div className="px-4 pb-3 pl-[4.25rem]">
                    <ReplyPhotos images={replyPhotos} />
                  </div>
                ) : null}
                {group.kind === "want_alert" ? (
                  <WantAlertOfferLink metadata={group.notes[0]?.metadata} />
                ) : null}
                {group.kind === "deal_confirm" ? (
                  <DealConfirmActions
                    metadata={group.notes[0]?.metadata}
                    deals={deals}
                    onChanged={refreshDeals}
                  />
                ) : null}
              </li>
            );
          })}
        </ul>
        <LoadMore
          hasMore={inboxMore.notifications}
          loading={older.loading}
          failed={older.failed}
          onLoadMore={older.run}
        />
        </>
      )}
    </PullToRefresh>
  );
}

function photosOnReplyNotice(
  group: NotificationGroup,
  commentsFor: (postId: string) => { authorId: string; createdAt: string; images?: readonly string[] }[],
): string[] {
  if (group.kind !== "comment" && group.kind !== "mention") return [];
  const note = group.notes[0];
  if (!note?.postId) return [];
  return imagesForReplyNotice(note, commentsFor(note.postId));
}

const VOUCH_ICONS = { positive: ThumbsUp, neutral: Minus, negative: ThumbsDown, mixed: BadgeCheck };

function groupIcon(kind: NotificationKind, notes: NotificationGroup["notes"] = []) {
  // A vouch shows its rating: thumbs up, a dash, or thumbs down. A reply to your vouch, a reply arrow.
  if (kind === "vouch") return VOUCH_ICONS[vouchNoticeIcon(notes)];
  if (kind === "vouch_reply") return Reply;
  if (kind === "like" || kind === "card_like") return Heart;
  if (kind === "comment" || kind === "card_comment") return MessageCircle;
  if (kind === "repost") return Repeat2;
  if (kind === "quote") return Quote;
  if (kind === "mention") return AtSign;
  if (kind === "want_alert") return Star;
  if (kind === "deal_confirm") return Handshake;
  if (kind === "dm_reaction") return SmilePlus;
  if (kind === "poll_ended") return ChartBarBig;
  return UserPlus;
}
