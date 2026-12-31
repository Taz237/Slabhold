import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it, mock } from "node:test";
import { act, createElement, type ReactNode } from "react";
import { installDom } from "@/lib/test/dom";
import type { SportsCard } from "@/lib/types";
import type { CardValueResult } from "@/lib/value/types";
import { NOT_SURE_PARALLEL, confidenceCopy, matchConfidence } from "@/lib/value/match-confidence";

// The sales here are from fall 2026. The clock stands still at that time, so a new year never
// changes the dates these tests expect.
mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-10-28T12:00:00.000Z") });

const { win } = installDom();
// The tab storage a card's post is recorded in.
Object.defineProperty(globalThis, "sessionStorage", { configurable: true, writable: true, value: win.sessionStorage });
const fetched: string[] = [];
Object.defineProperty(globalThis, "fetch", {
  configurable: true,
  writable: true,
  value: async (url: unknown) => {
    fetched.push(String(url));
    return new win.Response(JSON.stringify({ values: {} }), { status: 200 });
  },
});

function read(path: string) {
  return readFileSync(join(process.cwd(), path), "utf8");
}

const card = {
  id: "card-1",
  playerName: "Fixture Player",
  year: 2024,
  yearLabel: "2024",
  setBrand: "Panini Prizm",
  cardNumber: "1",
  grade: "Raw",
  conditionType: "raw",
  parallel: "Base",
  serialRun: null,
  isAuto: false,
  sport: "Football",
  purchasePrice: null,
  purchaseDate: "",
  estimatedSellPrice: 0,
  sellPrice: null,
  sellDate: null,
  notes: "",
  photoDataUrl: null,
  accent: "#7C3AED",
  gradeQualifier: "",
  certNumber: "",
  createdAt: "2026-10-28T00:00:00.000Z",
} as unknown as SportsCard;

const value: CardValueResult = {
  status: "ok",
  median: 42,
  low: 30,
  high: 50,
  nSales: 6,
  matchedAt: null,
};

const sales = [
  { id: "a", soldPrice: 40, soldDate: "2026-09-01T00:00:00Z" },
  { id: "b", soldPrice: 44, soldDate: "2026-10-20T00:00:00Z" },
  { id: "c", soldPrice: 41, soldDate: "2026-10-01T00:00:00Z" },
  { id: "d", soldPrice: 39, soldDate: "2026-10-10T00:00:00Z" },
];

/** Posts the "Post it" sheet made, by caption. */
const posts: string[] = [];

async function render(cardInPanel: SportsCard, extra: Record<string, unknown> = {}) {
  const { CardAddedPanel } = await import("@/components/card-added-panel");
  const { CollectionContext } = await import("@/components/collection-provider");
  const { SocialContext } = await import("@/components/social-provider");
  const social = {
    ready: true,
    mode: "local",
    user: { id: "fixture-user", username: "fixture_collector" },
    createPost: async (draft: { body: string }) => {
      posts.push(draft.body);
      return { error: null, postId: `post-${posts.length}` };
    },
  };
  const collection = {
    ready: true,
    // An older card too: these test the usual Added scene. The first card has its own (first-pickup.test.tsx).
    cards: [cardInPanel, { ...cardInPanel, id: "older-card" }],
    syncError: null,
    getCard: () => cardInPanel,
    addCard() {},
    updateCard() {},
    removeCard() {},
    reload() {},
  };
  const confidence = matchConfidence(cardInPanel, value);
  const props = {
    cardId: cardInPanel.id,
    value,
    loading: false,
    sales,
    salesLoading: false,
    confidence,
    copy: confidenceCopy(confidence, cardInPanel),
    onDismiss() {},
    onSeeSales() {},
    ...extra,
  };
  const { createRoot } = await import("react-dom/client");
  const host = win.document.createElement("div");
  win.document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(
      createElement(
        SocialContext.Provider,
        { value: social as never },
        createElement(CollectionContext.Provider, { value: collection as never }, createElement(CardAddedPanel, props) as ReactNode),
      ),
    );
  });
  return {
    // The scene renders in a portal on document.body.
    host: win.document.body as HTMLElement,
    async rerender(next: Record<string, unknown>) {
      await act(async () => {
        root.render(
          createElement(
            SocialContext.Provider,
            { value: social as never },
            createElement(CollectionContext.Provider, { value: collection as never }, createElement(CardAddedPanel, { ...props, ...next }) as ReactNode),
          ),
        );
      });
    },
    unmount() {
      act(() => root.unmount());
      host.remove();
    },
  };
}

describe("finish reveal", () => {
  it("shows the card, one big price, and only two buttons; recent sales wait behind See sales", async () => {
    fetched.length = 0;
    const view = await render(card);
    try {
      const text = () => view.host.textContent ?? "";
      assert.ok(view.host.querySelector('[data-reveal="slab"] [data-kind]'), "the card");
      assert.match(text(), /Added to your collection/);
      // The same figure as before, in big type, and the full sentence for screen readers.
      const price = view.host.querySelector('[data-slot="added-price"]');
      assert.match(price?.textContent ?? "", /\$42\.00/);
      assert.match(price?.textContent ?? "", /6 recent sales/);
      assert.match(text(), /Worth about \$42\.00 based on 6 recent sales\./);
      // Hidden until a tap.
      assert.equal(view.host.querySelector('ul[aria-label="Recent sold prices"]'), null);
      const see = [...view.host.querySelectorAll("button")].find((b) => b.textContent === "See sales");
      assert.ok(see);
      assert.equal(see.getAttribute("aria-expanded"), "false");
      assert.match(see.className, /min-h-11/, "44px tap target");
      await act(async () => see.click());
      assert.equal(see.getAttribute("aria-expanded"), "true");
      const rows = [...view.host.querySelectorAll('ul[aria-label="Recent sold prices"] li')].map((li) => li.textContent);
      assert.deepEqual(rows, ["$44.00Oct 20", "$39.00Oct 10", "$41.00Oct 1"]);
      assert.match(text(), /via Trawl/);
      assert.doesNotMatch(text(), /eBay/);
      const another = [...view.host.querySelectorAll("a")].find((a) => a.textContent === "Add another");
      assert.equal(another?.getAttribute("href"), "/cards/new?sport=Football&player=Fixture%20Player&year=2024&set=Panini%20Prizm");
      assert.equal(fetched.filter((url) => url.includes("/api/comps")).length, 0, "no sold comps fetch");
    } finally {
      view.unmount();
    }
  });

  it("sends See sales to the card page's sales when none are loaded here", async () => {
    let seen = 0;
    const view = await render(card, { sales: null, onSeeSales: () => seen++ });
    try {
      const see = [...view.host.querySelectorAll("button")].find((b) => b.textContent === "See sales");
      await act(async () => see!.click());
      assert.equal(seen, 1);
    } finally {
      view.unmount();
    }
  });

  it("is a labelled modal scene over a blurred, dimmed page that closes on Escape", async () => {
    let dismissed = 0;
    const view = await render(card, { onDismiss: () => dismissed++ });
    try {
      const dialog = view.host.querySelector('[role="dialog"]');
      assert.equal(dialog?.getAttribute("aria-modal"), "true");
      // On document.body, so the tab bar and the page column's layer never cover it.
      assert.equal(win.document.querySelector('[data-slot="added-scene"]')?.parentElement, win.document.body);
      const title = win.document.getElementById(dialog?.getAttribute("aria-labelledby") ?? "");
      assert.match(title?.textContent ?? "", /Added/);
      assert.match(read("components/card-added-panel.tsx"), /backdrop-blur-xl/);
      await act(async () => {
        win.dispatchEvent(new win.KeyboardEvent("keydown", { key: "Escape" }));
      });
      assert.equal(dismissed, 1);
      for (const node of view.host.querySelectorAll("button, a")) {
        const name = (node.getAttribute("aria-label") ?? node.textContent ?? "").trim();
        assert.ok(name.length > 0, node.outerHTML.slice(0, 80));
      }
    } finally {
      view.unmount();
    }
  });

  it("shows no dollar figure for a weak or none match", async () => {
    for (const patch of [{ parallel: "Gold /10" }, { parallel: NOT_SURE_PARALLEL }]) {
      const view = await render({ ...card, ...patch } as SportsCard);
      try {
        const live = view.host.querySelector('[aria-live="polite"]')?.textContent ?? "";
        assert.doesNotMatch(live, /\$/);
        assert.equal(view.host.querySelector('ul[aria-label="Recent sold prices"]'), null);
        assert.match(
          live,
          patch.parallel === NOT_SURE_PARALLEL
            ? /No price yetPick your parallel to see a price/
            : /We need one more detail to price thisAdd the print run/,
        );
        const fix = [...view.host.querySelectorAll("a")].find((a) => a.getAttribute("href") === "/cards/card-1/edit");
        assert.ok(fix, "one tap to Edit");
      } finally {
        view.unmount();
      }
    }
  });

  it("shows a skeleton while the value is pending", async () => {
    const view = await render(card, { value: null, loading: true, sales: null, salesLoading: true });
    try {
      const live = view.host.querySelector('[aria-live="polite"]');
      assert.equal(live?.querySelector('[aria-busy="true"]') != null, true);
      assert.match(live?.textContent ?? "", /Finding recent sales…/);
      assert.doesNotMatch(live?.textContent ?? "", /\$0/);
    } finally {
      view.unmount();
    }
  });

  it("gets its sales from the card page's comps, not a fetch of its own", () => {
    const panel = read("components/card-added-panel.tsx");
    assert.doesNotMatch(panel, /useSoldComps|fetch\(/);
    const detail = read("components/card-detail.tsx");
    assert.match(detail, /const sold = useSoldComps\(/);
    assert.match(detail, /sales=\{sold\.status === "ready" \? onScreenComps : null\}/);
  });
});

describe("reveal fits one phone screen", () => {
  const label = (el: Element) => (el.getAttribute("aria-label") ?? el.textContent ?? "").trim();

  it("has Add another as the main button and Share beside it, both 48px", async () => {
    const view = await render(card);
    try {
      const actions = view.host.querySelector('[data-slot="reveal-actions"]');
      assert.ok(actions, "one actions block");
      const order = [...actions.querySelectorAll("a,button")].map(label);
      assert.deepEqual(order, ["Add another", "Share card"]);
      const another = [...actions.querySelectorAll("a")].find((el) => label(el) === "Add another");
      assert.match(another?.className ?? "", /bg-violet-600/, "Add another is the main button");
      assert.match(another?.className ?? "", /min-h-12/);
      const share = actions.querySelector('button[aria-label="Share card"]');
      assert.match(share?.className ?? "", /min-h-12/);
      assert.doesNotMatch(share?.className ?? "", /bg-violet-600/, "one main button");
      assert.equal(share?.textContent, "Share this card");
    } finally {
      view.unmount();
    }
  });

  describe("Post it takes Share's place for a card just added", () => {
    const viewer = { id: "fixture-user", username: "fixture_collector" };
    const shown = { ...card, isPublic: true } as SportsCard;
    const actionLabels = (host: HTMLElement) =>
      [...(host.querySelector('[data-slot="reveal-actions"]')?.querySelectorAll("a,button") ?? [])].map((el) => (el.textContent ?? "").trim());
    const sheet = () => win.document.querySelector<HTMLElement>('[data-slot="post-it"] [role="dialog"]');
    const sheetButton = (name: string) => [...(sheet()?.querySelectorAll("button") ?? [])].find((el) => el.textContent?.trim() === name);
    const wait = (ms = 30) => act(async () => new Promise((resolve) => setTimeout(resolve, ms)));

    async function open(cardId = shown.id) {
      const { postOffers } = await import("@/lib/social/post-offer");
      postOffers.reset();
      win.sessionStorage.clear();
      posts.length = 0;
      postOffers.offer({ cardId, at: Date.now(), saved: Promise.resolve(), stored: () => shown });
      const view = await render(shown, { viewer });
      await wait();
      return view;
    }

    it("shows Post it where Share this card was, and one tap opens the sheet over the scene", async () => {
      const view = await open();
      try {
        assert.deepEqual(actionLabels(view.host), ["Post it", "Add another"]);
        const postIt = [...view.host.querySelectorAll<HTMLElement>('[data-slot="reveal-actions"] button')][0];
        assert.match(postIt.className, /min-h-12/);
        assert.match(postIt.className, /bg-violet-600/, "Post it is the main button");
        const another = view.host.querySelector<HTMLElement>('[data-slot="reveal-actions"] a')!;
        assert.match(another.className, /min-h-12/);
        assert.doesNotMatch(another.className, /bg-violet-600/, "one main button");
        assert.equal(sheet(), null, "no sheet until they tap");
        await act(async () => postIt.click());
        await wait();
        assert.equal(sheet()?.querySelector("textarea")?.value, "Added Fixture Player 2024 Panini Prizm to the collection");
        assert.ok(view.host.querySelector('[data-slot="added-scene"]'), "the scene stays under it");
      } finally {
        view.unmount();
      }
    });

    it("Not now closes the sheet and leaves the scene and its Post it button", async () => {
      const view = await open();
      try {
        await act(async () => view.host.querySelector<HTMLElement>('[data-slot="reveal-actions"] button')!.click());
        await wait();
        await act(async () => sheetButton("Not now")!.click());
        await wait();
        assert.equal(sheet(), null);
        assert.equal(posts.length, 0);
        assert.deepEqual(actionLabels(view.host), ["Post it", "Add another"]);
      } finally {
        view.unmount();
      }
    });

    it("posts once, then the button goes back to Share this card", async () => {
      const view = await open();
      try {
        await act(async () => view.host.querySelector<HTMLElement>('[data-slot="reveal-actions"] button')!.click());
        await wait();
        const post = sheetButton("Post it")!;
        await act(async () => {
          post.click();
          post.click();
        });
        await wait(60);
        assert.deepEqual(posts, ["Added Fixture Player 2024 Panini Prizm to the collection"]);
        await wait(1300);
        assert.equal(sheet(), null, "closes on its own after posting");
        assert.deepEqual(actionLabels(view.host), ["Add another", "Share this card"]);
      } finally {
        view.unmount();
      }
    });

    it("takes the card's offer, so no second sheet shows for it later", async () => {
      const view = await open();
      try {
        const { postOffers } = await import("@/lib/social/post-offer");
        assert.equal(postOffers.take(Date.now()), null);
      } finally {
        view.unmount();
      }
    });

    it("keeps Share this card when the card already has its post, or was not just added", async () => {
      const { recordCardPost, shareSessionStore } = await import("@/lib/social/share-to-feed");
      const { postOffers } = await import("@/lib/social/post-offer");
      postOffers.reset();
      win.sessionStorage.clear();
      const plain = await render(shown, { viewer });
      try {
        await wait();
        assert.deepEqual(actionLabels(plain.host), ["Add another", "Share this card"]);
      } finally {
        plain.unmount();
      }
      postOffers.offer({ cardId: shown.id, at: Date.now(), saved: Promise.resolve(), stored: () => shown });
      recordCardPost(shareSessionStore()!, shown.id, "post-already");
      const posted = await render(shown, { viewer });
      try {
        await wait();
        assert.deepEqual(actionLabels(posted.host), ["Add another", "Share this card"]);
      } finally {
        posted.unmount();
      }
    });
  });

  it("keeps the heading and price above the buttons", async () => {
    const view = await render(card);
    try {
      const actions = view.host.querySelector('[data-slot="reveal-actions"]');
      const price = view.host.querySelector('[data-slot="added-price"]');
      assert.ok(actions && price);
      assert.ok(price.compareDocumentPosition(actions) & win.Node.DOCUMENT_POSITION_FOLLOWING);
      const headline = [...view.host.querySelectorAll("h2")].find((h) => /Added/.test(h.textContent ?? ""));
      assert.ok(headline && headline.compareDocumentPosition(actions) & win.Node.DOCUMENT_POSITION_FOLLOWING);
    } finally {
      view.unmount();
    }
  });

  it("puts the reveal above the card and the Private switch on the card page", () => {
    const detail = read("components/card-detail.tsx");
    const panelAt = detail.indexOf("<LazyCardAddedPanel");
    const switchAt = detail.indexOf("<CardVisibilitySwitch");
    // The card is the page's hero, so the switch now sits under it. The reveal still comes first.
    assert.ok(detail.indexOf("<CardTopBar") < panelAt && panelAt < detail.indexOf("<CardHero") && detail.indexOf("<CardHero") < switchAt);
  });

  it("sizes the card by screen height on phones, never cropped, and flips it in only with motion allowed", () => {
    const panel = read("components/card-added-panel.tsx");
    const frame = panel.match(/data-reveal="frame"\s+className="([^"]+)"/)?.[1] ?? "";
    assert.match(frame, /aspect-\[3\/5\]/, "keeps the slab's shape");
    assert.match(frame, /h-\[clamp\([^\]]*100svh[^\]]*env\(safe-area-inset-bottom\)[^\]]*,16rem\)\]/);
    assert.doesNotMatch(frame, /overflow-hidden|object-cover/);
    assert.match(panel, /data-reveal="glow"[\s\S]*?motion-safe:animate-\[reveal-glow/);
    // The 3D flip, and a plain fade under reduced motion; the card's back is hidden then.
    assert.match(panel, /data-reveal="flip"[^>]*motion-safe:animate-\[added-flip[^"]*motion-reduce:animate-\[add-fade/);
    assert.match(panel, /data-reveal="back"[^>]*motion-reduce:hidden/);
  });
});

describe("card page value line", () => {
  it("holds the price back for a weak or none match", () => {
    const detail = read("components/card-detail.tsx");
    assert.match(detail, /const confidence = cardSold \? "strong" : matchConfidence\(card, shownValue, confidenceOptions\)/);
    assert.match(detail, /const pricedAmount = heldCopy \? null : storedAmount/);
    assert.match(detail, /heldCopy\s*\? \{ kind: "status", text: heldCopy\.text/);
    // A held price reads as a status, so the chart's median (estimate only) stays empty.
    assert.match(detail, /amount=\{priceRead\?\.kind === "estimate" \? storedAmount : null\}/);
    // Paid vs estimate is off the card page, so nothing else reads the held amount.
    assert.doesNotMatch(detail, /const estSell = /);
    assert.doesNotMatch(detail, /estimatedSellPrice: storedAmount/);
    assert.match(detail, /data-slot="price-held"/);
  });
});

describe("Added scene polish", () => {
  const seeSalesButton = (host: HTMLElement) =>
    [...host.querySelectorAll("button")].find((b) => /See sales|Hide sales/.test(b.textContent ?? ""))!;

  it("never shows an empty sales list when the open list's sales come back with nothing", async () => {
    let seen = 0;
    const view = await render(card, { sales: null, salesLoading: true, onSeeSales: () => seen++ });
    try {
      await act(async () => seeSalesButton(view.host).click());
      assert.equal(seeSalesButton(view.host).getAttribute("aria-expanded"), "true", "skeleton rows while loading");
      await view.rerender({ sales: [], salesLoading: false });
      assert.equal(view.host.querySelector('ul[aria-label="Recent sold prices"]'), null, "no empty list");
      assert.doesNotMatch(view.host.textContent ?? "", /via Trawl/, "no credit line for nothing");
      const button = seeSalesButton(view.host);
      assert.equal(button.textContent, "See sales");
      assert.equal(button.getAttribute("aria-expanded"), null);
      await act(async () => button.click());
      assert.equal(seen, 1, "then it goes to the card page's sales");
    } finally {
      view.unmount();
    }
  });

  it("keeps Tab inside the scene while it's open", async () => {
    const view = await render(card);
    try {
      const dialog = view.host.querySelector<HTMLElement>('[data-slot="added-panel"]')!;
      const tabbable = [...dialog.querySelectorAll<HTMLElement>('a[href], button:not([disabled])')].filter(
        (node) => node.getAttribute("tabindex") !== "-1",
      );
      const first = tabbable[0];
      const last = tabbable[tabbable.length - 1];
      last.focus();
      await act(async () => {
        win.document.dispatchEvent(new win.KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }));
      });
      assert.equal(win.document.activeElement, first, "Tab from the last control wraps to the first");
      await act(async () => {
        win.document.dispatchEvent(new win.KeyboardEvent("keydown", { key: "Tab", shiftKey: true, bubbles: true, cancelable: true }));
      });
      assert.equal(win.document.activeElement, last, "Shift+Tab from the first wraps to the last");
    } finally {
      view.unmount();
    }
  });

  it("is one big price with no owners line", () => {
    const panel = read("components/card-added-panel.tsx");
    assert.doesNotMatch(panel, /ScanPeopleLine|collectors own|people/i);
  });
});
