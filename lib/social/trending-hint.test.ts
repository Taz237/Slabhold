import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { clearTrendingSession, loadTrendingPublic, trendingPublicSession } from "./trending";
import { TRENDING_EMPTY_KEY, TRENDING_HINT_SCRIPT, rememberTrendingOutcome } from "./trending-hint";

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
