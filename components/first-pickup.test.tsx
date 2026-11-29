import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { act, createElement, type ReactNode } from "react";
import { installDom } from "@/lib/test/dom";
import type { SportsCard } from "@/lib/types";
import type { CardValueResult } from "@/lib/value/types";
import { FIRST_PICKUP_MAX_AGE_MS, firstPickupFromScan, saveFirstPickup, takeFirstPickup } from "@/lib/cards/first-pickup";

const { win } = installDom();
Object.defineProperty(globalThis, "fetch", {
  configurable: true,
  writable: true,
  value: async () => new win.Response(JSON.stringify({ values: {} }), { status: 200 }),
});

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");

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
  createdAt: "2026-11-29T00:00:00.000Z",
} as unknown as SportsCard;

const value: CardValueResult = { status: "ok", median: 42, low: 30, high: 50, nSales: 6, matchedAt: null };
const sales = [
  { id: "a", soldPrice: 40, soldDate: "2026-11-01T00:00:00Z" },
  { id: "b", soldPrice: 44, soldDate: "2026-11-20T00:00:00Z" },
  { id: "c", soldPrice: 41, soldDate: "2026-11-10T00:00:00Z" },
];

async function render(cards: SportsCard[]) {
  const { CardAddedPanel } = await import("@/components/card-added-panel");
  const { CollectionContext } = await import("@/components/collection-provider");
  const collection = {
    ready: true,
    cards,
    syncError: null,
    getCard: () => card,
    addCard() {},
    updateCard() {},
    removeCard() {},
    reload() {},
  };
  const { createRoot } = await import("react-dom/client");
  const host = win.document.createElement("div");
  win.document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(
      createElement(
        CollectionContext.Provider,
        { value: collection as never },
        createElement(CardAddedPanel, {
          cardId: card.id,
          value,
          loading: false,
          sales,
          onDismiss() {},
          onSeeSales() {},
          viewer: { id: "u1", username: "ada" },
          onTogglePublic: () => undefined,
        }) as ReactNode,
      ),
    );
  });
  // Past the flip.
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 500));
  });
  const scene = win.document.body.querySelector('[data-slot="added-panel"]') as HTMLElement;
  return {
    scene,
    unmount: () =>
      act(async () => {
        root.unmount();
        host.remove();
      }),
  };
}

describe("Nice pickup: the first card", () => {
  it("shows the card, its recent sold prices, and Post it to your feed or Scan another", async () => {
    const view = await render([card]);
    try {
      assert.equal(view.scene.querySelector('[data-slot="milestone"]')?.textContent, "Nice pickup");
      assert.match(view.scene.querySelector("h2")?.textContent ?? "", /Added to your collection/, "screen readers still hear Added");
      assert.match(view.scene.textContent ?? "", /Fixture Player/);
      // The sold prices are open from the start.
      const list = view.scene.querySelector('[aria-label="Recent sold prices"]');
      assert.ok(list, "recent sold prices listed");
      assert.deepEqual(
        [...list.querySelectorAll("li")].map((li) => li.querySelector("span")?.textContent),
        ["$44.00", "$41.00", "$40.00"],
      );
      const actions = view.scene.querySelector('[data-slot="reveal-actions"]')!;
      const links = [...actions.querySelectorAll("a")];
      assert.deepEqual(
        links.map((a) => [a.textContent, a.getAttribute("href")]),
        [
          ["Post it to your feed", "/compose?card=card-1"],
          ["Scan another", "/scan"],
        ],
      );
      for (const link of links) assert.match(link.className, /min-h-12/);
      assert.doesNotMatch(view.scene.textContent ?? "", /Add another|Invite/);
    } finally {
      await view.unmount();
    }
  });

  it("the usual Added scene from the second card on", async () => {
    const view = await render([card, { ...card, id: "older" } as SportsCard]);
    try {
      assert.doesNotMatch(view.scene.textContent ?? "", /Nice pickup|Post it to your feed/);
      assert.match(view.scene.textContent ?? "", /Add another/);
    } finally {
      await view.unmount();
    }
  });
});

describe("Nice pickup after a one-tap scan add", () => {
  function memory() {
    const data = new Map<string, string>();
    return {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
      removeItem: (k: string) => void data.delete(k),
    };
  }
  const comp = {
    status: "ok" as const,
    sales: [
      { priceCents: 4400, soldAt: "2026-11-20T00:00:00Z" },
      { priceCents: 4100, soldAt: "2026-11-10T00:00:00Z" },
      { priceCents: 4000, soldAt: null },
    ],
    nSales: 3,
    medianCents: 4100,
    lowCents: 4000,
    highCents: 4400,
    trend: null,
    asOf: "2026-11-20T00:00:00Z",
    source: "live" as const,
  };

  it("carries the scan's own sold prices, read once, for that card only", () => {
    const store = memory();
    const now = Date.now();
    saveFirstPickup(store, firstPickupFromScan("card-1", comp, now));
    assert.equal(takeFirstPickup(store, "other", now), null, "another card never gets it");
    const pickup = takeFirstPickup(store, "card-1", now);
    assert.deepEqual(pickup?.sales.map((s) => s.soldPrice), [44, 41], "a sale with no date is left out");
    assert.equal(pickup?.value?.median, 41);
    assert.equal(takeFirstPickup(store, "card-1", now), null, "once");
  });

  it("shows no price it isn't sure of, and drops a stale hand-off", () => {
    assert.equal(firstPickupFromScan("c", { ...comp, unclean: true }, 0).value, null);
    assert.equal(firstPickupFromScan("c", { ...comp, medianCents: null }, 0).value, null);
    assert.deepEqual(firstPickupFromScan("c", { status: "none" }, 0), { cardId: "c", at: 0, sales: [], value: null });
    const store = memory();
    saveFirstPickup(store, firstPickupFromScan("card-1", comp, 0));
    assert.equal(takeFirstPickup(store, "card-1", FIRST_PICKUP_MAX_AGE_MS + 1), null);
  });

  it("only the first card hands off, only the top match's own sales, and Collection opens it", () => {
    const hub = read("components/scan/scan-hub.tsx");
    assert.match(hub, /const firstCard = collection\.ready && collection\.cards\.length === 0;/);
    assert.match(hub, /if \(firstCard\) saveFirstPickup\(/);
    assert.match(hub, /sheet\.matches\[0\] !== match/);
    // The one-tap add still goes to Collection, as before.
    assert.match(hub, /router\.push\("\/collection"\)/);
    const dash = read("components/dashboard.tsx");
    assert.match(dash, /takeFirstPickup\(window\.sessionStorage, onlyCardId, Date\.now\(\)\)/);
    assert.match(dash, /<LazyCardAddedPanel/);
  });
});
