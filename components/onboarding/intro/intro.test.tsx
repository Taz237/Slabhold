import "@/lib/test/server-only-stub";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { afterEach, beforeEach, describe, it } from "node:test";
import { act, createElement, type ReactNode } from "react";
import { installDom } from "@/lib/test/dom";

const { win, state } = installDom();
for (const name of ["HTMLInputElement", "MutationObserver"] as const) {
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value: win[name] });
}

const require = createRequire(process.cwd() + "/package.json");
const { AppRouterContext } = require("next/dist/shared/lib/app-router-context.shared-runtime") as {
  AppRouterContext: { Provider: (props: { value: unknown; children?: ReactNode }) => ReactNode };
};
const { PathnameContext } = require("next/dist/shared/lib/hooks-client-context.shared-runtime") as {
  PathnameContext: { Provider: (props: { value: unknown; children?: ReactNode }) => ReactNode };
};

const router = { back() {}, forward() {}, refresh() {}, hmrRefresh() {}, push() {}, replace() {}, prefetch() {} };
const KEY = "slabhold.intro.seen.user-ada";

const ada = {
  id: "user-ada",
  username: "ada",
  displayName: "Ada",
  bio: "",
  avatarDataUrl: null,
  accent: "#7C3AED",
  createdAt: new Date().toISOString(),
};

function social() {
  return {
    ready: true,
    mode: "local",
    user: ada,
    blockedIds: [],
    suggestions: [],
    refreshSuggestions() {},
    followMany: async () => ({}),
    isFollowing: () => false,
    toggleFollow: async () => ({}),
    followingCount: () => 0,
    follows,
  };
}

/** Who Ada follows. */
let follows: { followerId: string; followingId: string }[] = [];

let unmounts: (() => void)[] = [];

async function render(node: ReactNode) {
  const { SocialContext } = await import("@/components/social-provider");
  const { CollectionContext } = await import("@/components/collection-provider");
  const { createRoot } = await import("react-dom/client");
  const host = win.document.createElement("div");
  win.document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(
      createElement(
        AppRouterContext.Provider,
        { value: router },
        createElement(
          PathnameContext.Provider,
          { value: "/" },
          createElement(
            SocialContext.Provider,
            { value: social() as never },
            createElement(CollectionContext.Provider, { value: { ready: true, cards: [], syncError: null } as never }, node),
          ),
        ),
      ),
    );
  });
  // The intro is its own lazy chunk.
  for (let tries = 0; tries < 20; tries += 1) {
    await act(async () => new Promise((resolve) => setTimeout(resolve, 5)));
    if (!win.document.querySelector("[data-intro-loading]")) break;
  }
  unmounts.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  return host;
}

type Alerts = { canAsk: (userId: string) => Promise<boolean>; turnOn: (userId: string) => Promise<boolean> };

/** A phone that can be asked, by default. Counts what the screen called. */
function alerts(over: Partial<Alerts> = {}) {
  const calls = { canAsk: 0, turnOn: 0 };
  const value: Alerts = {
    canAsk: async (userId) => ((calls.canAsk += 1), over.canAsk ? over.canAsk(userId) : true),
    turnOn: async (userId) => ((calls.turnOn += 1), over.turnOn ? over.turnOn(userId) : true),
  };
  return { value, calls };
}

async function mountIntro(onEnd: () => void = () => {}, using: Alerts = alerts().value) {
  const { default: OnboardingIntro } = await import("@/components/onboarding/intro/intro");
  return render(createElement(OnboardingIntro, { userId: ada.id, onEnd, alerts: using }));
}

function intro() {
  return win.document.querySelector<HTMLElement>("[data-onboarding-intro]");
}

function setupHeading() {
  return win.document.querySelector("[data-first-run] h2")?.textContent ?? null;
}

function button(name: string) {
  const found = [...win.document.querySelectorAll<HTMLElement>("button")].find(
    (node) => node.getAttribute("aria-label") === name || node.textContent?.trim() === name,
  );
  assert.ok(found, `button ${name}`);
  return found;
}

async function click(name: string) {
  const target = button(name);
  await act(async () => target.click());
}

async function key(name: string) {
  await act(async () => {
    win.document.dispatchEvent(new win.KeyboardEvent("keydown", { key: name, bubbles: true }));
  });
}

async function settle(ms = 300) {
  await act(async () => new Promise((resolve) => setTimeout(resolve, ms)));
}

/** Inside the iPhone app, or back on the website. */
function nativeApp(on: boolean) {
  const host = win as unknown as { Capacitor?: unknown };
  if (on) host.Capacitor = { isNativePlatform: () => true };
  else delete host.Capacitor;
}

beforeEach(async () => {
  const { resetOnboarding } = await import("@/lib/onboarding/store");
  resetOnboarding();
  win.localStorage.clear();
});

afterEach(() => {
  for (const unmount of unmounts) unmount();
  unmounts = [];
  state.reducedMotion = false;
  follows = [];
  nativeApp(false);
});

describe("onboarding intro, in the setup", () => {
  it("is gone on the website: a new account starts on What do you collect?", async () => {
    const { FirstRunSetup } = await import("@/components/onboarding/first-run-setup");
    await render(createElement(FirstRunSetup));
    assert.equal(intro(), null);
    assert.equal(win.document.querySelector("[data-intro-loading]"), null);
    assert.equal(setupHeading(), "What do you collect?");
  });

  it("in the iPhone app a new account starts on What do you collect? too: the ask waits", async () => {
    nativeApp(true);
    follows = [{ followerId: ada.id, followingId: "u-1" }];
    const { FirstRunSetup } = await import("@/components/onboarding/first-run-setup");
    await render(createElement(FirstRunSetup));
    assert.equal(intro(), null);
    assert.equal(setupHeading(), "What do you collect?");
    assert.equal(win.localStorage.getItem(KEY), null, "still to come");
  });

  it("skips the ask for someone who follows no one: only the updates account everyone starts with", async () => {
    nativeApp(true);
    follows = [{ followerId: ada.id, followingId: "6d31ab97-9162-4296-876d-9e0378872fce" }];
    win.localStorage.setItem("slabhold.setup.user-ada", "card");
    const { FirstRunSetup } = await import("@/components/onboarding/first-run-setup");
    await render(createElement(FirstRunSetup));
    await settle();
    assert.equal(intro(), null);
    assert.equal(setupHeading(), "Scan your first card");
    assert.equal(win.localStorage.getItem(KEY), null, "not used up: the later ask still can");
  });

  it("in the iPhone app without the push plugin it moves on to setup: nothing is called, nothing crashes", async () => {
    nativeApp(true);
    const { FirstRunSetup } = await import("@/components/onboarding/first-run-setup");
    follows = [{ followerId: ada.id, followingId: "u-1" }];
    win.localStorage.setItem("slabhold.setup.user-ada", "card");
    await render(createElement(FirstRunSetup));
    await settle();
    assert.equal(intro(), null);
    assert.equal(setupHeading(), "Scan your first card");
    assert.equal(win.localStorage.getItem(KEY), "1", "and it never comes back");
  });

  it("never shows for an account whose setup is done, or on the people step", async () => {
    nativeApp(true);
    const { FirstRunSetup } = await import("@/components/onboarding/first-run-setup");
    win.localStorage.setItem("slabhold.setup.user-ada", "done");
    await render(createElement(FirstRunSetup));
    assert.equal(intro(), null);
    assert.equal(win.localStorage.getItem(KEY), null);
    for (const unmount of unmounts) unmount();
    unmounts = [];
    win.localStorage.setItem("slabhold.setup.user-ada", "people");
    await render(createElement(FirstRunSetup));
    assert.equal(intro(), null);
  });

  it("only shows in the iPhone app", async () => {
    const { introShows } = await import("@/lib/onboarding/intro");
    const base = { setupShown: true, step: "card", seen: false, nativeApp: true, following: 1 };
    assert.equal(introShows(base), true);
    assert.equal(introShows({ ...base, nativeApp: false }), false);
    assert.equal(introShows({ ...base, seen: true }), false);
    assert.equal(introShows({ ...base, step: "people" }), false);
    assert.equal(introShows({ ...base, step: "collect" }), false);
    assert.equal(introShows({ ...base, following: 0 }), false);
    assert.equal(introShows({ ...base, setupShown: false }), false);
  });
});

describe("onboarding intro: one screen", () => {
  it("is a single screen: the alerts ask, with no dots, Back, Skip or Continue", async () => {
    await mountIntro();
    const node = intro()!;
    assert.equal(node.getAttribute("role"), "dialog");
    assert.equal(node.querySelector("h2")?.textContent, "Know when it matters");
    assert.equal(win.document.getElementById(node.getAttribute("aria-labelledby") ?? "")?.textContent, "Know when it matters");
    assert.deepEqual(
      [...node.querySelectorAll("button")].map((item) => item.textContent?.trim()),
      ["Turn on alerts", "Maybe later"],
    );
    assert.equal(node.querySelector('[role="progressbar"]'), null);
    assert.equal(win.document.activeElement?.textContent, "Turn on alerts", "focus starts on the main button");
    const title = node.querySelector("h2");
    assert.match(title?.className ?? "", /(^|\s)text-balance(\s|$)/);
    assert.match(title?.nextElementSibling?.className ?? "", /(^|\s)text-balance(\s|$)/);
  });

  it("Turn on alerts really asks, once, then hands over to setup", async () => {
    let answer: (on: boolean) => void = () => {};
    const { value, calls } = alerts({ turnOn: () => new Promise((resolve) => (answer = resolve)) });
    let ended = 0;
    await mountIntro(() => (ended += 1), value);
    await click("Turn on alerts");
    await click("Turn on alerts");
    assert.equal(calls.turnOn, 1, "a second tap while iOS is asking does nothing");
    assert.equal(ended, 0, "it waits for the answer");
    assert.equal(button("Turn on alerts").getAttribute("aria-busy"), "true");
    await act(async () => answer(true));
    await settle();
    assert.equal(ended, 1);
    assert.equal(win.localStorage.getItem(KEY), "1");
  });

  it("a no from iOS, or a plugin error, still moves on", async () => {
    for (const turnOn of [async () => false, async () => Promise.reject(new Error("plugin not implemented"))]) {
      win.localStorage.clear();
      let ended = 0;
      await mountIntro(() => (ended += 1), alerts({ turnOn }).value);
      await click("Turn on alerts");
      await settle();
      assert.equal(ended, 1);
      assert.equal(win.localStorage.getItem(KEY), "1");
      for (const unmount of unmounts) unmount();
      unmounts = [];
    }
  });

  for (const how of ["Maybe later", "Escape"] as const) {
    it(`${how} ends it in one go without asking`, async () => {
      const { value, calls } = alerts();
      let ended = 0;
      await mountIntro(() => (ended += 1), value);
      if (how === "Escape") await key("Escape");
      else await click(how);
      await settle();
      assert.equal(ended, 1);
      assert.equal(calls.turnOn, 0);
      assert.equal(win.localStorage.getItem(KEY), "1");
    });
  }

  it("is skipped when this phone can't be asked, or the check fails", async () => {
    for (const canAsk of [async () => false, async () => Promise.reject(new Error("offline"))]) {
      win.localStorage.clear();
      let ended = 0;
      await mountIntro(() => (ended += 1), alerts({ canAsk }).value);
      assert.equal(intro(), null);
      assert.equal(ended, 1);
      assert.equal(win.localStorage.getItem(KEY), "1");
      for (const unmount of unmounts) unmount();
      unmounts = [];
    }
  });

  it("never asks the browser for notifications", async () => {
    let asked = 0;
    const realNotification = (globalThis as { Notification?: unknown }).Notification;
    Object.defineProperty(globalThis, "Notification", {
      configurable: true,
      writable: true,
      value: { permission: "default", requestPermission: async () => ((asked += 1), "granted") },
    });
    try {
      await mountIntro();
      await click("Turn on alerts");
      await settle();
      assert.equal(asked, 0);
    } finally {
      Object.defineProperty(globalThis, "Notification", { configurable: true, writable: true, value: realNotification });
    }
  });

  it("shows no made-up people: no faces, no names, no handles, only icons and what happened", async () => {
    state.reducedMotion = true;
    await mountIntro();
    const node = intro()!;
    const { PERSONAS } = await import("@/components/landing/showcase/sample-data");
    for (const persona of Object.values(PERSONAS)) {
      assert.doesNotMatch(node.textContent ?? "", new RegExp(`${persona.handle}|${persona.name}`));
    }
    assert.doesNotMatch(node.textContent ?? "", /Sample/);
    assert.equal(node.querySelector('img[src*="avatars"]'), null, "no avatar photos");
    assert.deepEqual(
      [...node.querySelectorAll('[aria-label="Alerts you can get"] li')].map((item) => item.querySelector("p:last-child")?.textContent),
      ["New message", "New reply to your post", "Someone liked your pickup", "A collector followed you"],
    );
    for (const item of node.querySelectorAll('[aria-label="Alerts you can get"] li')) assert.ok(item.querySelector("svg"));
    assert.equal(node.querySelector("a"), null);
  });

  it("shows the final frame with reduced motion: no dust, every alert in place", async () => {
    state.reducedMotion = true;
    await mountIntro();
    assert.equal(intro()?.querySelector(".overflow-hidden.pointer-events-none"), null, "no dust");
    const banners = intro()?.querySelectorAll('[aria-label="Alerts you can get"] li') ?? [];
    assert.equal(banners.length, 4);
    assert.match(intro()?.textContent ?? "", /A collector followed you/);
  });
});
