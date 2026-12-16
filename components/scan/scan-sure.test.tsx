import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { JSDOM } from "jsdom";
import { act, createElement, type ComponentType } from "react";
import type { ScanMatch } from "@/lib/scan/match";
import type { ScanSureHow } from "@/lib/scan/scan-sure";
import type { ConfirmSheetState } from "./confirm-sheet";

/**
 * The "how sure" words on Your card, and a Not sure result that does not show a price as the value.
 * Fixtures only. No picture match and no sold lookup.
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

import type { CompLookup } from "./comp-sheet";

type Props = {
  photo: string | null;
  state: ConfirmSheetState;
  lookup: CompLookup;
  onAdd: (match: ScanMatch, options: { save: boolean }) => void;
  onScanAnother: () => void;
  onSearch: () => void;
  onClose: () => void;
};

let CompSheet: ComponentType<Props>;
let fixtures: typeof import("@/lib/scan/preview-fixtures");

before(async () => {
  ({ CompSheet } = await import("./comp-sheet"));
  fixtures = await import("@/lib/scan/preview-fixtures");
});

after(() => win.close());

const PHOTO = "data:image/png;base64,iVBORw0KGgo=";

async function mount(how: ScanSureHow, match = fixtures.PREVIEW_SERIAL, solds = fixtures.PREVIEW_SOLDS_SERIAL) {
  const { createRoot } = await import("react-dom/client");
  const host = win.document.createElement("div");
  win.document.body.appendChild(host);
  const root = createRoot(host);
  const state: ConfirmSheetState = {
    kind: "ready",
    matches: [match],
    solds,
    how,
  };
  await act(async () => {
    root.render(
      createElement(CompSheet, {
        photo: PHOTO,
        state,
        lookup: async () => ({ status: "unavailable" as const }),
        onAdd: () => {},
        onScanAnother: () => {},
        onSearch: () => {},
        onClose: () => {},
      }),
    );
  });
  const label = host.querySelector<HTMLElement>('[data-reveal="label"]');
  if (label) await act(async () => label.click());
  const row = host.querySelector<HTMLButtonElement>('[data-pick="list"] button');
  if (row) await act(async () => row.click());
  return {
    host,
    unmount() {
      act(() => root.unmount());
      host.remove();
    },
  };
}

function button(host: HTMLElement, name: string): HTMLButtonElement {
  const found = [...host.querySelectorAll("button")].find((node) => node.textContent?.trim() === name);
  assert.ok(found, `button ${name}`);
  return found as HTMLButtonElement;
}

describe("how sure, on the result", () => {
  it("a High picture match says Matched, and a tap says why, with the value still shown", async () => {
    const view = await mount({ from: "picture", confidence: "High", pickListShown: false });
    try {
      const sure = view.host.querySelector<HTMLElement>('[data-slot="scan-sure"]');
      assert.ok(sure);
      const control = button(view.host, "Matched");
      assert.equal(control.getAttribute("aria-expanded"), "false");
      assert.match(control.className, /min-h-11/);
      await act(async () => control.click());
      assert.equal(control.getAttribute("aria-expanded"), "true");
      assert.equal(view.host.querySelector('[data-slot="scan-sure-why"]')?.textContent, "The photo, the number and the version agree");
      const price = view.host.querySelector<HTMLElement>('[data-slot="value-price"]');
      assert.match(price?.textContent ?? "", /^\$\d/);
      assert.equal(view.host.querySelector('[data-slot="compare-instead"]'), null);
    } finally {
      view.unmount();
    }
  });

  it("a text read says Not sure and shows Compare with a sold listing instead of a value", async () => {
    const view = await mount({ from: "text", confidence: null, pickListShown: false });
    try {
      assert.equal(button(view.host, "Not sure").textContent?.trim(), "Not sure");
      await act(async () => button(view.host, "Not sure").click());
      assert.equal(view.host.querySelector('[data-slot="scan-sure-why"]')?.textContent, "Read from the card's text");
      assert.equal(view.host.querySelector('[data-slot="value-price"]'), null, "no price as this card's value");
      const card = view.host.querySelector<HTMLElement>('[data-slot="value-card"]');
      assert.equal(card?.dataset.state, "compare");
      assert.equal(card?.querySelector('[data-slot="compare-instead"]')?.textContent, "Compare with a sold listing");
      assert.doesNotMatch(card?.textContent ?? "", /\$\d/);
    } finally {
      view.unmount();
    }
  });

  it("a slab read only from text, with a confident label, says Matched and shows the price", async () => {
    const view = await mount({ from: "text", confidence: null, pickListShown: false }, fixtures.PREVIEW_SLAB, fixtures.PREVIEW_SOLDS);
    try {
      const names = [...view.host.querySelectorAll("button")].map((node) => node.textContent?.trim());
      assert.ok(names.includes("Matched") || names.includes("Check this"));
      assert.equal(names.includes("Not sure"), false);
      const price = view.host.querySelector<HTMLElement>('[data-slot="value-price"]');
      assert.match(price?.textContent ?? "", /^\$\d/);
      assert.equal(view.host.querySelector('[data-slot="compare-instead"]'), null);
    } finally {
      view.unmount();
    }
  });
});
