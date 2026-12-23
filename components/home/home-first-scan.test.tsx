import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { act, createElement } from "react";
import { installDom } from "@/lib/test/dom";

const { win } = installDom();

const feedCard = (id: string, imageUrl: string | null) => ({
  id,
  href: `/i/${id}`,
  player: `Player ${id}`,
  yearLabel: "2024",
  setName: "Prizm",
  cardNumber: "1",
  parallel: "",
  serialRun: null,
  isRookie: false,
  isAuto: false,
  isRelic: false,
  conditionType: "graded",
  grade: "PSA 10",
  grader: "PSA",
  gradeValue: "10",
  imageUrl,
  accent: "#14B8A6",
  sport: "football",
  priceLabel: "",
  createdAt: "2026-11-28T00:00:00Z",
  owner: { id: "o", username: "o", displayName: "O", avatarUrl: null },
  likeCount: 0,
  commentCount: 0,
  source: "fresh",
});

let feedResponse: () => Response;
const fetched: string[] = [];
Object.defineProperty(globalThis, "fetch", {
  configurable: true,
  writable: true,
  value: async (url: unknown) => {
    fetched.push(String(url));
    return feedResponse();
  },
});

let mounted: { unmount: () => void }[] = [];
async function mount(element: ReturnType<typeof createElement>) {
  const { createRoot } = await import("react-dom/client");
  const host = win.document.createElement("div");
  win.document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(element);
  });
  // Let a fetch and its JSON settle.
  for (let i = 0; i < 3; i += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
  const handle = {
    host,
    unmount: () => {
      act(() => root.unmount());
      host.remove();
    },
  };
  mounted.push(handle);
  return handle;
}

beforeEach(() => {
  win.localStorage.clear();
  win.sessionStorage.clear();
  fetched.length = 0;
  feedResponse = () =>
    new Response(JSON.stringify({ cards: [feedCard("a", "https://img.test/a.webp"), feedCard("b", null)], nextOffset: null }), {
      status: 200,
    });
});

afterEach(() => {
  for (const item of mounted) item.unmount();
  mounted = [];
});

/** A fresh app launch: the same device storage, a new session. */
function newSession() {
  win.sessionStorage.clear();
}

async function banner(cardCount = 0) {
  const { FirstScanBanner } = await import("@/components/home/first-scan-banner");
  return mount(createElement(FirstScanBanner, { userId: "u1", cardCount, ready: true }));
}

const bannerOn = (host: HTMLElement) => host.querySelector('[data-slot="first-scan-banner"]');

describe("Not now lands on Home with something to browse", () => {
  it("shows Catalog cards and the leaderboard line, with no prompt", async () => {
    const { HomeBrowse } = await import("@/components/home/home-browse");
    const view = await mount(createElement(HomeBrowse));
    assert.deepEqual(fetched, ["/api/catalog/feed"], "the Catalog's own cached page, no price reads");
    const tiles = [...view.host.querySelectorAll<HTMLAnchorElement>('[data-slot="home-browse"] li a')];
    assert.deepEqual(tiles.map((a) => a.getAttribute("href")), ["/i/a", "/i/b"]);
    const img = view.host.querySelector("img");
    assert.equal(img?.getAttribute("loading"), "lazy");
    assert.ok(img?.getAttribute("width") && img.getAttribute("height"), "sized, no layout shift");
    // No photo: a designed tile in ink, never the card accent (this one is teal).
    assert.doesNotMatch(view.host.innerHTML, /14B8A6|teal/i);
    const leaderboard = [...view.host.querySelectorAll("a")].find((a) => a.getAttribute("href") === "/leaderboard");
    assert.equal(leaderboard?.textContent, "See what collectors are adding");
    assert.ok(view.host.querySelector('a[href="/face-off?tab=cards"]'), "See all opens everyone's cards");
    assert.doesNotMatch(view.host.textContent ?? "", /Scan/, "browsing only, no scan prompt");
  });

  it("keeps the leaderboard line when the Catalog can't load", async () => {
    feedResponse = () => new Response("{}", { status: 503 });
    const { HomeBrowse } = await import("@/components/home/home-browse");
    const view = await mount(createElement(HomeBrowse));
    assert.equal(view.host.querySelectorAll("li").length, 0);
    assert.ok(view.host.querySelector('a[href="/leaderboard"]'));
  });

  it("Home shows it for an account with no cards, in place of the old Add card row", () => {
    const feed = readFileSync(join(process.cwd(), "components/feed-view.tsx"), "utf8");
    assert.match(feed, /showWelcome \? <HomeBrowse \/> : null/);
    assert.match(feed, /const showWelcome =\s*Boolean\(user\) &&\s*!onboardingBusy &&\s*shouldShowFirstCardWelcome/);
  });
});

describe("first-scan banner on Home", () => {
  it("is not on the first visit, then shows on a later session", async () => {
    const first = await banner();
    assert.equal(bannerOn(first.host), null, "same visit as sign-up");
    first.unmount();
    mounted = [];
    newSession();
    const later = await banner();
    const section = bannerOn(later.host);
    assert.ok(section);
    assert.match(section.textContent ?? "", /Got your cards handy\? Scan your first one\./);
    assert.equal(section.querySelector("a")?.getAttribute("href"), "/scan");
    assert.ok(section.querySelector('button[aria-label="Dismiss"]'));
  });

  it("X hides it for good", async () => {
    (await banner()).unmount();
    mounted = [];
    newSession();
    const view = await banner();
    await act(async () => {
      view.host.querySelector<HTMLButtonElement>('button[aria-label="Dismiss"]')!.click();
    });
    assert.equal(bannerOn(view.host), null);
    view.unmount();
    mounted = [];
    newSession();
    assert.equal(bannerOn((await banner()).host), null);
  });

  it("Scan hides it for good too", async () => {
    (await banner()).unmount();
    mounted = [];
    newSession();
    const view = await banner();
    await act(async () => {
      const link = view.host.querySelector<HTMLAnchorElement>('[data-slot="first-scan-banner"] a')!;
      link.addEventListener("click", (event) => event.preventDefault());
      link.click();
    });
    view.unmount();
    mounted = [];
    newSession();
    assert.equal(bannerOn((await banner()).host), null);
  });

  it("an account with a card never sees it", async () => {
    (await banner(2)).unmount();
    mounted = [];
    newSession();
    assert.equal(bannerOn((await banner(2)).host), null);
  });
});
