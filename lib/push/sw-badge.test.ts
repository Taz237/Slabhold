import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import vm from "node:vm";

/** Runs public/sw.js with a fake worker scope and delivers one push to it. */
async function push(payload: Record<string, unknown>) {
  const calls: string[] = [];
  const shown: { title: string; options: Record<string, unknown> }[] = [];
  const listeners = new Map<string, (event: unknown) => void>();
  const scope = {
    location: { origin: "https://slabhold.app" },
    navigator: {
      userAgent: "test",
      setAppBadge: async (count: number) => void calls.push(`set:${count}`),
      clearAppBadge: async () => void calls.push("clear"),
    },
    clients: { matchAll: async () => [], claim: async () => undefined },
    registration: {
      showNotification: async (title: string, options: Record<string, unknown>) => void shown.push({ title, options }),
    },
    skipWaiting: () => undefined,
    addEventListener: (type: string, listener: (event: unknown) => void) => void listeners.set(type, listener),
  };
  vm.runInNewContext(readFileSync(join(process.cwd(), "public/sw.js"), "utf8"), { self: scope, URL });
  let done: Promise<unknown> = Promise.resolve();
  listeners.get("push")!({
    data: { json: () => payload, text: () => JSON.stringify(payload) },
    waitUntil: (work: Promise<unknown>) => {
      done = work;
    },
  });
  await done;
  return { calls, shown };
}

const base = { v: 1, title: "Slabhold", tag: "t", url: "/posts/p1", renotify: true, ts: 1, icon: "/icons/icon-192.png" };

describe("service worker: the app badge", () => {
  it("leaves the badge alone for a followed-post push, and still shows it", async () => {
    const { calls, shown } = await push({ ...base, kind: "post", badge: 0, body: "@cardboardking posted a new pickup" });
    assert.deepEqual(calls, []);
    assert.equal(shown.length, 1);
    assert.equal(shown[0]!.options.body, "@cardboardking posted a new pickup");
  });

  it("keeps recap and card moved as they were", async () => {
    assert.deepEqual((await push({ ...base, kind: "recap", badge: 0, body: "x" })).calls, ["clear"]);
    assert.deepEqual((await push({ ...base, kind: "moved", badge: 0, body: "x" })).calls, ["clear"]);
  });

  it("still sets the unread count for social pushes", async () => {
    assert.deepEqual((await push({ ...base, kind: "like", badge: 4, body: "x" })).calls, ["set:4"]);
  });
});
