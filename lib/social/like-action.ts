"use server";

import { consumeLikeLimit, LIKE_LIMIT_MESSAGE } from "@/lib/comps/rate-limit";
import { createSupabaseServer } from "@/lib/supabase/server";
import { isUuid } from "@/lib/value/card-value-access";
import { writePostLike, writeReplyLike, type SyncLikeResult } from "./like-write";

type ServerClient = NonNullable<Awaited<ReturnType<typeof createSupabaseServer>>>;

/**
 * The verified user, read from the same client that then writes the like.
 * One client means the id that is checked and the login the database sees
 * can never come from two different copies of the session.
 */
async function signedInUserId(supabase: ServerClient): Promise<string | null> {
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user?.id) return null;
  return data.user.id;
}

/** Write one like or unlike after the hourly bucket. The screen updates first. */
export async function syncPostLike(input: {
  postId: string;
  liked: boolean;
  /** The post's author as the screen knows it, used only to check for a block. */
  authorId?: string | null;
}): Promise<SyncLikeResult> {
  const supabase = await createSupabaseServer();
  const userId = supabase ? await signedInUserId(supabase) : null;
  if (!userId) return { ok: false, error: "Log in to like posts." };
  if (!isUuid(input.postId)) return { ok: false, error: "That post could not be liked." };

  if (input.liked) {
    const allowed = await consumeLikeLimit(userId);
    if (!allowed) return { ok: false, error: LIKE_LIMIT_MESSAGE };
  }

  if (!supabase) return { ok: false, error: "Likes aren't available right now." };
  return writePostLike(supabase, userId, input);
}

/**
 * Write one reply like or unlike to comment_likes, after the same hourly
 * bucket as post likes (see writeReplyLike).
 */
export async function syncReplyLike(input: {
  commentId: string;
  liked: boolean;
  /** The reply's author as the screen knows it, used only to check for a block. */
  authorId?: string | null;
}): Promise<SyncLikeResult> {
  const supabase = await createSupabaseServer();
  const userId = supabase ? await signedInUserId(supabase) : null;
  if (!userId) return { ok: false, error: "Log in to like replies." };
  if (!isUuid(input.commentId)) return { ok: false, error: "That reply could not be liked." };

  if (input.liked) {
    const allowed = await consumeLikeLimit(userId);
    if (!allowed) return { ok: false, error: LIKE_LIMIT_MESSAGE };
  }

  if (!supabase) return { ok: true, likeCount: null, liked: input.liked, fallback: true };
  return writeReplyLike(supabase, userId, input);
}
