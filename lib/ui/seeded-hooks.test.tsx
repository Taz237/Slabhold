import "@/lib/test/server-only-stub";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { act, createElement, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { installDom } from "@/lib/test/dom";
import { usePagedTimeline } from "@/components/use-paged-timeline";
import { seedsViewer } from "@/lib/auth/route-access";
import { preloadOnHint } from "@/lib/auth/session-hint";
import type { HomeSeedPage } from "@/lib/social/home-seed";
import type { Post } from "@/lib/social/types";
import { useCardValues } from "@/lib/value/use-card-values";
import type { CardValueResult } from "@/lib/value/types";

installDom();

let root: Root | null = null;
let host: HTMLElement;
const realFetch = globalThis.fetch;
let fetched: string[] = [];

beforeEach(() => {
  if (root) act(() => root!.unmount());
  document.body.innerHTML = "";
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  fetched = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    fetched.push(String(input));
    return new Response(JSON.stringify({ values: {} }), { status: 200 });
  }) as typeof fetch;
});

afterEach(() => {
  globalThis.fetch = realFetch;
  delete document.documentElement.dataset.session;
});

describe("which screens the server draws for a signed-in viewer", () => {
  it("is Home, Collection, and a card page, nothing else", () => {
    assert.equal(seedsViewer("/"), true);
    assert.equal(seedsViewer("/collection"), true);
    assert.equal(seedsViewer("/cards/0000-1"), true);
    assert.equal(seedsViewer("/cards/new"), false);
    assert.equal(seedsViewer("/cards/0000-1/edit"), false);
    assert.equal(seedsViewer("/notifications"), false);
    assert.equal(seedsViewer("/u/ada"), false);
  });

  it("keeps the early signed-in preloads for every other screen", () => {
    document.documentElement.dataset.session = "";
    window.history.replaceState(null, "", "/notifications");
    assert.equal(preloadOnHint(), true);
    window.history.replaceState(null, "", "/collection");
    assert.equal(preloadOnHint(), false);
    delete document.documentElement.dataset.session;
    window.history.replaceState(null, "", "/notifications");
    assert.equal(preloadOnHint(), false);
  });
});

describe("card values the server already read", () => {
  const value = { value: 120 } as unknown as CardValueResult;

  function Values({ ids, initial }: { ids: string[]; initial?: Parameters<typeof useCardValues>[1] }) {
    const result = useCardValues(ids, initial);
    return createElement("span", null, `${result.loading ? "loading" : "ready"}:${result.values.size}`);
  }

  it("draws them at once and doesn't ask again", async () => {
    await act(async () => {
      root!.render(createElement(Values, { ids: ["b", "a"], initial: { key: "a,b", values: { a: value } } }));
    });
    assert.equal(host.textContent, "ready:1");
    assert.deepEqual(fetched, []);
  });

  it("prices that are too old show as loading until they are read again, and a failed read leaves none", async () => {
    let answer: () => Promise<Response> = async () => Response.json({ values: { a: value } });
    globalThis.fetch = (async (input: RequestInfo | URL) => (fetched.push(String(input)), answer())) as typeof fetch;
    let reread: (ms: number) => void = () => {};
    const seen: string[] = [];
    const ids = ["a"];
    function Priced() {
      const result = useCardValues(ids);
      useEffect(() => {
        reread = result.rereadOlderThan;
      });
      const line = `${result.loading ? "loading" : "ready"}:${result.values.size}`;
      seen.push(line);
      return createElement("span", null, line);
    }
    await act(async () => root!.render(createElement(Priced)));
    assert.equal(host.textContent, "ready:1");
    await act(async () => reread(60_000));
    assert.equal(fetched.length, 1, "just read: still good");

    const realNow = Date.now;
    Date.now = () => realNow() + 61_000;
    try {
      let land = () => {};
      answer = () => new Promise((resolve) => (land = () => resolve(Response.json({ values: { a: value } }))));
      seen.length = 0;
      await act(async () => reread(60_000));
      assert.equal(host.textContent, "loading:0", "the old price is off the screen at once");
      assert.equal(seen.includes("ready:0"), false, "never a frame that says there is no price");
      await act(async () => reread(60_000));
      assert.equal(fetched.length, 2, "one read at a time");
      await act(async () => land());
      assert.equal(host.textContent, "ready:1");
      Date.now = () => realNow() + 200_000;
      answer = async () => new Response("", { status: 429 });
      await act(async () => reread(60_000));
      assert.equal(host.textContent, "ready:0", "no price, not the old one");
      answer = async () => Response.json({ values: { a: value } });
      await act(async () => reread(60_000));
      assert.equal(host.textContent, "ready:1", "the next return asks again");
    } finally {
      Date.now = realNow;
    }
  });

  it("asks as before when the ids differ from what the server read", async () => {
    await act(async () => {
      root!.render(createElement(Values, { ids: ["a", "c"], initial: { key: "a,b", values: { a: value } } }));
    });
    assert.equal(fetched.length, 1);
    assert.match(fetched[0] ?? "", /ids=a%2Cc/);
  });
});

describe("a timeline page the server already read", () => {
  const post: Post = {
    id: "p1",
    authorId: "a1",
    body: "Pulled a 10",
    imageDataUrl: null,
    card: null,
    quotedPostId: null,
    createdAt: "2026-10-29T12:00:00.000Z",
  };

  function page(token: string): HomeSeedPage {
    return {
      items: [{ key: "post:p1", post, at: post.createdAt, repostedBy: null }],
      posts: [post],
      relatedPosts: [],
      profiles: [],
      hasMore: true,
      nextCursor: null,
      likes: [],
      token,
    };
  }

  function Timeline({ initial, remembered, viewerId, keepStale }: { initial: HomeSeedPage | null; remembered: string[]; viewerId: string; keepStale?: boolean }) {
    const result = usePagedTimeline({
      enabled: true,
      scope: "public",
      viewerId,
      refreshKey: 0,
      initial,
      keepStale,
      rememberPosts: (posts) => remembered.push(...posts.map((item) => item.id)),
    });
    return createElement("span", null, `${result.loading ? "loading" : "ready"}:${result.items.length}${result.stale ? ":read again" : ""}`);
  }

  it("Home after a longer gap draws the last posts at once and asks to be read again. Other timelines load as before", () => {
    const remembered: string[] = [];
    const again = (viewerId: string, keepStale: boolean, minutes: number) => {
      const realNow = Date.now;
      act(() => root!.unmount());
      root = createRoot(host);
      Date.now = () => realNow() + minutes * 60_000;
      try {
        act(() => root!.render(createElement(Timeline, { initial: null, remembered, viewerId, keepStale })));
      } finally {
        Date.now = realNow;
      }
      return host.textContent;
    };
    act(() => root!.render(createElement(Timeline, { initial: page("s1"), remembered, viewerId: "s1", keepStale: true })));
    assert.equal(again("s1", true, 2), "ready:1", "a short trip: as it was");
    assert.equal(again("s1", true, 20), "ready:1:read again");
    assert.equal(again("s1", true, 55), "ready:1:read again", "putting old posts back up doesn't make them new");
    assert.equal(again("s1", true, 70), "loading:0", "too old to be worth a look");
    act(() => root!.unmount());
    root = createRoot(host);
    act(() => root!.render(createElement(Timeline, { initial: page("s2"), remembered, viewerId: "s2" })));
    assert.equal(again("s2", false, 20), "loading:0");
  });

  it("draws the server's page at once, whatever the phone's clock says, and hands its posts to the provider", () => {
    const remembered: string[] = [];
    const realNow = Date.now;
    Date.now = () => realNow() + 365 * 24 * 60 * 60 * 1000;
    try {
      act(() => root!.render(createElement(Timeline, { initial: page("t1"), remembered, viewerId: "v1" })));
    } finally {
      Date.now = realNow;
    }
    assert.equal(host.textContent, "ready:1");
    assert.deepEqual(remembered, ["p1"]);
  });

  it("loads fresh when the same server page comes back on a later mount", () => {
    const remembered: string[] = [];
    act(() => root!.render(createElement(Timeline, { initial: page("t2"), remembered, viewerId: "v2" })));
    act(() => root!.unmount());
    root = createRoot(host);
    act(() => root!.render(createElement(Timeline, { initial: page("t2"), remembered, viewerId: "v3" })));
    assert.equal(host.textContent, "loading:0");
  });
});
