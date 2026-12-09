import type { PostComment, PostRepost } from "./types";

/**
 * Replies and reposts are read for the posts on screen, not as whole tables.
 * The snapshot reads them for its own posts; anything loaded later (another
 * feed page, a card's posts, a profile) asks for its posts' with these keys.
 */
export function engagementKeys(postIds: readonly string[]): string[] {
  return [...new Set(postIds.filter(Boolean))].sort().map((id) => `post:${id}`);
}

export function postIdsFromKeys(keys: readonly string[]): string[] {
  return keys.filter((key) => key.startsWith("post:")).map((key) => key.slice(5));
}

/**
 * A fresh read for `postIds` replaces what was known for those posts. Rows for
 * other posts stay. `keepLocal` keeps a reply still being sent (its id isn't
 * the server's yet).
 */
export function mergeEngagement<S extends { comments: PostComment[]; reposts: PostRepost[] }>(
  existing: S,
  postIds: readonly string[],
  fresh: { comments: readonly PostComment[]; reposts: readonly PostRepost[] },
  keepLocal: (commentId: string) => boolean = () => false,
): S {
  const covered = new Set(postIds);
  const comments = [
    ...existing.comments.filter((item) => !covered.has(item.postId) || keepLocal(item.id)),
    ...fresh.comments.filter((item) => !existing.comments.some((known) => known.id === item.id && keepLocal(known.id))),
  ];
  const reposts = [...existing.reposts.filter((item) => !covered.has(item.postId)), ...fresh.reposts];
  return { ...existing, comments, reposts };
}

/**
 * A full reload reads replies and reposts for its own posts only. Rows already
 * read for other posts (a profile's, a card's, someone's replies) stay, for the
 * same viewer, so a screen that read them before the reload landed keeps its
 * counts. The reload's own posts are the reload's to answer.
 */
export function keepLoadedEngagement<
  S extends {
    user: { id: string } | null;
    posts: { id: string }[];
    homePosts?: { id: string }[];
    comments: PostComment[];
    reposts: PostRepost[];
  },
>(existing: Pick<S, "user" | "comments" | "reposts">, next: S): S {
  if ((existing.user?.id ?? null) !== (next.user?.id ?? null)) return next;
  const covered = new Set([...next.posts, ...(next.homePosts ?? [])].map((post) => post.id));
  for (const item of next.comments) covered.add(item.postId);
  for (const item of next.reposts) covered.add(item.postId);
  const comments = existing.comments.filter((item) => !covered.has(item.postId));
  const reposts = existing.reposts.filter((item) => !covered.has(item.postId));
  if (comments.length === 0 && reposts.length === 0) return next;
  return { ...next, comments: [...next.comments, ...comments], reposts: [...next.reposts, ...reposts] };
}
