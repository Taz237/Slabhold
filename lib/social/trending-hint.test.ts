import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { clearTrendingSession, loadTrendingPublic, trendingPublicSession } from "./trending";
import {
  TRENDING_EMPTY_KEY,
  TRENDING_HINT_SCRIPT,
  rememberTrendingOutcome,
  trendingUpFront,
  trendingUpFrontScript,
} from "./trending-hint";

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");

function fakeStorage(start: Record<string, string> = {}) {
  const data = new Map(Object.entries(start));
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
}

function runHint(storage: ReturnType<typeof fakeStorage> | null) {
  const root = { dataset: {} as Record<string, string> };
  const localStorage = storage ?? {
    getItem() {
      throw new Error("blocked");
    },
  };
  new Function("document", "localStorage", TRENDING_HINT_SCRIPT)({ documentElement: root }, localStorage);
  return root.dataset;
}

describe("trending rail: no jump when there is nothing trending", () => {
  it("tags <html> before the first paint when the rail was empty last time", () => {
    assert.equal(runHint(fakeStorage({ [TRENDING_EMPTY_KEY]: "1" })).trendingEmpty, "");
    assert.equal("trendingEmpty" in runHint(fakeStorage()), false);
    // Storage that throws (private mode): no tag, no error.
    assert.equal("trendingEmpty" in runHint(null), false);
  });

  it("remembers an empty rail, and forgets it once the rail shows", () => {
    const storage = fakeStorage();
    const root = { dataset: {} as Record<string, string | undefined> };
    rememberTrendingOutcome(false, storage, root);
    assert.equal(storage.getItem(TRENDING_EMPTY_KEY), "1");
    assert.equal(root.dataset.trendingEmpty, "");
    rememberTrendingOutcome(true, storage, root);
    assert.equal(storage.getItem(TRENDING_EMPTY_KEY), null);
    assert.equal("trendingEmpty" in root.dataset, false);
  });

  it("holds no space for the rail on a device that last saw it empty", () => {
    assert.match(
      read("app/globals.css"),
      /html\[data-trending-empty\] \[data-trending-skeleton\] \{\s*display: none;/,
    );
    const layout = read("app/layout.tsx");
    assert.match(layout, /__html: TRENDING_HINT_SCRIPT/);
    const client = read("components/trending-now.tsx");
    assert.match(client, /rememberTrendingOutcome\(/);
    // A failed request is not remembered as "nothing trending".
    assert.match(client, /if \(!waiting && !failed\) rememberTrendingOutcome\(drawn\)/);
  });
});

describe("trending rail: the answer is asked for early, once", () => {
  it("shares one request between the early start and the rail, and remembers the answer", async () => {
    clearTrendingSession();
    let calls = 0;
    const fetcher = async () => {
      calls += 1;
      return { ok: true, json: async () => ({ items: [] }) };
    };
    const [early, rail] = await Promise.all([
      loadTrendingPublic("/api/trending-now", fetcher),
      loadTrendingPublic("/api/trending-now", fetcher),
    ]);
    assert.equal(calls, 1);
    assert.deepEqual(early, []);
    assert.equal(rail, early);
    assert.deepEqual(trendingPublicSession(), []);
    // Known for the session: no request at all.
    await loadTrendingPublic("/api/trending-now", fetcher);
    assert.equal(calls, 1);
    clearTrendingSession();
  });

  it("does not remember a failed request, so the next ask tries again", async () => {
    clearTrendingSession();
    let calls = 0;
    const failing = async () => {
      calls += 1;
      return { ok: false, json: async () => ({}) };
    };
    await assert.rejects(loadTrendingPublic("/api/trending-now", failing));
    assert.equal(trendingPublicSession(), null);
    await assert.rejects(loadTrendingPublic("/api/trending-now", failing));
    assert.equal(calls, 2);
  });

  it("starts while Home is still loading, on For You only", () => {
    const feed = read("components/feed-view.tsx");
    const start = feed.indexOf('if (lane === "foryou") void loadTrendingPublic("/api/trending-now")');
    assert.ok(start > 0);
    // Before the loading screen returns, so it runs while the timeline waits.
    assert.ok(start < feed.indexOf("if (!ready) {"));
    assert.match(read("components/trending-now.tsx"), /loadTrendingPublic\("\/api\/trending-now"\)/);
  });
});

describe("trending rail: the server says up front whether anything is trending", () => {
  function runUpFront(script: string, start: Record<string, string> = {}) {
    const root = { dataset: { ...start } as Record<string, string> };
    new Function("document", script)({ documentElement: root });
    return root.dataset;
  }
  const ask = (over: Partial<Parameters<typeof trendingUpFront>[0]> = {}) =>
    trendingUpFront({ fullLoad: true, signedIn: true, read: async () => [], shows: (items) => items.length >= 3, ...over });

  it("holds no space when nothing is trending, on a device that has never opened Home", () => {
    assert.equal(runUpFront(trendingUpFrontScript(false)).trendingEmpty, "");
  });

  it("holds the space when something is trending, even if this device last saw it empty", () => {
    assert.equal("trendingEmpty" in runUpFront(trendingUpFrontScript(true), { trendingEmpty: "" }), false);
    assert.equal("trendingEmpty" in runUpFront(trendingUpFrontScript(true)), false);
  });

  it("answers from the rail's own read, by the rail's own minimum", async () => {
    assert.equal(await ask({ read: async () => [1, 2] }), trendingUpFrontScript(false));
    assert.equal(await ask({ read: async () => [1, 2, 3] }), trendingUpFrontScript(true));
  });

  it("asks nothing for a signed-out visitor or a visit from inside the app", async () => {
    let reads = 0;
    const read = async () => {
      reads += 1;
      return [];
    };
    assert.equal(await ask({ signedIn: false, read }), null);
    assert.equal(await ask({ fullLoad: false, read }), null);
    assert.equal(reads, 0);
  });

  it("says nothing when the read fails or is slow, so the page never waits on it", async () => {
    assert.equal(
      await ask({
        read: async () => {
          throw new Error("down");
        },
      }),
      null,
    );
    const started = Date.now();
    assert.equal(await ask({ read: () => new Promise((resolve) => setTimeout(() => resolve([1, 2, 3]), 400)), timeoutMs: 20 }), null);
    assert.ok(Date.now() - started < 300);
  });

  it("reads through the rail's cached read and adds no query of its own", () => {
    const server = read("lib/social/trending-up-front.ts");
    assert.match(server, /import "server-only";/);
    assert.match(server, /read: getTrendingNow/);
    assert.match(server, /shows: shouldShowTrending/);
    assert.doesNotMatch(server, /createSupabase|\.from\(|unstable_cache|\.rpc\(/);
    // Home draws it before the timeline, on a full page load only.
    const home = read("app/(app)/page.tsx");
    const gate = home.indexOf("<Suspense fallback={<HomeGate landing={null} />}>");
    const hint = home.indexOf("<TrendingUpFront />");
    assert.ok(hint > 0 && hint < gate);
    assert.ok(home.indexOf("if (await isRouterRequest()) return <HomeGate landing={landing} />;") < hint);
    // The strip itself is never skipped or hidden by this: only its placeholder's space changes.
    assert.doesNotMatch(read("app/globals.css"), /data-trending-empty\] \[data-trending-now\]/);
  });
});
