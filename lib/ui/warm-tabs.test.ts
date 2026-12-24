import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { WARM_GAP_MS, WARM_TABS, keepTabsWarm, warmsTab } from "./warm-tabs";
import { BOTTOM_NAV } from "./bottom-nav";

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");

function fakeHost() {
  const page = new Map<string, () => void>();
  const doc = new Map<string, () => void>();
  let idle: (() => void) | null = null;
  const document = {
    visibilityState: "visible",
    addEventListener: (type: string, listener: () => void) => void doc.set(type, listener),
    removeEventListener: (type: string) => void doc.delete(type),
  };
  const host = {
    document,
    addEventListener: (type: string, listener: () => void) => void page.set(type, listener),
    removeEventListener: (type: string) => void page.delete(type),
    requestIdleCallback: (work: () => void) => ((idle = work), 1),
    cancelIdleCallback: () => (idle = null),
    setTimeout: () => 0,
    clearTimeout: () => {},
  };
  return { host: host as unknown as Window, document, page, doc, idle: () => idle?.() };
}

describe("tabs fetched before the tap", () => {
  it("fetches Home, Scan and Collection whole at the first idle moment, not before", () => {
    const { host, page, idle } = fakeHost();
    const calls: unknown[] = [];
    keepTabsWarm({ prefetch: (href, options) => void calls.push([href, options?.kind]) }, { host, now: () => 0 });
    page.get("pointerdown")?.();
    assert.deepEqual(calls, [], "never competes with the first paint");
    idle();
    assert.deepEqual(calls, [["/", "full"], ["/scan", "full"], ["/collection", "full"]]);
  });

  it("keeps them fresh while the app is in use, and asks at most once per gap", () => {
    const { host, document, page, doc, idle } = fakeHost();
    let time = 0;
    let calls = 0;
    const stop = keepTabsWarm({ prefetch: () => void (calls += 1) }, { host, now: () => time });
    idle();
    assert.equal(calls, 3);
    page.get("scroll")?.();
    assert.equal(calls, 3, "too soon");
    time = WARM_GAP_MS;
    page.get("scroll")?.();
    assert.equal(calls, 6);
    time *= 3;
    document.visibilityState = "hidden";
    doc.get("visibilitychange")?.();
    assert.equal(calls, 6, "nothing in the background");
    document.visibilityState = "visible";
    doc.get("visibilitychange")?.();
    assert.equal(calls, 9, "back from the lock screen");
    stop();
    assert.equal(page.size + doc.size, 0, "every listener is gone");
  });

  it("covers bottom tabs only, and their links leave the fetching to it", () => {
    const tabs: readonly string[] = BOTTOM_NAV.map((tab) => tab.href);
    for (const href of WARM_TABS) assert.ok(tabs.includes(href), href);
    assert.equal(warmsTab("/face-off"), false, "Face-off's page holds the reader's day");
    const shell = read("components/app-shell.tsx");
    assert.match(shell, /keepTabsWarm\(router\) : undefined\), \[pathname, router, showsTabs\]\)/, "asked again on each new screen");
    assert.equal(shell.match(/prefetch=\{warmsTab\(tab\.href\) \? false : undefined\}/g)?.length, 2, "both kinds of tab link");
  });

  it("holds nothing about the reader in a page fetched ahead, and writes nothing", () => {
    const page = read("app/(app)/collection/page.tsx");
    const start = page.indexOf("if (await isRouterRequest())");
    const inApp = page.slice(start, page.indexOf("return (", start));
    assert.ok(start > 0 && inApp.includes("<Dashboard"));
    assert.doesNotMatch(inApp, /getAuthUser|saveTodaysSnapshot|accountCreatedAt/);
  });
});
