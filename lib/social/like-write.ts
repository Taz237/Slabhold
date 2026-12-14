import type { SupabaseClient } from "@supabase/supabase-js";
import { isPermissionError, permissionErrorMessage } from "@/lib/safety/permission-error";
import { isUuid } from "@/lib/value/card-value-access";
import { missingLikesRelation, readLikeCount } from "./likes";

export type SyncLikeResult =
  | { ok: true; likeCount: number | null; liked: boolean; fallback?: boolean }
  | { ok: false; error: string };

/** Same words as the database trigger and the hourly bucket. */
export const LIKE_LIMIT_MESSAGE =
  "You're liking posts too quickly. Please wait a bit and try again.";

function likeLimited(message: string | undefined): boolean {
  return /liking posts too quickly/i.test(message ?? "");
}

type LikeTarget = {
  /** Table that holds the like, and its id column. */
  likes: "likes" | "comment_likes";
  idColumn: "post_id" | "comment_id";
  /** Table that holds the liked thing, read for its author. */
  parent: "posts" | "comments";
  id: string;
  /** The author the screen already knows, for a post a block hides. */
  authorId?: string | null;
};

/**
 * The database refused a like on a policy. Work out what is true before
 * saying anything: an already-saved like is a success, a real block says
 * so, and anything else is a calm try-again.
 */
async function refusedLike(supabase: SupabaseClient, userId: string, target: LikeTarget): Promise<SyncLikeResult> {
  const saved = await supabase
    .from(target.likes)
    .select(target.idColumn)
    .eq(target.idColumn, target.id)
    .eq("user_id", userId)
    .maybeSingle();
  if (!saved.error && saved.data) return { ok: true, likeCount: null, liked: true };

  const parent = await supabase.from(target.parent).select("user_id").eq("id", target.id).maybeSingle();
  const found = (parent.data as { user_id?: unknown } | null)?.user_id;
  const hinted = isUuid(target.authorId ?? "") ? target.authorId : null;
  const authorId = typeof found === "string" ? found : hinted;
  return { ok: false, error: await permissionErrorMessage(supabase, userId, authorId) };
}

/** Write one post like or unlike as the signed-in user, then read the count. */
export async function writePostLike(
  supabase: SupabaseClient,
  userId: string,
  input: { postId: string; liked: boolean; authorId?: string | null },
): Promise<SyncLikeResult> {
  if (input.liked) {
    const { error } = await supabase.from("likes").insert({
      post_id: input.postId,
      user_id: userId,
    });
    if (error && error.code !== "23505") {
      if (missingLikesRelation(error)) {
        return { ok: true, likeCount: null, liked: true, fallback: true };
      }
      if (likeLimited(error.message)) return { ok: false, error: LIKE_LIMIT_MESSAGE };
      if (!isPermissionError(error)) return { ok: false, error: error.message };
      const refused = await refusedLike(supabase, userId, {
        likes: "likes",
        idColumn: "post_id",
        parent: "posts",
        id: input.postId,
        authorId: input.authorId,
      });
      if (!refused.ok) return refused;
    }
  } else {
    const { error } = await supabase
      .from("likes")
      .delete()
      .eq("post_id", input.postId)
      .eq("user_id", userId);
    if (error) {
      if (missingLikesRelation(error)) {
        return { ok: true, likeCount: null, liked: false, fallback: true };
      }
      if (likeLimited(error.message)) return { ok: false, error: LIKE_LIMIT_MESSAGE };
      return { ok: false, error: error.message };
    }
  }

  const { data, error } = await supabase
    .from("posts")
    .select("like_count")
    .eq("id", input.postId)
    .maybeSingle();
  if (error || !data) return { ok: true, likeCount: null, liked: input.liked };
  return { ok: true, likeCount: readLikeCount(data.like_count) ?? null, liked: input.liked };
}

/**
 * Write one reply like or unlike to comment_likes. Reply ids are comment
 * ids, which the likes table's foreign key rejects, so they get their own
 * table. `fallback: true` when comment_likes is not installed yet: the
 * device keeps the heart (see viewerLikes).
 */
export async function writeReplyLike(
  supabase: SupabaseClient,
  userId: string,
  input: { commentId: string; liked: boolean; authorId?: string | null },
): Promise<SyncLikeResult> {
  if (input.liked) {
    const { error } = await supabase.from("comment_likes").insert({
      comment_id: input.commentId,
      user_id: userId,
    });
    if (error && error.code !== "23505") {
      if (missingLikesRelation(error)) {
        return { ok: true, likeCount: null, liked: true, fallback: true };
      }
      if (likeLimited(error.message)) return { ok: false, error: LIKE_LIMIT_MESSAGE };
      if (!isPermissionError(error)) return { ok: false, error: error.message };
      return refusedLike(supabase, userId, {
        likes: "comment_likes",
        idColumn: "comment_id",
        parent: "comments",
        id: input.commentId,
        authorId: input.authorId,
      });
    }
  } else {
    const { error } = await supabase
      .from("comment_likes")
      .delete()
      .eq("comment_id", input.commentId)
      .eq("user_id", userId);
    if (error) {
      if (missingLikesRelation(error)) {
        return { ok: true, likeCount: null, liked: false, fallback: true };
      }
      return { ok: false, error: error.message };
    }
  }
  return { ok: true, likeCount: null, liked: input.liked };
}
