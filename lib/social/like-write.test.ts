import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { BLOCKED_INTERACTION } from "@/lib/safety/block";
import { TRY_AGAIN } from "@/lib/safety/permission-error";
import { writePostLike, writeReplyLike } from "./like-write";

const ME = "22222222-2222-4222-8222-222222222222";
const AUTHOR = "11111111-1111-4111-8111-111111111111";
const POST = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const REPLY = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const RLS = { code: "42501", message: 'new row violates row-level security policy for table "likes"' };

type Row = Record<string, unknown>;
type DbError = { code?: string; message?: string };

/**
 * A tiny in-memory database: likes and comment_likes keep one row per
 * (target, user), the way the primary keys do. `refuse` makes the next
 * inserts fail the way a policy would. `blocked` is what can_interact knows.
 */
function fakeDb(options: { blocked?: boolean; refuse?: number; saveBeforeRefusing?: boolean; postVisible?: boolean } = {}) {
  const tables: Record<string, Row[]> = {
    likes: [],
    comment_likes: [],
    posts: options.postVisible === false ? [] : [{ id: POST, user_id: AUTHOR, like_count: 0 }],
    comments: [{ id: REPLY, user_id: AUTHOR }],
  };
  let refusals = options.refuse ?? 0;
  let rpcCalls = 0;
  const matches = (row: Row, filters: [string, unknown][]) => filters.every(([key, value]) => row[key] === value);
  const supabase = {
    async rpc(_fn: string, args: { other: string }) {
      rpcCalls += 1;
      return { data: !(options.blocked && args.other === AUTHOR), error: null };
    },
    from(table: string) {
      const rows = tables[table];
      return {
        async insert(row: Row): Promise<{ error: DbError | null }> {
          const key = table === "likes" ? "post_id" : "comment_id";
          const exists = rows.some((item) => item[key] === row[key] && item.user_id === row.user_id);
          if (refusals > 0) {
            refusals -= 1;
            if (options.saveBeforeRefusing && !exists) rows.push(row);
            return { error: RLS };
          }
          if (exists) return { error: { code: "23505", message: "duplicate key" } };
          rows.push(row);
          if (table === "likes") tables.posts.forEach((post) => (post.like_count = tables.likes.length));
          return { error: null };
        },
        delete() {
          const filters: [string, unknown][] = [];
          const chain = {
            eq(key: string, value: unknown) {
              filters.push([key, value]);
              return chain;
            },
            then(resolve: (value: { error: null }) => void) {
              tables[table] = rows.filter((row) => !matches(row, filters));
              if (table === "likes") tables.posts.forEach((post) => (post.like_count = tables.likes.length));
              resolve({ error: null });
            },
          };
          return chain;
        },
        select() {
          const filters: [string, unknown][] = [];
          const chain = {
            eq(key: string, value: unknown) {
              filters.push([key, value]);
              return chain;
            },
            async maybeSingle() {
              return { data: rows.find((row) => matches(row, filters)) ?? null, error: null };
            },
          };
          return chain;
        },
      };
    },
  };
  return {
    supabase: supabase as unknown as SupabaseClient,
    likes: () => tables.likes.length,
    replyLikes: () => tables.comment_likes.length,
    rpcCalls: () => rpcCalls,
  };
}

describe("writePostLike", () => {
  it("a permission error with no block shows the try-again message", async () => {
    const db = fakeDb({ refuse: 1 });
    const result = await writePostLike(db.supabase, ME, { postId: POST, liked: true });
    assert.deepEqual(result, { ok: false, error: TRY_AGAIN });
    assert.equal(db.likes(), 0);
  });

  it("a real block still shows the block message", async () => {
    const db = fakeDb({ refuse: 1, blocked: true });
    const result = await writePostLike(db.supabase, ME, { postId: POST, liked: true });
    assert.deepEqual(result, { ok: false, error: BLOCKED_INTERACTION });
  });

  it("a block that hides the post is still found from the author the screen knows", async () => {
    const db = fakeDb({ refuse: 1, blocked: true, postVisible: false });
    const result = await writePostLike(db.supabase, ME, { postId: POST, liked: true, authorId: AUTHOR });
    assert.deepEqual(result, { ok: false, error: BLOCKED_INTERACTION });
  });

  it("a double-tap like saves once and shows no error", async () => {
    const db = fakeDb();
    const first = await writePostLike(db.supabase, ME, { postId: POST, liked: true });
    const second = await writePostLike(db.supabase, ME, { postId: POST, liked: true });
    assert.deepEqual(first, { ok: true, likeCount: 1, liked: true });
    assert.deepEqual(second, { ok: true, likeCount: 1, liked: true });
    assert.equal(db.likes(), 1);
  });

  it("a like then a quick unlike shows no error", async () => {
    const db = fakeDb();
    await writePostLike(db.supabase, ME, { postId: POST, liked: true });
    const result = await writePostLike(db.supabase, ME, { postId: POST, liked: false });
    assert.deepEqual(result, { ok: true, likeCount: 0, liked: false });
  });

  it("a refused like that is already saved keeps the heart on, with no error", async () => {
    const db = fakeDb({ refuse: 1, saveBeforeRefusing: true });
    const result = await writePostLike(db.supabase, ME, { postId: POST, liked: true });
    assert.equal(result.ok, true);
    assert.equal(result.ok && result.liked, true);
    assert.equal(db.rpcCalls(), 0);
  });
});

describe("writeReplyLike", () => {
  it("a permission error with no block shows the try-again message", async () => {
    const db = fakeDb({ refuse: 1 });
    const result = await writeReplyLike(db.supabase, ME, { commentId: REPLY, liked: true });
    assert.deepEqual(result, { ok: false, error: TRY_AGAIN });
  });

  it("a real block still shows the block message", async () => {
    const db = fakeDb({ refuse: 1, blocked: true });
    const result = await writeReplyLike(db.supabase, ME, { commentId: REPLY, liked: true });
    assert.deepEqual(result, { ok: false, error: BLOCKED_INTERACTION });
  });

  it("a double-tap like saves once and shows no error", async () => {
    const db = fakeDb();
    await writeReplyLike(db.supabase, ME, { commentId: REPLY, liked: true });
    const second = await writeReplyLike(db.supabase, ME, { commentId: REPLY, liked: true });
    assert.deepEqual(second, { ok: true, likeCount: null, liked: true });
    assert.equal(db.replyLikes(), 1);
  });
});
