import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { engagementKeys, keepLoadedEngagement, mergeEngagement, postIdsFromKeys } from "./engagement";
import type { PostComment, PostRepost } from "./types";

function comment(id: string, postId: string): PostComment {
  return { id, postId, authorId: "a", body: id, createdAt: `2026-10-30T00:00:0${id.length}.000Z` };
}

function repost(postId: string, userId: string): PostRepost {
  return { postId, userId, createdAt: "2026-10-30T00:00:00.000Z" };
}

describe("replies and reposts for posts loaded later", () => {
  it("keys each post once, and reads back the post ids", () => {
    const keys = engagementKeys(["b", "a", "a", ""]);
    assert.deepEqual(keys, ["post:a", "post:b"]);
    assert.deepEqual(postIdsFromKeys(keys), ["a", "b"]);
  });

  it("replaces those posts' replies and reposts with the fresh read, and leaves others", () => {
    const existing = {
      comments: [comment("old", "p1"), comment("keep", "p2")],
      reposts: [repost("p1", "gone"), repost("p2", "stays")],
    };
    const next = mergeEngagement(existing, ["p1"], {
      comments: [comment("new", "p1")],
      reposts: [repost("p1", "fresh")],
    });
    assert.deepEqual(next.comments.map((item) => item.id).sort(), ["keep", "new"]);
    assert.deepEqual(next.reposts.map((item) => `${item.postId}:${item.userId}`).sort(), ["p1:fresh", "p2:stays"]);
  });

  it("keeps a reply the viewer is still sending", () => {
    const sending = { ...comment("pending-1", "p1"), id: "pending-1" };
    const next = mergeEngagement({ comments: [sending], reposts: [] }, ["p1"], { comments: [], reposts: [] }, (id) =>
      id.startsWith("pending-"),
    );
    assert.deepEqual(next.comments.map((item) => item.id), ["pending-1"]);
  });
});

describe("a full reload keeps replies and reposts it did not read itself", () => {
  type Loaded = { user: { id: string } | null; comments: PostComment[]; reposts: PostRepost[] };
  type Reload = Loaded & { posts: { id: string }[]; homePosts: { id: string }[] };
  const viewer = { id: "viewer" };
  const reload = (comments: PostComment[], reposts: PostRepost[]): Reload => ({
    user: viewer,
    posts: [{ id: "feed-1" }],
    homePosts: [{ id: "feed-2" }],
    comments,
    reposts,
  });
  const reply = comment;

  it("rows for a post outside the reload stay: a profile's posts read before the reload landed", () => {
    const existing: Loaded = { user: viewer, comments: [reply("c1", "profile-1")], reposts: [repost("profile-1", "fan")] };
    const next = reload([reply("c2", "feed-1")], [repost("feed-2", "fan")]);
    const kept = keepLoadedEngagement(existing, next);
    assert.deepEqual(kept.comments.map((item) => item.id), ["c2", "c1"]);
    assert.deepEqual(kept.reposts.map((item) => item.postId), ["feed-2", "profile-1"]);
  });

  it("the reload's own posts are the reload's to answer: a deleted reply there goes", () => {
    const existing: Loaded = { user: viewer, comments: [reply("gone", "feed-1"), reply("gone-2", "feed-2")], reposts: [repost("feed-1", "fan")] };
    const next = reload([], []);
    assert.equal(keepLoadedEngagement(existing, next), next);
  });

  it("nothing to keep hands the reload back as it is", () => {
    const next = reload([reply("c2", "feed-1")], []);
    assert.equal(keepLoadedEngagement({ user: viewer, comments: [], reposts: [] }, next), next);
  });

  it("a new viewer starts from the reload alone", () => {
    const existing: Loaded = { user: { id: "someone-else" }, comments: [reply("c1", "profile-1")], reposts: [] };
    const next = reload([], []);
    assert.equal(keepLoadedEngagement(existing, next), next);
    assert.equal(keepLoadedEngagement({ ...existing, user: null }, next), next);
  });

  it("is what the provider lays every full reload over", () => {
    const provider = readFileSync(join(process.cwd(), "components/social-provider.tsx"), "utf8");
    assert.match(provider, /keepLoadedEngagement\(existing, keepLoadedProfiles\(existing, keepLoadedInbox\(existing, merged\)\)\)/);
  });
});
