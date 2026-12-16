import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { JSDOM } from "jsdom";
import { act, createElement, type ComponentType } from "react";
import type { ScanMatch } from "@/lib/scan/match";
import { notThisClosest } from "@/lib/scan/not-this-card";
import type { ConfirmSheetState } from "./confirm-sheet";

/**
 * "Not this card?" on Your card opens the pick list and the search.
 * Fixtures only. Nothing is fetched.
 */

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

let ConfirmSheet: ComponentType<{
  photo: string | null;
  state: ConfirmSheetState;
  onConfirm: (match: ScanMatch, options: { save: boolean }) => void;
  onStepByStep: () => void;
  onRetake: () => void;
  onClose: () => void;
  onNotThis?: () => void;
  onPickClosest?: (index: number) => void;
  onFind?: (query: string, signal: AbortSignal) => Promise<ScanMatch[] | null>;
  onAddFound?: (match: ScanMatch) => void;
}>;
let fixtures: typeof import("@/lib/scan/preview-fixtures");

before(async () => {
  ({ ConfirmSheet } = await import("./confirm-sheet"));
  fixtures = await import("@/lib/scan/preview-fixtures");
});

after(() => win.close());

async function mount(state: ConfirmSheetState, extra: { onNotThis?: () => void; onPickClosest?: (index: number) => void; onAddFound?: (match: ScanMatch) => void } = {}) {
  const { createRoot } = await import("react-dom/client");
  const host = win.document.createElement("div");
  win.document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(
      createElement(ConfirmSheet, {
        photo: "data:image/png;base64,iVBORw0KGgo=",
        state,
        onConfirm: () => {},
        onStepByStep: () => {},
        onRetake: () => {},
        onClose: () => {},
        onFind: async () => [],
        onAddFound: extra.onAddFound ?? (() => {}),
        onNotThis: extra.onNotThis,
        onPickClosest: extra.onPickClosest,
      }),
    );
  });
  const label = host.querySelector<HTMLElement>('[data-reveal="label"]');
  if (label) await act(async () => label.click());
  const row = host.querySelector<HTMLButtonElement>('[data-pick="list"] button');
  if (row && state.kind === "ready") await act(async () => row.click());
  return {
    host,
    unmount() {
      act(() => root.unmount());
      host.remove();
    },
  };
}

function button(name: string): HTMLButtonElement | undefined {
  return [...win.document.querySelectorAll("button")].find((node) => node.textContent?.trim() === name) as HTMLButtonElement | undefined;
}

describe("Not this card", () => {
  it("is a link on Your card, and it is the way into the pick list", async () => {
    let opened = 0;
    const view = await mount({ kind: "ready", matches: [fixtures.PREVIEW_SERIAL], solds: fixtures.PREVIEW_SOLDS_SERIAL }, { onNotThis: () => (opened += 1) });
    try {
      const link = button("Not this card?");
      assert.ok(link);
      assert.match(link.className, /min-h-11/);
      await act(async () => link.click());
      assert.equal(opened, 1);
    } finally {
      view.unmount();
    }
  });

  it("the list it opens shows the other cards and the search, with nothing picked", async () => {
    const matches = [fixtures.PREVIEW_SERIAL, { ...fixtures.PREVIEW_RAW[1], playerName: "Victor Wembanyama" }];
    const picked: number[] = [];
    const view = await mount({ kind: "none", offline: false, ...notThisClosest(matches) }, { onPickClosest: (index) => picked.push(index) });
    try {
      assert.match(view.host.textContent ?? "", /Tap your card, or search/);
      assert.match(view.host.textContent ?? "", /Find your card|Not there/);
      const search = view.host.querySelector("input");
      assert.ok(search, "the search");
      const row = view.host.querySelector<HTMLButtonElement>('[data-pick="list"] button');
      assert.ok(row, "a card to tap");
      await act(async () => (row as HTMLElement).click());
      assert.deepEqual(picked, [0]);
    } finally {
      view.unmount();
    }
  });
});
