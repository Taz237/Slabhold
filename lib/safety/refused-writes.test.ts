import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { remoteSendMessage } from "@/lib/social/dm-actions";
import { remoteAddComment, remoteToggleFollow, remoteToggleRepost } from "@/lib/social/remote";
import { BLOCKED_INTERACTION } from "./block";
import { TRY_AGAIN } from "./permission-error";

const RLS = { code: "42501", message: "new row violates row-level security policy" };

/**
 * Every insert is refused the way a policy refuses it. `blocked` is what
 * can_interact answers once the app asks whether a real block exists:
 * "late" means the block landed after the first check, "failed" means the
 * check itself errored.
 */
function refusingClient(blocked: boolean | "late" | "failed") {
  let rpcCalls = 0;
  const supabase = {
    async rpc() {
      rpcCalls += 1;
      if (blocked === "failed") return { data: null, error: { code: "08006", message: "connection lost" } };
      if (blocked === "late") return { data: rpcCalls === 1, error: null };
      return { data: !blocked, error: null };
    },
    from() {
      const chain = {
        insert: () => Promise.resolve({ error: RLS }),
        select: () => chain,
        eq: () => chain,
        maybeSingle: () => Promise.resolve({ data: null, error: null }),
      };
      return chain;
    },
  };
  return supabase as unknown as SupabaseClient;
}

describe("a refused write only names a block when one exists", () => {
  it("follow: no block shows the try-again message", async () => {
    const result = await remoteToggleFollow(refusingClient(false), "u1", "u2", false);
    assert.equal(result.error, TRY_AGAIN);
  });

  it("follow: a real block still shows the block message", async () => {
    assert.equal((await remoteToggleFollow(refusingClient(true), "u1", "u2", false)).error, BLOCKED_INTERACTION);
    assert.equal((await remoteToggleFollow(refusingClient("late"), "u1", "u2", false)).error, BLOCKED_INTERACTION);
  });

  it("follow: already following, from another phone, is a success and sends no second notice", async () => {
    const tables: string[] = [];
    const supabase = {
      rpc: async () => ({ data: true, error: null }),
      from(table: string) {
        tables.push(table);
        return { insert: async () => ({ error: { code: "23505", message: "duplicate key value" } }) };
      },
    } as unknown as SupabaseClient;
    assert.deepEqual(await remoteToggleFollow(supabase, "u1", "u2", false), {});
    assert.deepEqual(tables, ["follows"]);
  });

  it("follow: a block check that fails is not shown as a block", async () => {
    const result = await remoteToggleFollow(refusingClient("failed"), "u1", "u2", false);
    assert.equal(result.error, TRY_AGAIN);
  });

  it("repost: no block shows the try-again message, a real block the block message", async () => {
    const input = { userId: "u1", postId: "p1", authorId: "u2", preview: "", reposted: false };
    assert.equal((await remoteToggleRepost(refusingClient(false), input)).error, TRY_AGAIN);
    assert.equal((await remoteToggleRepost(refusingClient(true), input)).error, BLOCKED_INTERACTION);
  });

  it("reply: no block shows the try-again message, a real block the block message", async () => {
    assert.equal((await remoteAddComment(refusingClient(false), "u1", "p1", "nice card", "u2")).error, TRY_AGAIN);
    assert.equal((await remoteAddComment(refusingClient("late"), "u1", "p1", "nice card", "u2")).error, BLOCKED_INTERACTION);
  });

  it("message: no block shows the try-again message, a real block the block message", async () => {
    assert.equal((await remoteSendMessage(refusingClient(false), "u1", "u2", "hey")).error, TRY_AGAIN);
    assert.equal((await remoteSendMessage(refusingClient("late"), "u1", "u2", "hey")).error, BLOCKED_INTERACTION);
  });
});
