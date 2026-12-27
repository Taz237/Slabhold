import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { JSDOM } from "jsdom";
import { act, createElement, type ComponentType } from "react";
import type { QuickCompIdentity } from "@/lib/quick-comp/identity";
import type { ScanCompResult, SoldsState } from "@/lib/scan/comp";
import type { ScanMatch } from "@/lib/scan/match";
import type { ScanSureHow } from "@/lib/scan/scan-sure";

const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost:3000/scan" });
const win = dom.window;

function expose(name: string, value: unknown) {
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
}

expose("window", win);
expose("document", win.document);
expose("navigator", win.navigator);
expose("HTMLElement", win.HTMLElement);
expose("HTMLInputElement", win.HTMLInputElement);
expose("Node", win.Node);
expose("Element", win.Element);
expose("IS_REACT_ACT_ENVIRONMENT", true);

/* eslint-disable @typescript-eslint/no-explicit-any */
let CardPrice: ComponentType<any>;
let fixtures: typeof import("@/lib/scan/preview-fixtures");

before(async () => {
  ({ CardPrice } = await import("./comp-sheet"));
  fixtures = await import("@/lib/scan/preview-fixtures");
});

after(() => win.close());

type Ask = { parallel: string; grade: string; exact: boolean; query: unknown };
const QUERY = "Victor Wembanyama Panini Prizm 136";
const priced = (parallel: string): ScanCompResult => ({ status: "ok", sales: [{ priceCents: 4200, soldAt: "2026-10-10" }], nSales: 1, medianCents: null, lowCents: null, highCents: null, trend: null, asOf: null, source: "live", parallel });
/** The scan's own search found sales, and none of them was Base: every version is still open. */
const DONE: SoldsState = { status: "done", comp: { status: "none", searched: true }, query: QUERY, queries: [QUERY] };

async function mount(match: ScanMatch, solds: SoldsState | undefined, options: { how?: ScanSureHow; lookup?: (identity: QuickCompIdentity) => Promise<ScanCompResult> } = {}) {
  const asked: Ask[] = [];
  const { createRoot } = await import("react-dom/client");
  const host = win.document.createElement("div");
  win.document.body.appendChild(host);
  const root = createRoot(host);
  const lookup = (identity: QuickCompIdentity, extra?: { query?: unknown; exact?: boolean }) => {
    asked.push({ parallel: identity.parallel, grade: identity.grade, exact: extra?.exact === true, query: extra?.query });
    return (options.lookup ?? (async (card) => priced(card.parallel)))(identity);
  };
  const matches = [match];
  const render = (state: SoldsState | undefined) =>
    act(async () => {
      root.render(createElement(CardPrice, { photo: null, matches, solds: state, lookup, onAdd() {}, onScanAnother() {}, onSearch() {}, onVersion() {}, how: options.how ?? null }));
    });
  await render(solds);
  const tap = async (name: string) => {
    const found = [...host.querySelectorAll<HTMLButtonElement>("button")].find((node) => (node.getAttribute("aria-label") ?? node.textContent ?? "").trim().startsWith(name));
    assert.ok(found, `button ${name}`);
    await act(async () => found.click());
  };
  return { asked, host, tap, render, unmount: () => (act(() => root.unmount()), host.remove()) };
}

describe("a parallel tapped on a raw card", () => {
  it("is searched for by name, with the scan's own searches read beside it, and nothing before the tap", async () => {
    const view = await mount(fixtures.PREVIEW_RAW[0], DONE);
    try {
      assert.deepEqual(view.asked, []);
      await view.tap("Silver");
      assert.deepEqual(view.asked, [{ parallel: "Silver", grade: "Raw", exact: true, query: [QUERY] }]);
      assert.match(view.host.textContent ?? "", /\$42/);
    } finally {
      view.unmount();
    }
  });

  it("asks once, however many times it's tapped, and coming back to it asks nothing new", async () => {
    let finish: (result: ScanCompResult) => void = () => {};
    const view = await mount(fixtures.PREVIEW_RAW[0], DONE, { lookup: async (card) => (card.parallel === "Silver" ? new Promise((resolve) => (finish = resolve)) : priced(card.parallel)) });
    try {
      await view.tap("Silver");
      await view.tap("Silver");
      await view.tap("Base");
      await view.tap("Silver");
      assert.equal(view.asked.filter((ask) => ask.parallel === "Silver").length, 1);
      await act(async () => finish(priced("Silver")));
      assert.match(view.host.textContent ?? "", /\$42/);
      await view.tap("Base");
      await view.tap("Silver");
      assert.equal(view.asked.filter((ask) => ask.parallel === "Silver").length, 1);
    } finally {
      view.unmount();
    }
  });

  it("waits for the scan's own search, says it's looking, then asks once with it", async () => {
    const view = await mount(fixtures.PREVIEW_RAW[0], { status: "looking" });
    try {
      await view.tap("Silver");
      assert.deepEqual(view.asked, []);
      assert.match(view.host.textContent ?? "", /Looking up last solds/);
      await view.render(DONE);
      assert.deepEqual(view.asked, [{ parallel: "Silver", grade: "Raw", exact: true, query: [QUERY] }]);
    } finally {
      view.unmount();
    }
  });

  it("Base and another grade read what we have: no new search", async () => {
    const view = await mount({ ...fixtures.PREVIEW_RAW[0], parallelOptions: [{ name: "Base", serialRun: null }, { name: "Silver", serialRun: null }] }, undefined);
    try {
      await view.tap("Base");
      await view.tap("Silver");
      await view.tap("PSA 10");
      assert.deepEqual(view.asked.map(({ parallel, grade, exact }) => [parallel, grade, exact]), [["Base", "Raw", false], ["Silver", "Raw", true], ["Silver", "PSA 10", false]]);
    } finally {
      view.unmount();
    }
  });

  it("a card we aren't sure of never spends a search: its price is held back anyway", async () => {
    const view = await mount(fixtures.PREVIEW_RAW[0], DONE, { how: { from: "text", confidence: null, pickListShown: false } });
    try {
      await view.tap("Silver");
      assert.deepEqual(view.asked.map((ask) => ask.exact), [false]);
    } finally {
      view.unmount();
    }
  });

  it("a slab is never searched this way, even switched to Raw", async () => {
    const view = await mount(fixtures.PREVIEW_SLAB, fixtures.PREVIEW_SOLDS);
    try {
      await view.tap("Raw");
      assert.ok(view.asked.length > 0);
      assert.deepEqual(view.asked.filter((ask) => ask.exact), []);
    } finally {
      view.unmount();
    }
  });
});
