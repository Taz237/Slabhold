import "@/lib/test/server-only-stub";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, afterEach, beforeEach, describe, it } from "node:test";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { installDom } from "@/lib/test/dom";
import { CollectionContext } from "@/components/collection-provider";
import { SeededCollection } from "@/components/seeded-collection";
import { SocialContext } from "@/components/social-provider";
import type { CollectionSeed } from "@/lib/collection/viewer-seed";
import { snapshotDateInNewYork } from "@/lib/collection/totals-shared";
import { leaderboardMinimums } from "@/lib/leaderboard/eligibility";
import { mapCardRow, type CardRow } from "@/lib/social/cards";

after(() => new Promise((resolve) => setTimeout(resolve, 2500)));
const { win } = installDom();
const require = createRequire(process.cwd() + "/package.json");
type Provider = { Provider: (props: { value: unknown; children?: ReactNode }) => ReactNode };
const { AppRouterContext } = require("next/dist/shared/lib/app-router-context.shared-runtime") as { AppRouterContext: Provider };
const { PathnameContext, SearchParamsContext } = require("next/dist/shared/lib/hooks-client-context.shared-runtime") as {
  PathnameContext: Provider;
  SearchParamsContext: Provider;
};
const router = { back() {}, forward() {}, refresh() {}, push() {}, replace() {}, prefetch() {} };

const card = (id: string, owner: string) =>
  mapCardRow({
    id, user_id: owner, player: `Player ${id}`, year: 2020, set: "Prizm", grade: "", parallel: "Base", paid_price: null,
    estimated_value: 0, image_url: null, card_number: "1", sport: "Basketball", purchase_date: null, sell_price: null,
    sell_date: null, notes: null, accent: null, is_public: false, category: "pc", updated_at: null, year_label: "2020",
    sold_at: null, created_at: "2026-10-01T00:00:00.000Z",
  } as unknown as CardRow);
const day = (back: number) => snapshotDateInNewYork(new Date(Date.now() - back * 86_400_000));

/** Ada's server read: 30 saved days, so her chart draws. */
const seed = {
  viewer: { id: "ada", username: "ada" },
  cards: [card("a1", "ada")],
  values: null,
  snapshots: Array.from({ length: 30 }, (_, index) => ({ snapshot_date: day(30 - index), value: 4000 + index * 30 })),
  cardHistory: null,
  recapDays: null,
} as unknown as CollectionSeed;

let host: HTMLElement;
let root: Root | null = null;
const posted: string[] = [];

function screen(userId: string, load: string) {
  const cards = [card(`${userId[0]}1`, userId)];
  const social = { ready: true, mode: "supabase", user: { id: userId, username: userId }, profiles: [], posts: [] };
  const collection = { ready: true, loaded: true, loadFailed: false, cards, syncError: null, getCard: () => cards[0], reload: async () => cards, updateCard: () => ({}), removeCard: () => {}, addCard: () => ({}) };
  const wrap = (Context: Provider, value: unknown, child: ReactNode) => createElement(Context.Provider, { value }, child);
  return wrap(AppRouterContext, router, wrap(PathnameContext, "/collection", wrap(SearchParamsContext, new URLSearchParams(),
    wrap(SocialContext as unknown as Provider, social, wrap(CollectionContext as unknown as Provider, collection,
      createElement(SeededCollection, { load, seed, minimums: leaderboardMinimums(), accountCreatedAt: null }))))));
}

async function show(node: ReactNode) {
  root ??= createRoot(host);
  await act(async () => root!.render(node));
  await act(async () => new Promise((resolve) => setTimeout(resolve, 30)));
}
function close() {
  if (root) act(() => root!.unmount());
  root = null;
}
const drawsChart = () => host.querySelector(".hero-chart .chart-surface") !== null;

beforeEach(() => {
  win.localStorage.clear();
  win.localStorage.setItem("slabhold:chart-mode:collection", "value");
  host = document.createElement("div");
  document.body.append(host);
  posted.length = 0;
  (win as unknown as { requestIdleCallback: unknown }).requestIdleCallback = (work: () => void) => setTimeout(work, 0);
  (win as unknown as { cancelIdleCallback: unknown }).cancelIdleCallback = (id: number) => clearTimeout(id);
  (globalThis as { fetch?: unknown }).fetch = async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") posted.push(String(url));
    const values = Object.fromEntries(["a1", "b1"].map((id) => [id, { status: "ok", median: 50, low: 40, high: 60, nSales: 5, matchedAt: "2026-12-01T00:00:00.000Z" }]));
    return new Response(JSON.stringify({ values }), { status: 200 });
  };
});
afterEach(() => {
  close();
  host.remove();
});

describe("a Collection page the router hands back later", () => {
  it("draws the server's chart once, then opens like any visit from inside the app", async () => {
    await show(screen("ada", "load-1"));
    assert.equal(drawsChart(), true, "Ada's own chart, from the server");
    assert.ok(!posted.includes("/api/collection/snapshot"), "the server saved this one");
    close();
    await show(screen("ada", "load-1"));
    assert.ok(posted.includes("/api/collection/snapshot"), "a second open saves today's total");
    assert.equal(drawsChart(), false, "the chart is read again, not replayed");
  });

  it("never shows one account's chart to another, on a reopened page", async () => {
    await show(screen("ada", "load-2"));
    close();
    await show(screen("bo", "load-2"));
    assert.equal(drawsChart(), false);
    assert.match(host.textContent ?? "", /Player b1/);
  });

  it("nor when the page was never drawn for its own account", async () => {
    await show(screen("bo", "load-3"));
    assert.equal(drawsChart(), false);
  });

  it("nor when someone else signs in while it is on screen", async () => {
    await show(screen("ada", "load-4"));
    assert.equal(drawsChart(), true);
    await show(screen("bo", "load-4"));
    assert.equal(drawsChart(), false);
  });
});
