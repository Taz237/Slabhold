import type { SignupSourceMeta } from "@/lib/invites/signup-source";
import type { PostGif } from "./gifs";
import type { PostPoll } from "./poll-meta";
import type { PostVideo } from "./videos";

export type Profile = {
  id: string;
  email: string;
  username: string;
  displayName: string;
  bio: string;
  avatarDataUrl: string | null;
  coverDataUrl: string | null;
  accent: string;
  createdAt: string;
  /** Set when profiles.is_test is true. Hidden from follow suggestions. */
  isTest?: boolean;
  /** The post this profile pins. Null when nothing is pinned. */
  pinnedPostId?: string | null;
};

export type PublicCard = {
  id: string;
  playerName: string;
  year: number;
  setBrand: string;
  cardNumber: string;
  sport: string;
  photoDataUrl: string | null;
  accent: string;
  estimatedSellPrice: number;
  /** From public_cards.created_at when known. Not a value. */
  createdAt?: string;
  grade?: string;
  parallel?: string;
  /** Season label when it differs from year, e.g. "2023-24". */
  yearLabel?: string;
  conditionType?: "raw" | "graded";
  grader?: string;
  purchasePrice?: number | null;
  /** From public_cards.is_rookie. Absent until that row is loaded. */
  isRookie?: boolean;
  /** From public_cards.is_auto and serial_run. Used to hold back a lone cheap sale. */
  isAuto?: boolean;
  serialRun?: number | null;
  /** Null when public_cards has no open_to_offers column yet. */
  openToOffers?: boolean | null;
};

export type OwnedCard = PublicCard & { ownerId: string };

export type MailDayInfo = {
  source: string | null;
  photos: string[];
  /** Set only when this viewer is allowed to see the cost. */
  paid: number | null;
  isPublic: boolean;
  showValue: boolean;
};

/** One card on a Mail Day post, already filtered for this viewer. */
export type MailDayCardView = {
  card: PublicCard;
  photos: string[];
  source: string | null;
  paid: number | null;
  isPublic: boolean;
  showValue: boolean;
};

export type Post = {
  id: string;
  authorId: string;
  body: string;
  imageDataUrl: string | null;
  /** Every photo on a normal post, first matching imageDataUrl. Omitted on older rows. */
  images?: string[];
  card: PublicCard | null;
  /** Original post this quote references, if any. */
  quotedPostId: string | null;
  createdAt: string;
  /** Set when posts.hidden_at is set. Hidden posts are not shown as pinned. */
  hiddenAt?: string | null;
  postType?: "post" | "mail_day";
  showPaid?: boolean;
  mailDay?: MailDayInfo | null;
  /** Every card on a Mail Day post. Empty for a normal post. */
  mailDayCards?: MailDayCardView[];
  /** Server posts.like_count. Omitted until that column is loaded. */
  likeCount?: number;
  /** True when this viewer has a likes row. Omitted until that query runs. */
  viewerLiked?: boolean;
  /** One GIPHY GIF. A post has photos or a GIF, not both. */
  gif?: PostGif | null;
  /** One short video. A post has photos, a GIF or a video, never a mix. */
  video?: PostVideo | null;
  /** Set on every post of a thread. Null or omitted on a normal post. */
  threadId?: string | null;
  /** Place in the thread, 0 first. Timelines show the post at 0 only. */
  threadPosition?: number | null;
  /** A poll, from posts.meta.poll. A poll post has text only. */
  poll?: PostPoll | null;
};

export type FollowEdge = {
  followerId: string;
  followingId: string;
  createdAt: string;
};

export type PostLike = {
  postId: string;
  userId: string;
  createdAt: string;
};

export type PostRepost = {
  postId: string;
  userId: string;
  createdAt: string;
};

export type PostComment = {
  id: string;
  postId: string;
  authorId: string;
  body: string;
  /** Photo URLs, first to last. Omitted when the reply has none. */
  images?: string[];
  /** One GIPHY GIF. Omitted when the reply has none. */
  gif?: PostGif | null;
  /** One short video. Omitted when the reply has none. */
  video?: PostVideo | null;
  createdAt: string;
};

export type NotificationKind =
  | "like"
  | "comment"
  | "follow"
  | "repost"
  | "mention"
  | "quote"
  | "want_alert"
  | "deal_confirm"
  /** Someone reacted to your DM. Quiet: never a push. */
  | "dm_reaction"
  /** Your poll ended. No actor. Quiet: never a push. */
  | "poll_ended"
  /** Someone vouched for you. Quiet: never a push. */
  | "vouch"
  /** The person you vouched for replied to your vouch. Quiet: never a push. */
  | "vouch_reply"
  /** Someone hearted your card in the Catalog. Quiet: never a push. */
  | "card_like"
  /** Someone commented on your card in the Catalog. Quiet: never a push. */
  | "card_comment";

export type Notification = {
  id: string;
  recipientId: string;
  actorId: string | null;
  kind: NotificationKind;
  postId: string | null;
  preview: string | null;
  /** Card, post, or listing path for want alerts. Card notices carry their Catalog link here too. */
  href?: string | null;
  /**
   * Reply mentions set `{ source: "reply" }` so a post edit does not delete them.
   * Card notices set `card_id`, and `comment_id` for a comment.
   */
  metadata?: Record<string, unknown> | null;
  createdAt: string;
  read: boolean;
};

/** Card id attached to a DM. Player, photo, estimate, and link are read live. */
export type CardMessagePreview = {
  cardId: string;
};

export type DirectMessage = {
  id: string;
  senderId: string;
  receiverId: string;
  content: string;
  createdAt: string;
  read: boolean;
  kind?: "text" | "card_preview";
  cardPreview?: CardMessagePreview | null;
};

export type SocialSnapshot = {
  user: Profile | null;
  profiles: Profile[];
  posts: Post[];
  follows: FollowEdge[];
  likes: PostLike[];
  reposts: PostRepost[];
  comments: PostComment[];
  notifications: Notification[];
  messages: DirectMessage[];
  publicCards: OwnedCard[];
  /** Feed/search posts. Muted authors are already excluded in SQL. */
  homePosts?: Post[];
  /** Feed reposts. Muted reposters are already excluded in SQL. */
  homeReposts?: PostRepost[];
  /** Accounts the viewer blocked. */
  blockedIds?: string[];
  /** Accounts the viewer muted. */
  mutedIds?: string[];
  /** Profiles for the block and mute lists, including people hidden from the feed. */
  safetyAccounts?: Profile[];
  /** True after a likes read succeeded. False or omitted keeps the device fallback. */
  likesReady?: boolean;
  /**
   * The newest notification and message pages and every unread row, as read.
   * `notifications` and `messages` above are these merged; the raw pages let a
   * later read keep older pages the viewer already loaded (lib/social/inbox-pages.ts).
   */
  inbox?: SnapshotInbox;
};

export type SnapshotInbox = {
  notifications: { rows: Notification[]; next: { createdAt: string; id: string } | null };
  unreadNotifications: Notification[];
  messages: { rows: DirectMessage[]; next: { createdAt: string; id: string } | null };
  unreadMessages: DirectMessage[];
};

export type SignUpInput = {
  email: string;
  password: string;
  username: string;
  displayName: string;
  /** Where to return after email confirmation. */
  next?: string;
  /** Cloudflare Turnstile token. Omitted when the site key is not set. */
  captchaToken?: string;
  /** Where the signup came from (lib/invites/signup-source), saved in auth user metadata. */
  source?: SignupSourceMeta;
};

export type ProfilePatch = {
  username: string;
  displayName: string;
  bio: string;
  avatarDataUrl: string | null;
  coverDataUrl: string | null;
};

export type AuthResult = {
  error?: string;
  notice?: string;
  /** Password was right, but the address is still unconfirmed. */
  unconfirmed?: boolean;
};

export const POST_LIMIT = 280;
export const COMMENT_LIMIT = 280;
export const MESSAGE_LIMIT = 1000;
