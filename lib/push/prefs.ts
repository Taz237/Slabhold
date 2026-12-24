/** What a push is about. `reply` is a `comment` notice in the database. */
export type PushKind = "follow" | "like" | "reply" | "repost" | "quote" | "mention" | "dm";

/** Outbox kinds: the notification kinds that push, plus `dm` for messages. */
export type SourceKind = "follow" | "like" | "comment" | "repost" | "quote" | "mention" | "dm";

export type NotificationPrefs = Record<PushKind, boolean> & {
  /** The Sunday push about the week's change in the collection. */
  recap: boolean;
  /** The push when one card moves 15% or more in a week. */
  moved: boolean;
  /** The push when someone you follow posts (lib/push/followed-posts.ts). */
  followedPost: boolean;
  /** The push about how your card or your picks did in Face-off (lib/push/face-off-push.ts). */
  faceOff: boolean;
  showPreviews: boolean;
  quietEnabled: boolean;
  /** "HH:MM", the recipient's local time. */
  quietStart: string;
  quietEnd: string;
  /** IANA zone the quiet hours are in. */
  timeZone: string;
};

/** A missing notification_prefs row means every one of these. */
export const DEFAULT_PREFS: NotificationPrefs = {
  follow: true,
  like: true,
  reply: true,
  repost: true,
  quote: true,
  mention: true,
  dm: true,
  recap: true,
  moved: true,
  followedPost: true,
  faceOff: true,
  showPreviews: true,
  quietEnabled: false,
  quietStart: "22:00",
  quietEnd: "08:00",
  timeZone: "America/New_York",
};

/** Settings → Notifications, top to bottom. */
export const PUSH_TOGGLES: readonly { kind: PushKind; label: string }[] = [
  { kind: "follow", label: "New followers" },
  { kind: "like", label: "Likes" },
  { kind: "reply", label: "Replies" },
  { kind: "repost", label: "Reposts" },
  { kind: "quote", label: "Quotes" },
  { kind: "mention", label: "Mentions" },
  { kind: "dm", label: "Direct messages" },
];

/** The pushes about your own cards (lib/push/value-pushes.ts). Settings → Notifications → Your cards. */
export type ValueToggle = "recap" | "moved";

export const VALUE_TOGGLES: readonly { kind: ValueToggle; label: string; description: string }[] = [
  { kind: "recap", label: "Weekly recap", description: "Sundays: how much your collection moved this week." },
  { kind: "moved", label: "Card moves", description: "When one of your cards is up or down 15% or more in a week." },
];

/**
 * The push when someone you follow posts. Settings → Notifications → Push me
 * about, under the social switches. The limits in the description are
 * PER_PERSON_HOURS and DAILY_CAP in lib/push/followed-posts.ts.
 */
export const FOLLOWED_POST_TOGGLE = {
  kind: "followedPost",
  label: "Posts from people you follow",
  description: "Up to 3 a day, and one per person every 6 hours.",
} as const;

/** The push the day after you played or had a card in Face-off. Settings → Notifications → Push me about. */
export const FACE_OFF_TOGGLE = {
  kind: "faceOff",
  label: "Face-off results",
  description: "Once a day at most: when your card wins, or how many you called.",
} as const;

export type PrefsRow = {
  push_follow?: boolean | null;
  push_like?: boolean | null;
  push_reply?: boolean | null;
  push_repost?: boolean | null;
  push_quote?: boolean | null;
  push_mention?: boolean | null;
  push_dm?: boolean | null;
  push_weekly_recap?: boolean | null;
  push_card_moved?: boolean | null;
  push_followed_post?: boolean | null;
  push_face_off?: boolean | null;
  show_previews?: boolean | null;
  quiet_enabled?: boolean | null;
  quiet_start?: string | null;
  quiet_end?: string | null;
  time_zone?: string | null;
};

export function pushKindOf(kind: string): PushKind | null {
  if (kind === "comment") return "reply";
  if (
    kind === "follow" ||
    kind === "like" ||
    kind === "repost" ||
    kind === "quote" ||
    kind === "mention" ||
    kind === "dm"
  ) {
    return kind;
  }
  return null;
}

/** "22:00:00" from Postgres, or "22:00" from the form. Anything else is null. */
export function clockText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const match = /^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d(?:\.\d+)?)?$/.exec(value.trim());
  return match ? `${match[1]}:${match[2]}` : null;
}

function flag(value: boolean | null | undefined, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

export function prefsFromRow(row: PrefsRow | null | undefined): NotificationPrefs {
  if (!row) return { ...DEFAULT_PREFS };
  return {
    follow: flag(row.push_follow, DEFAULT_PREFS.follow),
    like: flag(row.push_like, DEFAULT_PREFS.like),
    reply: flag(row.push_reply, DEFAULT_PREFS.reply),
    repost: flag(row.push_repost, DEFAULT_PREFS.repost),
    quote: flag(row.push_quote, DEFAULT_PREFS.quote),
    mention: flag(row.push_mention, DEFAULT_PREFS.mention),
    dm: flag(row.push_dm, DEFAULT_PREFS.dm),
    recap: flag(row.push_weekly_recap, DEFAULT_PREFS.recap),
    moved: flag(row.push_card_moved, DEFAULT_PREFS.moved),
    followedPost: flag(row.push_followed_post, DEFAULT_PREFS.followedPost),
    faceOff: flag(row.push_face_off, DEFAULT_PREFS.faceOff),
    showPreviews: flag(row.show_previews, DEFAULT_PREFS.showPreviews),
    quietEnabled: flag(row.quiet_enabled, DEFAULT_PREFS.quietEnabled),
    quietStart: clockText(row.quiet_start) ?? DEFAULT_PREFS.quietStart,
    quietEnd: clockText(row.quiet_end) ?? DEFAULT_PREFS.quietEnd,
    timeZone: row.time_zone?.trim() || DEFAULT_PREFS.timeZone,
  };
}

/**
 * The whole row but push_face_off, which goes along only when it is the switch that changed: left
 * out, the database keeps what it has, and every other switch saves before its migration has run.
 */
export function prefsToRow(userId: string, prefs: NotificationPrefs) {
  return {
    user_id: userId,
    push_follow: prefs.follow,
    push_like: prefs.like,
    push_reply: prefs.reply,
    push_repost: prefs.repost,
    push_quote: prefs.quote,
    push_mention: prefs.mention,
    push_dm: prefs.dm,
    push_weekly_recap: prefs.recap,
    push_card_moved: prefs.moved,
    push_followed_post: prefs.followedPost,
    show_previews: prefs.showPreviews,
    quiet_enabled: prefs.quietEnabled,
    quiet_start: prefs.quietStart,
    quiet_end: prefs.quietEnd,
    time_zone: prefs.timeZone,
    updated_at: new Date().toISOString(),
  };
}

/**
 * The row without the two "Your cards" columns, for a database where their
 * migration has not run yet: every other setting still saves.
 */
export function prefsRowWithoutValueColumns<T extends { push_weekly_recap?: unknown; push_card_moved?: unknown }>(
  row: T,
): Omit<T, "push_weekly_recap" | "push_card_moved"> {
  const { push_weekly_recap: _recap, push_card_moved: _moved, ...rest } = row;
  void _recap;
  void _moved;
  return rest;
}

/**
 * The row without the followed-posts column, for a database where its
 * migration has not run yet: every other setting still saves.
 */
export function prefsRowWithoutFollowedPost<T extends { push_followed_post?: unknown }>(
  row: T,
): Omit<T, "push_followed_post"> {
  const { push_followed_post: _followed, ...rest } = row;
  void _followed;
  return rest;
}

/** The save failed because a column is not there yet (Postgres 42703, PostgREST PGRST204). */
export function isMissingPrefsColumn(error: { code?: string | null; message?: string | null } | null | undefined): boolean {
  if (!error) return false;
  if (error.code === "42703" || error.code === "PGRST204") return true;
  const message = error.message ?? "";
  return /column/i.test(message) && /does not exist|schema cache/i.test(message);
}

/** The recipient wants this kind pushed. Unknown kinds never push. */
export function kindEnabled(prefs: NotificationPrefs, kind: string): boolean {
  const pushKind = pushKindOf(kind);
  return pushKind ? prefs[pushKind] : false;
}
