import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { installDom } from "@/lib/test/dom";
import { NAV_WAIT_MS, NAV_WAIT_TIMEOUT_MS, clearNavWait, startNavWait } from "./nav-wait";

installDom();
const read = (file: string) => readFileSync(join(process.cwd(), file), "utf8");
const showing = () => document.documentElement.dataset.navWait !== undefined;

beforeEach(() => {
  mock.timers.enable({ apis: ["setTimeout"] });
  window.history.replaceState(null, "", "/leaderboard?tab=week");
});
afterEach(() => {
  clearNavWait(document);
  delete document.documentElement.dataset.navPending;
  mock.timers.reset();
});

describe("the line for a page that takes a moment", () => {
  it("a quick page never shows it", () => {
    startNavWait(window, "/search");
    mock.timers.tick(NAV_WAIT_MS - 1);
    clearNavWait(document);
    mock.timers.tick(NAV_WAIT_MS);
    assert.equal(showing(), false);
  });

  it("a slow page shows it until the page lands", () => {
    startNavWait(window, "/search");
    mock.timers.tick(NAV_WAIT_MS);
    assert.equal(showing(), true);
    clearNavWait(document);
    assert.equal(showing(), false);
  });

  it("a page that never lands takes it down by itself", () => {
    startNavWait(window, "/search");
    mock.timers.tick(NAV_WAIT_MS);
    mock.timers.tick(NAV_WAIT_TIMEOUT_MS);
    assert.equal(showing(), false);
  });

  it("not for a tab or filter on the same page, another site, or a tap that already shows a skeleton", () => {
    startNavWait(window, "/leaderboard?tab=all");
    startNavWait(window, "https://example.test/x");
    startNavWait(window, "http://[");
    mock.timers.tick(NAV_WAIT_MS);
    assert.equal(showing(), false);
    startNavWait(window, "/posts/p1");
    document.documentElement.dataset.navPending = "post";
    mock.timers.tick(NAV_WAIT_MS);
    assert.equal(showing(), false);
  });

  it("the router starts it and the page's own commit ends it", () => {
    assert.match(read("instrumentation-client.ts"), /export function onRouterTransitionStart\(url: string\) \{\s*startNavWait\(window, url\);/);
    assert.match(read("components/nav-motion.tsx"), /const pending = clearPendingNav\(document\);\s*clearNavWait\(document\);/);
    const css = read("app/globals.css");
    const line = css.slice(css.indexOf("html[data-nav-wait]::before {"));
    assert.match(line.slice(0, line.indexOf("}")), /pointer-events: none/);
    assert.match(css, /prefers-reduced-motion: reduce\) \{\s*html\[data-nav-wait\]::before \{\s*transform: none;\s*animation: none;/);
  });
});
