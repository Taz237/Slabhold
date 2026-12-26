import "@/lib/test/server-only-stub";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, afterEach, describe, it } from "node:test";
import { act, createElement, type ReactNode } from "react";
import type { Root } from "react-dom/client";
import { CollectionContext } from "@/components/collection-provider";
import { SocialContext } from "@/components/social-provider";
import { installDom } from "@/lib/test/dom";

// The profile view arms idle timers; let them run out before the process ends.
after(() => new Promise((resolve) => setTimeout(resolve, 1500)));
const { win } = installDom();
(globalThis as { fetch?: unknown }).fetch = async () =>
  new Response(JSON.stringify({}), { status: 200, headers: { "content-type": "application/json" } });

const require = createRequire(process.cwd() + "/package.json");
type Provider = { Provider: (props: { value: unknown; children?: ReactNode }) => ReactNode };
const { AppRouterContext } = require("next/dist/shared/lib/app-router-context.shared-runtime") as { AppRouterContext: Provider };
const { PathnameContext, SearchParamsContext } = require("next/dist/shared/lib/hooks-client-context.shared-runtime") as {
  PathnameContext: Provider;
  SearchParamsContext: Provider;
};
const router = { back() {}, forward() {}, refresh() {}, push() {}, replace() {}, prefetch() {} };

const ME = { id: "me-fixture", username: "me", displayName: "Me", accent: "#7C3AED", createdAt: "2026-01-01T00:00:00Z" };
const THEM = { id: "them-fixture", username: "them", displayName: "Them Fixture", accent: "#7C3AED", createdAt: "2026-01-01T00:00:00Z" };

function social(extra: Record<string, unknown> = {}) {
  return {
    ready: true,
    mode: "supabase",
    user: ME,
    profiles: [ME, THEM],
    posts: [],
    reposts: [],
    notifications: [],
    publicCards: [],
    blockedIds: [],
    mutedIds: [],
    safetyAccounts: [],
    removedPostIds: new Set(),
    commentsFor: () => [],
    refresh: async () => [],
    requestPublicCards() {},
    rememberPosts() {},
    repliesBy: () => [],
    loadRepliesBy: async () => {},
    profileByUsername: (name: string) => (name === "me" ? ME : THEM),
    requestProfiles() {},
    profilesReady: () => true,
    profilesFailed: () => false,
    followerCount: () => 1,
    followingCount: () => 2,
    isFollowing: () => true,
    toggleFollow: async () => {},
    applySafetyChange() {},
    ...extra,
  } as never;
}

const collection = {
  ready: true,
  loaded: true,
  loadFailed: false,
  cards: [],
  syncError: null,
  getCard: () => undefined,
  reload: async () => [],
} as never;

let root: Root | null = null;
let host: HTMLElement | null = null;
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});

async function profile(username: string, extra: Record<string, unknown> = {}) {
  const { ProfileView } = await import("@/components/profile-view");
  const { createRoot } = await import("react-dom/client");
  host = win.document.createElement("div") as unknown as HTMLElement;
  win.document.body.appendChild(host as never);
  root = createRoot(host);
  const wrap = (P: Provider, value: unknown, child: ReactNode) => createElement(P.Provider, { value }, child);
  await act(async () => {
    root!.render(
      wrap(AppRouterContext, router,
        wrap(PathnameContext, `/u/${username}`,
          wrap(SearchParamsContext, new URLSearchParams(""),
            wrap(SocialContext as unknown as Provider, social(extra),
              wrap(CollectionContext as unknown as Provider, collection, createElement(ProfileView, { username })))))),
    );
  });
  const banner = host.querySelector("[data-profile-banner]")!;
  const row = host.querySelector("[data-profile-actions]");
  return { banner, row, more: host.querySelector('[aria-label="More"]') };
}
const labels = (row: Element | null) =>
  [...(row?.children ?? [])].map((el) => el.getAttribute("aria-label") ?? el.textContent);

describe("Profile header", () => {
  it("draws the initials circle over the banner, like a photo", async () => {
    await profile("them");
    const circle = host!.querySelector("[data-avatar-initials].h-24")!;
    assert.match(circle.className, /-mt-12/);
    // The banner is positioned, so a circle that isn't is painted under it.
    assert.match(circle.className, /(^|\s)relative(\s|$)/);
  });

  it("keeps share, Message and Following in one row, with the menu on the banner", async () => {
    const { banner, row, more } = await profile("them");
    assert.deepEqual(labels(row), ["Share Them Fixture", "Message", "Following"]);
    assert.ok(more && banner.contains(more), "the menu sits on the banner");
    assert.doesNotMatch(row!.className, /max-w-\[17rem\]/, "no cap narrower than the buttons");
  });

  it("still opens Report, Mute and Block from the banner", async () => {
    const { more } = await profile("them");
    await act(async () => {
      more!.dispatchEvent(new win.MouseEvent("click", { bubbles: true, cancelable: true }) as never);
    });
    const items = [...win.document.querySelectorAll('[role="menuitem"]')].map((el) => el.textContent);
    assert.deepEqual(items, ["Report user", "Mute @them", "Block @them"]);
  });

  it("keeps the menu for someone you blocked, so you can unblock", async () => {
    const { row, more } = await profile("them", { blockedIds: [THEM.id] });
    if (more) assert.ok(!row?.contains(more));
    assert.ok(more, "the menu is there");
  });

  it("shows no menu on your own profile or signed out", async () => {
    const own = await profile("me");
    assert.equal(own.more, null);
    act(() => root?.unmount());
    host?.remove();
    const out = await profile("them", { user: null });
    assert.equal(out.more, null);
    assert.deepEqual(labels(out.row), ["Share Them Fixture", "Message", "Follow"]);
  });

  it("holds the menu until the full load is in, like the other buttons", async () => {
    const { more, row } = await profile("them", { ready: false, screenReady: true });
    assert.ok(row?.hasAttribute("inert"));
    assert.ok(more?.closest("[inert]"));
  });
});
