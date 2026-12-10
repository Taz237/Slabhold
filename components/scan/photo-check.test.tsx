import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, describe, it } from "node:test";
import { JSDOM } from "jsdom";
import { act, createElement, type ComponentType, type ReactNode } from "react";
import type { ProductParallel } from "@/lib/cards/product-data";
import type { AiCheckRequest } from "@/lib/scan/ai-check";
import type { LiveSoldsResult } from "@/lib/scan/live-solds";
import type { ScanMatch, ScanMatchResult } from "@/lib/scan/match";
import type { ScanCapture } from "@/lib/scan/session";
import type { ConfirmSheetState } from "./confirm-sheet";
import type { ScanHubDeps } from "./scan-hub";

/**
 * The photo check on the scan screen (lib/scan/ai-check.ts), with a fake check throughout: nothing
 * here calls a model. Off (the sold search never says it is on): the screen is exactly as it was.
 */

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

const router = { back() {}, forward() {}, refresh() {}, hmrRefresh() {}, push() {}, replace() {}, prefetch() {} };

/* eslint-disable @typescript-eslint/no-explicit-any */
let ScanHub: ComponentType<{ deps?: Partial<ScanHubDeps> }>;
let ConfirmSheet: ComponentType<any>;

before(async () => {
  ({ ScanHub } = await import("./scan-hub"));
  ({ ConfirmSheet } = await import("./confirm-sheet"));
});

after(() => win.close());

const VERSIONS: ProductParallel[] = [
  { name: "Base", serialRun: null },
  { name: "Silver", serialRun: null },
  { name: "Green", serialRun: null },
  { name: "Gold", serialRun: 10 },
];

/** A made-up raw card the scan knows, with its version open. */
const OPEN: ScanMatch = {
  catalogId: "fixture-raw",
  playerName: "Fixture Player",
  sport: "Basketball",
  yearLabel: "2025-26",
  setBrand: "Panini Prizm",
  cardNumber: "103",
  parallel: "",
  serialRun: null,
  serialNo: "",
  isRookie: true,
  isAuto: false,
  grade: null,
  score: 90,
  sureness: { player: "sure", year: "likely", set: "likely", number: "sure", parallel: "unsure" },
  parallelOptions: [],
  versions: VERSIONS,
};

const PHOTO = "data:image/jpeg;base64,QUJD";
const RAW: ScanCapture = { lines: ["FIXTURE PLAYER", "PRIZM"], backLines: ["103"], image: PHOTO, kind: "card" };
const SLAB: ScanCapture = { lines: ["PSA", "2025 PANINI PRIZM #103", "FIXTURE PLAYER", "GEM MT 10", "00000000"], backLines: null, image: PHOTO, kind: "slab" };

const NO_SALES: LiveSoldsResult = { matches: [OPEN], comp: { status: "none", searched: true }, query: "fixture" };

function text(): string {
  return win.document.body.textContent ?? "";
}

function pressed(): string | null {
  return win.document.querySelector('[role="group"][aria-label="Parallel"] button[aria-pressed="true"]')?.getAttribute("aria-label") ?? null;
}

async function toCard() {
  const label = win.document.querySelector<HTMLElement>('[data-reveal="label"]');
  if (label) await act(async () => label.click());
  const row = win.document.querySelector<HTMLButtonElement>('[data-pick="list"] button');
  if (row) await act(async () => row.click());
}

async function waitFor(check: () => boolean, attempts = 100) {
  for (let i = 0; i < attempts; i += 1) {
    await toCard();
    if (check()) return;
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
  }
  throw new Error(text().slice(0, 600));
}

function hubDeps(overrides: Partial<ScanHubDeps>): Partial<ScanHubDeps> {
  return {
    scannerAvailable: async () => true,
    scan: async () => RAW,
    pickAndRead: async () => RAW,
    settle: async (capture) => capture,
    look: async () => null,
    peek: async () => null,
    identify: async (): Promise<ScanMatchResult> => ({ matches: [OPEN], settled: false }),
    solds: async () => NO_SALES,
    compLookup: async () => ({ status: "none", searched: true }),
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

async function mountHub(deps: Partial<ScanHubDeps>) {
  win.sessionStorage.clear();
  const { createRoot } = await import("react-dom/client");
  const host = win.document.createElement("div");
  win.document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(createElement(AppRouterContext.Provider, { value: router }, createElement(ScanHub, { deps })));
  });
  return () => {
    act(() => root.unmount());
    host.remove();
  };
}

describe("the photo check on the scan screen", () => {
  it("switched off: nothing is asked, no photo is sent, and Which version? is as it was", async () => {
    const asks: AiCheckRequest[] = [];
    const unmount = await mountHub(
      hubDeps({
        photoCheck: async (ask) => {
          asks.push(ask);
          return { name: "Silver", serialRun: null };
        },
      }),
    );
    try {
      await waitFor(() => text().includes("Pick your version"));
      await act(async () => new Promise((resolve) => setTimeout(resolve, 60)));
      assert.equal(asks.length, 0);
      assert.equal(pressed(), null);
      assert.doesNotMatch(text(), /Read from your photo/);
    } finally {
      unmount();
    }
  });

  it("switched on: a confident pick settles the version, says where it came from, and leaves the others a tap away", async () => {
    const asks: AiCheckRequest[] = [];
    const lookups: string[] = [];
    const unmount = await mountHub(
      hubDeps({
        solds: async () => ({ ...NO_SALES, photoCheck: true }),
        photoCheck: async (ask) => {
          asks.push(ask);
          return ask.choices.find((option) => option.name === "Silver") ?? null;
        },
        compLookup: async (identity) => {
          lookups.push(identity.parallel ?? "");
          return { status: "none", searched: true };
        },
      }),
    );
    try {
      await waitFor(() => pressed() != null);
      assert.equal(pressed(), "Silver");
      assert.match(text(), /Read from your photo\. Tap another if it's different\./);
      // The photo and the picker's own list, and nothing about the collector.
      assert.equal(asks.length, 1);
      assert.equal(asks[0].image, PHOTO);
      assert.deepEqual(asks[0].choices, VERSIONS);
      // Priced as a tap on Silver would be: that version's own sales are looked up, never another's.
      assert.ok(lookups.length > 0 && lookups.every((parallel) => parallel === "Silver"), JSON.stringify(lookups));
      // Still one tap to change.
      const green = [...win.document.querySelectorAll<HTMLButtonElement>('[role="group"][aria-label="Parallel"] button')].find((chip) => chip.getAttribute("aria-label") === "Green");
      assert.ok(green);
      await act(async () => green.click());
      assert.equal(pressed(), "Green");
      assert.doesNotMatch(text(), /Read from your photo/);
    } finally {
      unmount();
    }
  });

  it("not sure, an error or a timeout: Which version? stays exactly as it was", async () => {
    for (const photoCheck of [async () => null, async () => Promise.reject(new Error("down"))] as ScanHubDeps["photoCheck"][]) {
      let asked = 0;
      const unmount = await mountHub(
        hubDeps({
          solds: async () => ({ ...NO_SALES, photoCheck: true }),
          photoCheck: async (ask, signal) => {
            asked += 1;
            return photoCheck(ask, signal);
          },
        }),
      );
      try {
        await waitFor(() => text().includes("Pick your version") && asked === 1);
        await act(async () => new Promise((resolve) => setTimeout(resolve, 60)));
        assert.equal(pressed(), null);
        assert.match(text(), /Pick your version/);
      } finally {
        unmount();
      }
    }
  });

  it("slabs follow the label: a slab is never sent, even with the check on", async () => {
    let asked = 0;
    const slab: ScanMatch = { ...OPEN, grade: { company: "PSA", number: "10", qualifier: "", certNumber: "00000000" } as ScanMatch["grade"], sureness: { ...OPEN.sureness, set: "sure", year: "sure" }, parallelOptions: VERSIONS.slice(0, 3) };
    const unmount = await mountHub(
      hubDeps({
        scan: async () => SLAB,
        identify: async () => ({ matches: [slab], settled: false }),
        solds: async () => ({ matches: [slab], comp: { status: "version" }, query: null, photoCheck: true }),
        photoCheck: async () => {
          asked += 1;
          return { name: "Silver", serialRun: null };
        },
      }),
    );
    try {
      await waitFor(() => text().includes("Pick your version"));
      await act(async () => new Promise((resolve) => setTimeout(resolve, 60)));
      assert.equal(asked, 0);
      assert.equal(pressed(), null);
    } finally {
      unmount();
    }
  });

  it("a version the scan already read is never asked about", async () => {
    let asked = 0;
    const read: ScanMatch = { ...OPEN, parallel: "Green", parallelSource: "card", sureness: { ...OPEN.sureness, parallel: "sure" }, parallelOptions: [{ name: "Green", serialRun: null }] };
    const unmount = await mountHub(
      hubDeps({
        identify: async () => ({ matches: [read], settled: true }),
        solds: async () => ({ matches: [read], comp: { status: "none", searched: true }, query: "fixture", photoCheck: true }),
        photoCheck: async () => {
          asked += 1;
          return { name: "Silver", serialRun: null };
        },
      }),
    );
    try {
      await waitFor(() => pressed() === "Green");
      await act(async () => new Promise((resolve) => setTimeout(resolve, 60)));
      assert.equal(asked, 0);
      assert.equal(pressed(), "Green");
    } finally {
      unmount();
    }
  });
});

describe("the photo check's pick on the sheet", () => {
  async function mountSheet(state: ConfirmSheetState) {
    const { createRoot } = await import("react-dom/client");
    const host = win.document.createElement("div");
    win.document.body.appendChild(host);
    const root = createRoot(host);
    const render = async (next: ConfirmSheetState) =>
      act(async () => {
        root.render(createElement(ConfirmSheet, { photo: null, state: next, onClose: () => {}, onConfirm: () => {}, onStepByStep: () => {}, onRetake: () => {}, lookup: async () => ({ status: "none", searched: true }) }));
      });
    await render(state);
    await toCard();
    return {
      render,
      unmount: () => {
        act(() => root.unmount());
        host.remove();
      },
    };
  }

  const solds = { status: "done", comp: { status: "none", searched: true }, query: "fixture" } as const;

  it("never replaces a version the collector already picked", async () => {
    const matches = [OPEN];
    const view = await mountSheet({ kind: "ready", matches, solds });
    try {
      const green = win.document.querySelector<HTMLButtonElement>('button[data-version="Green"]');
      assert.ok(green);
      await act(async () => green.click());
      assert.equal(pressed(), "Green");
      await view.render({ kind: "ready", matches, solds, photoVersion: { name: "Silver", serialRun: null } });
      assert.equal(pressed(), "Green");
      assert.doesNotMatch(text(), /Read from your photo/);
    } finally {
      view.unmount();
    }
  });

  it("drops a pick that isn't one of the versions the picker shows", async () => {
    const matches = [OPEN];
    const view = await mountSheet({ kind: "ready", matches, solds });
    try {
      await view.render({ kind: "ready", matches, solds, photoVersion: { name: "Mojo", serialRun: null } });
      assert.equal(pressed(), null);
      assert.match(text(), /Pick your version/);
    } finally {
      view.unmount();
    }
  });
});
