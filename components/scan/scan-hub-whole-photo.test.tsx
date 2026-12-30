import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, describe, it } from "node:test";
import { JSDOM } from "jsdom";
import { act, createElement, type ComponentType, type ReactNode } from "react";
import type { ScanMatch, ScanMatchResult } from "@/lib/scan/match";
import { scanCaptureFrom } from "@/lib/ios/scanner";
import type { ScanHubDeps } from "./scan-hub";

const require = createRequire(process.cwd() + "/package.json");
const { AppRouterContext } = require("next/dist/shared/lib/app-router-context.shared-runtime") as {
  AppRouterContext: { Provider: (props: { value: unknown; children?: ReactNode }) => ReactNode };
};

const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost:3000/scan" });
const win = dom.window;

function expose(name: string, value: unknown) {
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
}

expose("window", win);
expose("self", win);
expose("document", win.document);
expose("navigator", win.navigator);
expose("HTMLElement", win.HTMLElement);
expose("HTMLInputElement", win.HTMLInputElement);
expose("Node", win.Node);
expose("Element", win.Element);
expose("sessionStorage", win.sessionStorage);
expose("IS_REACT_ACT_ENVIRONMENT", true);

const pushed: string[] = [];
const router = {
  back() {},
  forward() {},
  refresh() {},
  hmrRefresh() {},
  push(href: string) {
    pushed.push(href);
  },
  replace() {},
  prefetch() {},
};

let ScanHub: ComponentType<{ start?: "camera" | "library"; deps?: Partial<ScanHubDeps> }>;
let fixtures: typeof import("@/lib/scan/preview-fixtures");

/** Add to my collection's success moment, before the add goes on. */
let ADD_SUCCESS_MS = 0;

before(async () => {
  ({ ScanHub } = await import("./scan-hub"));
  ({ ADD_SUCCESS_MS } = await import("./comp-sheet"));
  fixtures = await import("@/lib/scan/preview-fixtures");
});

after(() => win.close());

/** Every photo the collector was shown, on every screen a test went through. */
const seen = new Set<string>();
function look() {
  for (const image of win.document.querySelectorAll("img")) {
    const src = image.getAttribute("src") ?? "";
    if (src.startsWith("data:image/jpeg")) seen.add(src);
  }
}

function result(matches: ScanMatch[]): ScanMatchResult {
  return { matches, settled: true };
}

async function mount(start: "camera" | "library", deps: Partial<ScanHubDeps>) {
  pushed.length = 0;
  win.sessionStorage.clear();
  const { createRoot } = await import("react-dom/client");
  const host = win.document.createElement("div");
  win.document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(createElement(AppRouterContext.Provider, { value: router }, createElement(ScanHub, { start, deps })));
  });
  return {
    unmount() {
      act(() => root.unmount());
      host.remove();
    },
  };
}

function text(): string {
  return win.document.body.textContent ?? "";
}

function button(name: string): HTMLElement {
  const found = [...win.document.querySelectorAll("button, a")].find(
    (node) => node.getAttribute("aria-label") === name || node.textContent?.trim() === name,
  );
  assert.ok(found, `control ${name}`);
  return found as HTMLElement;
}

/**
 * "Pick your card": these tests go on with the most likely card, so whenever the list shows its
 * first row is tapped, like a collector who sees their card at the top.
 */
async function pickTopRow() {
  // The reveal types in first: a tap on its label goes on.
  const label = win.document.querySelector<HTMLElement>('[data-reveal="label"]');
  if (label) {
    await act(async () => {
      label.click();
    });
  }
  const row = win.document.querySelector<HTMLButtonElement>('[data-pick="list"] button');
  if (!row) return;
  await act(async () => {
    row.click();
  });
}

/** Taps Add to my collection, then waits out its success moment (the check and the pop) before the add goes on. */
async function tapAdd() {
  await act(async () => button("Add to my collection").click());
  await act(async () => new Promise((resolve) => setTimeout(resolve, ADD_SUCCESS_MS + 40)));
}

async function waitFor(check: () => boolean, attempts = 80) {
  for (let i = 0; i < attempts; i += 1) {
    look();
    await pickTopRow();
    if (check()) return;
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
  }
  throw new Error(text().slice(0, 600));
}

function nativeDeps(overrides: Partial<ScanHubDeps>): Partial<ScanHubDeps> {
  return {
    scannerAvailable: async () => true,
    identify: async () => result([fixtures.PREVIEW_SLAB]),
    compLookup: fixtures.previewCompLookup,
    solds: fixtures.previewSolds,
    // Nothing is fetched in these tests: no choices, no miss log, no confirmations unless a test asks.
    closest: async () => null,
    logMiss: () => {},
    readChips: async () => ({ player: "", year: "", set: "", number: "" }),
    findCards: async () => [],
    logFinish: () => {},
    holdFinish: () => {},
    confirm: () => {},
    online: () => true,
    ...overrides,
  };
}

/** What the phone sends: the full photo to save and show, and the crop it read. Made-up bytes. */
const FULL = "data:image/jpeg;base64,RlVMTFBIT1RP";
const CROP = "data:image/jpeg;base64,Q1JPUE9OTFk=";
const SLAB_LINES = ["PSA", "2018 PANINI PRIZM #280", "LUKA DONCIC", "SILVER PRIZM", "GEM MT 10", "00000000"];

const SCANS: { name: string; start: "camera" | "library"; raw: Record<string, unknown> }[] = [
  { name: "a raw card", start: "camera", raw: { lines: ["LUKA DONCIC", "PRIZM"], kind: "card", backAsked: true } },
  { name: "a slab", start: "camera", raw: { lines: SLAB_LINES, kind: "slab" } },
  { name: "a photo from the library", start: "library", raw: { lines: ["LUKA DONCIC", "PRIZM"], kind: "card", backAsked: true } },
];

describe("the photo you take is the photo you see and save, uncropped", () => {
  for (const { name, start, raw } of SCANS) {
    it(`${name}: every screen after the shutter, and the saved card, have the full photo`, async () => {
      seen.clear();
      const capture = scanCaptureFrom({ ...raw, image: FULL, readImage: CROP })!;
      const slab = capture.kind === "slab";
      const looked: string[] = [];
      const view = await mount(
        start,
        nativeDeps({
          scan: async () => capture,
          pickAndRead: async () => capture,
          identify: async () => result([slab ? fixtures.PREVIEW_SLAB : { ...fixtures.PREVIEW_SLAB, grade: null }]),
          picture: async (photo) => (looked.push(photo), null),
        }),
      );
      try {
        // The reading screen first, before anything is tapped.
        for (let i = 0; i < 80 && !seen.size; i += 1) {
          await act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
          look();
        }
        assert.ok(win.document.querySelector('[data-reveal="scan-card"] img'), "the reading screen has the photo");
        await waitFor(() => text().includes("Your card"));
        look();
        await tapAdd();
        look();
        assert.match(pushed[0] ?? "", /^\/cards\/new\?scan=/);
        assert.deepEqual([...seen], [FULL], "the crop is never on screen");
        assert.equal(win.sessionStorage.getItem("cardflip.scan"), FULL, "the crop is never saved");
        // The crop still does its one job: matching.
        assert.deepEqual(looked, [CROP]);
      } finally {
        view.unmount();
      }
    });
  }
});
