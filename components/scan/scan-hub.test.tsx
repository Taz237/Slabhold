import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, describe, it } from "node:test";
import { JSDOM } from "jsdom";
import { act, createElement, type ComponentType, type ReactNode } from "react";
import type { ScanMatch, ScanMatchResult } from "@/lib/scan/match";
import type { ScanCapture } from "@/lib/scan/session";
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

/** A made-up capture: what the native scanner would send for a slab. */
const CAPTURE: ScanCapture = {
  lines: ["PSA", "2018 PANINI PRIZM #280", "LUKA DONCIC", "SILVER PRIZM", "GEM MT 10", "00000000"],
  backLines: null,
  image: null,
  kind: "slab",
};

function result(matches: ScanMatch[]): ScanMatchResult {
  return { matches, settled: true };
}

/** `_purpose`: kept so each test still says which way in it was written for; there is one Scan flow now. */
async function mount(_purpose: "add" | "comp", deps: Partial<ScanHubDeps>) {
  pushed.length = 0;
  win.sessionStorage.clear();
  const { createRoot } = await import("react-dom/client");
  const host = win.document.createElement("div");
  win.document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(createElement(AppRouterContext.Provider, { value: router }, createElement(ScanHub, { deps })));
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
    await pickTopRow();
    if (check()) return;
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
  }
  throw new Error(text().slice(0, 600));
}

function nativeDeps(overrides: Partial<ScanHubDeps> = {}): Partial<ScanHubDeps> {
  return {
    scannerAvailable: async () => true,
    scan: async () => CAPTURE,
    pickAndRead: async () => CAPTURE,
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

describe("ScanHub with the native scanner", () => {
  it("opens the camera on arrival, then one tap adds the card", async () => {
    let scans = 0;
    const view = await mount("add", nativeDeps({ scan: async () => (scans++, CAPTURE) }));
    try {
      await waitFor(() => text().includes("Your card"));
      assert.equal(scans, 1, "no tap needed to open the camera");
      await tapAdd();
      assert.match(pushed[0] ?? "", /^\/cards\/new\?scan=[a-z0-9]+$/);
      const stored = JSON.parse(win.sessionStorage.getItem("cardflip.scan-match") ?? "{}");
      assert.equal(stored.autoSave, true);
      assert.equal(stored.grade.certNumber, "00000000");
      assert.equal(pushed[0]?.includes("00000000"), false, "the cert never goes in the URL");
    } finally {
      view.unmount();
    }
  });

  it("the title follows the scan: the label, then the set, then its sales, each only once that work starts", async () => {
    const gates: Record<string, () => void> = {};
    const gate = (name: string) => new Promise<void>((open) => (gates[name] = open));
    const settling = gate("settle");
    const matching = gate("identify");
    const selling = gate("solds");
    const asked: ScanCapture[] = [];
    const view = await mount("add", nativeDeps({
      settle: async (capture) => (await settling, capture),
      identify: async (capture) => (asked.push(capture), await matching, result([])),
      solds: async () => (await selling, null),
    }));
    const title = () => {
      const dialog = win.document.querySelector('[role="dialog"]');
      return dialog ? win.document.getElementById(dialog.getAttribute("aria-labelledby") ?? "")?.textContent : null;
    };
    const soon = async (want: string) => {
      for (let i = 0; i < 60 && title() !== want; i += 1) await act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
      assert.equal(title(), want);
    };
    try {
      await soon("Reading the label");
      assert.equal(asked.length, 0);
      gates.settle();
      await soon("Checking the set");
      assert.equal(asked.length, 1);
      gates.identify();
      await soon("Finding recent sales");
      gates.solds();
      await waitFor(() => !text().includes("Finding recent sales"));
    } finally {
      view.unmount();
    }
  });

  it("goes from snap to sold prices with no tap in comp mode", async () => {
    const view = await mount("comp", nativeDeps());
    try {
      // A slab label that already settled the card keeps its price. The label is Matched, not Not sure.
      await waitFor(() => text().includes("Based on 6 sales"));
      assert.ok(text().includes("Matched"));
      assert.equal(text().includes("Not sure"), false);
    } finally {
      view.unmount();
    }
  });

  it("lands on the hub with a Scan a card button after a cancel", async () => {
    let scans = 0;
    const view = await mount("add", nativeDeps({ scan: async () => (scans++, null) }));
    try {
      await waitFor(() => scans === 1);
      assert.equal(win.document.querySelector('[role="dialog"]'), null);
      assert.ok(text().includes("See what it sold for."));
      await act(async () => button("Scan a card").click());
      await waitFor(() => scans === 2);
    } finally {
      view.unmount();
    }
  });

  it("says when it could not read the card", async () => {
    const view = await mount("add", nativeDeps({ scan: async () => Promise.reject(new Error("camera")) }));
    try {
      await waitFor(() => text().includes("We couldn't read that one"));
    } finally {
      view.unmount();
    }
  });

  it("says the camera is off, with Open Settings, when camera access is denied", async () => {
    let opened = 0;
    const view = await mount(
      "add",
      nativeDeps({ scan: async () => "denied", canOpenSettings: async () => true, openSettings: async () => void opened++ }),
    );
    try {
      await waitFor(() => text().includes("Camera is off for Slabhold"));
      assert.equal(win.document.querySelector('[role="dialog"]'), null);
      await waitFor(() => [...win.document.querySelectorAll("button")].some((node) => node.textContent?.trim() === "Open Settings"));
      await act(async () => button("Open Settings").click());
      assert.equal(opened, 1);
      // The other ways in stay.
      button("Choose a photo");
      button("Type it instead");
    } finally {
      view.unmount();
    }
  });

  it("on a build that can't open Settings, says where to go and shows no dead button", async () => {
    const view = await mount("comp", nativeDeps({ scan: async () => "denied", canOpenSettings: async () => false }));
    try {
      await waitFor(() => text().includes("Camera is off for Slabhold"));
      assert.ok(text().includes("Settings app"));
      assert.equal([...win.document.querySelectorAll("button")].some((node) => node.textContent?.trim() === "Open Settings"), false);
    } finally {
      view.unmount();
    }
  });

  it("clears the camera-off note once a scan goes through", async () => {
    let scans = 0;
    const view = await mount("add", nativeDeps({ scan: async () => (scans++ === 0 ? "denied" : CAPTURE), canOpenSettings: async () => true }));
    try {
      await waitFor(() => text().includes("Camera is off for Slabhold"));
      await act(async () => button("Scan a card").click());
      await waitFor(() => text().includes("Your card"));
      assert.equal(text().includes("Camera is off for Slabhold"), false);
    } finally {
      view.unmount();
    }
  });

  it("says offline when the search fails offline", async () => {
    const view = await mount("add", nativeDeps({ identify: async () => null, online: () => false }));
    try {
      await waitFor(() => text().includes("You're offline"));
    } finally {
      view.unmount();
    }
  });

  it("reads a library photo the same way", async () => {
    let reads = 0;
    const view = await mount("add", nativeDeps({ scan: async () => null, pickAndRead: async () => (reads++, CAPTURE) }));
    try {
      await waitFor(() => text().includes("Choose a photo"));
      await act(async () => button("Choose a photo").click());
      await waitFor(() => text().includes("Your card"));
      assert.equal(reads, 1);
    } finally {
      view.unmount();
    }
  });
});

describe("ScanHub: the reveal shows what the phone read while the card is matched", () => {
  it("the read's own fields show under the card before the match is in, and a slow or failed peek never holds the scan", async () => {
    let release: (value: ScanMatchResult) => void = () => {};
    const view = await mount(
      "add",
      nativeDeps({
        peek: async () => ({ player: "Fixture Player", number: "#306" }),
        identify: () => new Promise<ScanMatchResult>((resolve) => (release = resolve)),
      }),
    );
    try {
      await waitFor(() => Boolean(win.document.querySelector('[data-reveal="label"] [data-line="number"]')));
      const lines = [...win.document.querySelectorAll<HTMLElement>('[data-reveal="label"] [data-line]')].map((node) => node.textContent);
      assert.deepEqual(lines, ["Fixture Player", "#306"], "only what was read: no set line, nothing made up");
      assert.ok(win.document.querySelector("[data-stage]"), "still on the stage");
      await act(async () => release(result([fixtures.PREVIEW_SLAB])));
      await waitFor(() => text().includes("Luka Doncic"));
    } finally {
      view.unmount();
    }
    // A peek that throws: the scan goes on as if nothing was read early.
    const broken = await mount("add", nativeDeps({ peek: async () => Promise.reject(new Error("no read")) }));
    try {
      await waitFor(() => text().includes("Your card"));
    } finally {
      broken.unmount();
    }
  });
});

describe("ScanHub: identify, then last eBay solds", () => {
  it("shows the card first, then fills in its last solds", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const view = await mount(
      "add",
      nativeDeps({
        solds: async (capture, matches) => {
          await gate;
          return fixtures.previewSolds(capture, matches);
        },
      }),
    );
    try {
      await waitFor(() => text().includes("Looking up last solds…"));
      assert.ok(text().includes("Luka Doncic"), "the identity shows while the search runs");
      release();
      await waitFor(() => text().includes("Last sales"));
      assert.ok(text().includes("Matched"));
    } finally {
      view.unmount();
    }
  });

  it("device retest: an answer that drops the pinned Rookie Code #RC-3 never replaces it, and its base-set rows never show", async () => {
    const read: ScanMatch = { ...fixtures.PREVIEW_ROOKIE_CODE[0], sureness: { ...fixtures.PREVIEW_ROOKIE_CODE[0].sureness, number: "sure" } };
    // What the device got back: "2026-27 Topps", no insert, no #, priced from his base set's parallels.
    const downgraded: ScanMatch = { ...read, setBrand: "Topps", cardNumber: "", insertName: undefined, sureness: { ...read.sureness, number: "unsure" } };
    let sentPin: unknown = undefined;
    const view = await mount(
      "comp",
      nativeDeps({
        scan: async () => ({ ...CAPTURE, kind: "card", image: "data:image/jpeg;base64,YQ==", lines: ["ROOKIE CODE", "CAMERON BOOZER"], backLines: ["RC-3"] }),
        identify: async () => result([read, fixtures.PREVIEW_ROOKIE_CODE[1]]),
        solds: async (_capture, matches) => {
          sentPin = matches[0]?.insertName;
          return {
            matches: [downgraded],
            comp: { status: "split", groups: ["Base", "Blue", "Gold", "Orange", "Mojo"].map((label) => ({ label, nSales: 5, lastPriceCents: 175, lastSoldAt: null })) },
            query: "Cameron Boozer Topps",
          };
        },
      }),
    );
    try {
      await waitFor(() => text().includes("Pick your version"));
      assert.equal(sentPin, "Rookie Code", "the phone's pinned card goes with the request");
      assert.ok(text().includes("2026-27 Topps Rookie Code #RC-3"), text().slice(0, 600));
      for (const gone of ["Blue", "Gold", "Orange", "Mojo"]) assert.equal(text().includes(`${gone} · 5 sales`), false, gone);
      assert.equal(/\$\d/.test(text()), false, "no price from another card's sales");
    } finally {
      view.unmount();
    }
  });

  it("a card the catalog didn't find can still be found by the sold titles", async () => {
    const view = await mount(
      "comp",
      nativeDeps({
        identify: async () => result([]),
        solds: async () => ({ matches: [fixtures.PREVIEW_SLAB], comp: { status: "none", searched: true }, query: "q" }),
      }),
    );
    try {
      await waitFor(() => text().includes("No sales yet"));
      assert.ok(text().includes("Luka Doncic"));
    } finally {
      view.unmount();
    }
  });

  it("Is this Sapphire? reads the same scan again as Sapphire and re-runs the solds lookup", async () => {
    const identified: string[][] = [];
    const looked: string[][] = [];
    const sapphire = (lines: readonly string[]) => lines.some((line) => /sapphire/i.test(line));
    const view = await mount(
      "add",
      nativeDeps({
        settle: async (capture) => capture,
        identify: async (capture) => {
          identified.push([...capture.lines]);
          return result([sapphire(capture.lines) ? fixtures.PREVIEW_SAPPHIRE : fixtures.PREVIEW_SAPPHIRE_ASK]);
        },
        solds: async (capture) => {
          looked.push([...capture.lines]);
          return { matches: [sapphire(capture.lines) ? { ...fixtures.PREVIEW_SAPPHIRE, setSource: undefined } : fixtures.PREVIEW_SAPPHIRE_ASK], comp: { status: "none", searched: true }, query: "q" };
        },
      }),
    );
    try {
      await waitFor(() => text().includes("Is this Sapphire?"));
      assert.ok(text().includes("2026 Bowman U Chrome #BCP-68"));
      await act(async () => {
        button("Is this Sapphire?").click();
      });
      await waitFor(() => text().includes("Bowman U Chrome Sapphire #BCP-68"));
      // The same scan, with SAPPHIRE added once: read again and looked up again.
      assert.equal(identified.length, 2);
      assert.equal(looked.length, 2);
      assert.deepEqual(identified[1], [...identified[0], "SAPPHIRE"]);
      assert.deepEqual(looked[1], identified[1]);
      assert.equal(text().includes("Is this Sapphire?"), false);
    } finally {
      view.unmount();
    }
  });

  it("with nothing found either way, says so", async () => {
    const view = await mount(
      "add",
      nativeDeps({ identify: async () => result([]), solds: async () => ({ matches: [], comp: { status: "none" }, query: null }) }),
    );
    try {
      await waitFor(() => text().includes("Couldn't read this one. Try better light, or search it."));
      assert.ok(button("Scan again") && button("Search"), "two ways on, never a dead end");
      assert.ok(!text().includes("We couldn't find this one yet"));
    } finally {
      view.unmount();
    }
  });
});

describe("ScanHub without the native scanner", () => {
  it("says reading is in the iPhone app and keeps the photo and typed ways in", async () => {
    let scans = 0;
    const view = await mount("add", { scannerAvailable: async () => false, scan: async () => (scans++, CAPTURE) });
    try {
      await waitFor(() => text().includes("Card reading is in the iPhone app. Here, snap a photo and find the card by name."));
      assert.equal(scans, 0);
      assert.equal(button("Type it instead").getAttribute("href"), "/cards/new");
      assert.ok(button("Choose a photo"));
    } finally {
      view.unmount();
    }
  });

  it("has no sold-price search: no heading, no input, no recent list", async () => {
    const view = await mount("add", { scannerAvailable: async () => false });
    try {
      await waitFor(() => text().includes("Scan a card"));
      assert.doesNotMatch(text(), /Search sold prices|Find any card by player|Can't find it|Recent comps|On this device|Quick Comp/);
      assert.equal(win.document.querySelector('input[type="search"], input[type="text"], [role="combobox"]'), null);
      assert.equal(win.document.querySelector('a[href^="/comp"]'), null);
    } finally {
      view.unmount();
    }
  });
});

describe("ScanHub: the idle screen", () => {
  it("is a headline, one short line, one hero button and a quiet row", async () => {
    const view = await mount("add", nativeDeps({ scan: async () => null }));
    try {
      await waitFor(() => Boolean(win.document.querySelector("[data-scan-actions] button")));
      const headings = [...win.document.querySelectorAll("h1")];
      assert.deepEqual(headings.map((node) => node.textContent), ["Scan"]);
      assert.equal(win.document.querySelector("[data-scan-line]")?.textContent, "See what it sold for.");
      assert.doesNotMatch(text(), /Scan the front, then the back|Scan as many cards/);
      // One loud action; the two others are quiet text.
      const actions = win.document.querySelector("[data-scan-actions]")!;
      const loud = [...actions.querySelectorAll("button, a")].filter((node) => /\bbg-violet-600\b/.test(node.className));
      assert.deepEqual(loud.map((node) => node.textContent?.trim()), ["Scan a card"]);
      assert.ok(/\bmin-h-14\b/.test(loud[0].className), "the hero button is 56px tall");
      const quiet = [...actions.querySelectorAll("[data-scan-quiet] button, [data-scan-quiet] a")];
      assert.deepEqual(quiet.map((node) => node.textContent?.trim()), ["Choose a photo", "Type it instead"]);
      for (const node of quiet) assert.ok(/\bmin-h-11\b/.test(node.className), "44px tap targets");
      assert.equal(button("Type it instead").getAttribute("href"), "/cards/new");
      // No extra sections on the page.
      assert.equal(win.document.querySelector("section"), null);
    } finally {
      view.unmount();
    }
  });

  it("draws a card-shaped scanner frame: four corner brackets on the soft purple glow, hidden from screen readers", async () => {
    const view = await mount("add", nativeDeps({ scan: async () => null }));
    try {
      await waitFor(() => Boolean(win.document.querySelector("[data-scan-frame]")));
      const frame = win.document.querySelector("[data-scan-frame]")!;
      assert.equal(frame.closest("[aria-hidden]")?.getAttribute("aria-hidden"), "true");
      assert.ok(/aspect-\[5\/7\]/.test(frame.className), "card-shaped");
      assert.equal(frame.querySelectorAll("[data-frame-corner]").length, 4);
      const glow = win.document.querySelector("[data-frame-glow]")!;
      // The same family as the Your card hero's glow: brand purple, never teal.
      assert.match(glow.className, /rgba\(124,58,237,/);
      assert.match(glow.className, /rgba\(91,33,182,/);
      assert.equal(frame.querySelector("button, a, input"), null, "the frame is a picture, not a control");
      // The frame comes before the actions, and the setting is last.
      const order = (selector: string) => [...win.document.querySelectorAll("[data-scan-frame], [data-scan-actions], #hit-reveals")].indexOf(win.document.querySelector(selector)!);
      assert.ok(order("[data-scan-frame]") < order("[data-scan-actions]"));
      assert.ok(order("[data-scan-actions]") < order("#hit-reveals"));
    } finally {
      view.unmount();
    }
  });

  it("moves once at most: one light sweep, motion-safe only, and nothing loops", async () => {
    const view = await mount("add", nativeDeps({ scan: async () => null }));
    try {
      await waitFor(() => Boolean(win.document.querySelector("[data-frame-sweep]")));
      const hub = win.document.querySelector("[data-scan-hub]")!;
      const sweep = hub.querySelector("[data-frame-sweep]")!;
      assert.match(sweep.className, /motion-safe:animate-\[/);
      assert.match(sweep.className, /\bopacity-0\b/, "at rest (and under reduced motion) the sweep is not drawn");
      for (const node of hub.querySelectorAll("*")) {
        const classes = typeof node.className === "string" ? node.className : "";
        assert.doesNotMatch(classes, /infinite|animate-pulse|animate-ping|animate-bounce|animate-spin|transition-all/, classes);
        for (const animated of classes.split(/\s+/).filter((name) => name.includes("animate-"))) {
          assert.ok(animated.startsWith("motion-safe:"), animated);
        }
      }
    } finally {
      view.unmount();
    }
  });

  it("keeps Hit reveals, quieter, at the bottom", async () => {
    const view = await mount("add", nativeDeps({ scan: async () => null }));
    try {
      await waitFor(() => Boolean(win.document.querySelector("#hit-reveals")));
      const label = win.document.querySelector('label[for="hit-reveals"]')!;
      assert.equal(label.textContent, "Hit reveals");
      assert.doesNotMatch(label.className, /font-semibold/);
      assert.equal(win.document.querySelector("#hit-reveals")?.getAttribute("role"), "switch");
    } finally {
      view.unmount();
    }
  });
});

describe("ScanHub in the iPhone app when the scanner didn't load", () => {
  it("says the scanner couldn't start, not that it's coming", async () => {
    const view = await mount("add", { scannerAvailable: async () => false, nativeApp: () => true });
    try {
      await waitFor(() => text().includes("The scanner couldn't start."));
      assert.equal(text().includes("Card reading is in the iPhone app"), false);
      assert.ok(button("Choose a photo"));
    } finally {
      view.unmount();
    }
  });
});

describe("ScanHub from the Add card sheet's Upload photo", () => {
  it("opens the library on arrival instead of the camera, into the same reveal", async () => {
    let scans = 0;
    let reads = 0;
    pushed.length = 0;
    win.sessionStorage.clear();
    const { createRoot } = await import("react-dom/client");
    const host = win.document.createElement("div");
    win.document.body.appendChild(host);
    const root = createRoot(host);
    const deps = nativeDeps({ scan: async () => (scans++, CAPTURE), pickAndRead: async () => (reads++, CAPTURE) });
    await act(async () => {
      root.render(
        createElement(AppRouterContext.Provider, { value: router }, createElement(ScanHub, { start: "library", deps })),
      );
    });
    try {
      // The same reveal as the camera (waited for without tapping through it).
      for (let i = 0; i < 80 && !win.document.querySelector('[data-reveal="label"] [data-line]'); i += 1) {
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 20));
        });
      }
      assert.equal(reads, 1);
      assert.equal(scans, 0, "the camera stays closed");
      assert.ok(win.document.querySelector('[data-reveal="scan-card"]'), "the same flip-in reveal");
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });
});

describe("ScanHub: a slab's version picked from \"Which version?\"", () => {
  /** Two rows for a label that named no parallel. Made-up players. */
  function rows(): ScanMatch[] {
    const first = fixtures.PREVIEW_SLAB_VERSION;
    const second: ScanMatch = {
      ...first,
      catalogId: "fixture-second",
      playerName: "Second Player",
      cardNumber: "307",
      parallelOptions: [
        { name: "Base", serialRun: null },
        { name: "X-Fractor", serialRun: null },
        { name: "Gold", serialRun: 50 },
      ],
    };
    return [first, second];
  }

  const waiting = (matches: ScanMatch[]) => ({ matches, comp: { status: "version" as const }, query: null });
  const pressed = (name: string) => button(name).getAttribute("aria-pressed") === "true";
  /** "Not this one? Pick another", then that player's row on "Pick your card". */
  const promote = async (player: string) => {
    await act(async () => button("Not this one? Pick another").click());
    const row = [...win.document.querySelectorAll('[data-pick="list"] button')].find((node) => node.textContent?.includes(player));
    assert.ok(row, `row ${player}`);
    await act(async () => (row as HTMLElement).click());
  };

  it("keeps the promoted row and the pick through the read, and a failed read says unavailable instead of losing the sheet", async () => {
    const reads: { lines: string[]; rows: ScanMatch[] }[] = [];
    const view = await mount(
      "add",
      nativeDeps({
        identify: async () => result(rows()),
        solds: async (capture, matches) => {
          reads.push({ lines: capture.lines, rows: matches });
          return reads.length === 1 ? waiting(matches) : null;
        },
      }),
    );
    try {
      await waitFor(() => text().includes("Pick your version"));
      await promote("Second Player");
      await act(async () => button("X-Fractor").click());
      await waitFor(() => reads.length === 2 && text().includes("We couldn't load sold prices"));
      // The read was the label plus the pick, for the row the collector promoted.
      assert.equal(reads[1].lines.at(-1), "X-FRACTOR");
      assert.equal(reads[1].rows[0].playerName, "Second Player");
      assert.equal(reads[1].rows[0].parallel, "X-Fractor");
      // The sheet is still theirs: same row on top, the pick kept, nothing re-asked.
      assert.match(text(), /Second Player/);
      assert.equal(pressed("X-Fractor"), true);
      assert.doesNotMatch(text(), /Which version\?|Pick your version/);
      assert.ok(!text().includes("We couldn't find this one yet"));
    } finally {
      view.unmount();
    }
  });

  it("offline: no read is tried, the pick stays, and sold prices say unavailable", async () => {
    let onlineChecks = 0;
    let reads = 0;
    const view = await mount(
      "add",
      nativeDeps({
        identify: async () => result(rows()),
        online: () => onlineChecks++ < 1,
        solds: async (_capture, matches) => (reads++, waiting(matches)),
      }),
    );
    try {
      await waitFor(() => text().includes("Pick your version"));
      await act(async () => button("Refractor").click());
      await waitFor(() => text().includes("We couldn't load sold prices"));
      assert.equal(reads, 1, "no second read while offline");
      assert.equal(pressed("Refractor"), true);
      assert.match(text(), /Fixture Player/);
    } finally {
      view.unmount();
    }
  });

});

describe("ScanHub: a slab's grader picked from \"Which grader?\"", () => {
  it("asks first, then reads the same scan again with the grader as a label line, and shows that grade's price", async () => {
    const scans: { lines: string[]; gradeLine?: string | null }[] = [];
    const view = await mount(
      "add",
      nativeDeps({
        // The first read has no grader; the read after the pick has it, as if the label printed it.
        identify: async (capture) => {
          scans.push({ lines: capture.lines, gradeLine: capture.gradeLine });
          return result([capture.gradeLine ? { ...fixtures.PREVIEW_SLAB_GRADER, grade: fixtures.PREVIEW_SLAB.grade } : fixtures.PREVIEW_SLAB_GRADER]);
        },
        solds: async (capture, matches) =>
          capture.gradeLine
            ? {
                matches,
                comp: { status: "ok" as const, sales: [{ priceCents: 15000, soldAt: "2026-11-10" }], nSales: 1, medianCents: null, lowCents: null, highCents: null, trend: null, asOf: null, source: "live" as const, parallel: "X-Fractor" },
                query: "fixture",
              }
            : { matches, comp: { status: "grade" as const }, query: null },
      }),
    );
    try {
      await waitFor(() => text().includes("Which grader?"));
      assert.doesNotMatch(text(), /\$\d/);
      assert.equal(scans.length, 1);
      await act(async () => button("PSA").click());
      await waitFor(() => scans.length === 2 && !text().includes("Which grader?") && text().includes("Not sure"));
      assert.doesNotMatch(text(), /\$\d/, "a grader alone does not price a card the checklist did not settle");
      // The same scan, with the pick as its first line.
      assert.equal(scans[1].gradeLine, "PSA 10");
      assert.deepEqual(scans[1].lines, ["PSA 10", ...scans[0].lines]);
      assert.equal(button("PSA 10").getAttribute("aria-pressed"), "true");
    } finally {
      view.unmount();
    }
  });
});

describe("ScanHub: picking another version after a read", () => {
  const rowsFor = () => [fixtures.PREVIEW_SLAB_VERSION];
  const waiting = (matches: ScanMatch[]) => ({ matches, comp: { status: "version" as const }, query: null });
  const priced = (matches: ScanMatch[], cents: number, label: string) => ({
    matches,
    comp: { status: "ok" as const, sales: [{ priceCents: cents, soldAt: "2026-11-10" }], nSales: 1, medianCents: null, lowCents: null, highCents: null, trend: null, asOf: null, source: "live" as const, parallel: label },
    query: "fixture",
  });
  const pressed = (name: string) => button(name).getAttribute("aria-pressed") === "true";

  it("X-Fractor priced, then Base picked: a new read runs for Base, and X-Fractor's price never shows under Base", async () => {
    const reads: string[] = [];
    let releaseBase: () => void = () => {};
    const view = await mount(
      "add",
      nativeDeps({
        identify: async () => result(rowsFor()),
        solds: async (capture, matches) => {
          const last = capture.lines.at(-1) ?? "";
          reads.push(last);
          if (reads.length === 1) return waiting(matches);
          if (last === "X-FRACTOR") return priced(matches, 15000, "X-Fractor");
          await new Promise<void>((resolve) => (releaseBase = resolve));
          return priced(matches, 6000, "Base");
        },
      }),
    );
    try {
      await waitFor(() => text().includes("Pick your version"));
      await act(async () => button("X-Fractor").click());
      await waitFor(() => pressed("X-Fractor") && text().includes("Not sure"));
      assert.doesNotMatch(text(), /\$\d/, "no checklist card, so no price");
      await act(async () => button("Base").click());
      await waitFor(() => reads.length === 3);
      assert.equal(reads[2], "BASE", "the label is read again with Base, not with X-Fractor");
      assert.equal(pressed("Base"), true);
      await act(async () => releaseBase());
      assert.doesNotMatch(text(), /\$150/, "X-Fractor's $150 never shows under Base");
      assert.doesNotMatch(text(), /\$\d/, "this fixture is not a checklist card, so Base has no price");
      assert.equal(pressed("Base"), true);
    } finally {
      view.unmount();
    }
  });

  it("a checklist card: Base shows its own $60, and X-Fractor's $150 never shows under Base", async () => {
    const reads: string[] = [];
    let releaseBase: () => void = () => {};
    const settled = () => [{ ...fixtures.PREVIEW_SLAB_VERSION, catalogId: "fixture-checklist" }];
    const view = await mount(
      "add",
      nativeDeps({
        identify: async () => result(settled()),
        solds: async (capture, matches) => {
          const last = capture.lines.at(-1) ?? "";
          reads.push(last);
          if (reads.length === 1) return waiting(matches);
          if (last === "X-FRACTOR") return priced(matches, 15000, "X-Fractor");
          await new Promise<void>((resolve) => (releaseBase = resolve));
          return priced(matches, 6000, "Base");
        },
      }),
    );
    try {
      await waitFor(() => text().includes("Pick your version"));
      await act(async () => button("X-Fractor").click());
      await waitFor(() => text().includes("$150"));
      await act(async () => button("Base").click());
      await waitFor(() => reads.length === 3);
      assert.equal(reads[2], "BASE", "the label is read again with Base, not with X-Fractor");
      assert.equal(pressed("Base"), true);
      assert.doesNotMatch(text(), /\$150/, "X-Fractor's $150 never shows under Base");
      await act(async () => releaseBase());
      await waitFor(() => text().includes("$60"));
      assert.doesNotMatch(text(), /\$150/);
      assert.equal(pressed("Base"), true);
    } finally {
      view.unmount();
    }
  });

  it("a failed read, then the same pick again, tries the read again", async () => {
    const reads: string[] = [];
    const view = await mount(
      "add",
      nativeDeps({
        identify: async () => result(rowsFor()),
        solds: async (capture, matches) => {
          reads.push(capture.lines.at(-1) ?? "");
          if (reads.length === 1) return waiting(matches);
          if (reads.length === 2) return null;
          return priced(matches, 15000, "X-Fractor");
        },
      }),
    );
    try {
      await waitFor(() => text().includes("Pick your version"));
      await act(async () => button("X-Fractor").click());
      await waitFor(() => text().includes("We couldn't load sold prices"));
      await act(async () => button("X-Fractor").click());
      await waitFor(() => reads.length === 3 && text().includes("Not sure"));
      assert.doesNotMatch(text(), /\$\d/);
      assert.deepEqual(reads.slice(1), ["X-FRACTOR", "X-FRACTOR"]);
      assert.equal(pressed("X-Fractor"), true);
    } finally {
      view.unmount();
    }
  });

  it("a failed read, then another version, reads that one", async () => {
    const reads: string[] = [];
    const view = await mount(
      "comp",
      nativeDeps({
        identify: async () => result(rowsFor()),
        solds: async (capture, matches) => {
          reads.push(capture.lines.at(-1) ?? "");
          if (reads.length === 1) return waiting(matches);
          if (reads.length === 2) return null;
          return priced(matches, 9500, "Refractor");
        },
      }),
    );
    try {
      await waitFor(() => text().includes("Pick your version"));
      await act(async () => button("X-Fractor").click());
      await waitFor(() => reads.length === 2 && text().includes("We couldn't load sold prices"));
      await act(async () => button("Refractor").click());
      await waitFor(() => reads.length === 3);
      assert.equal(reads[2], "REFRACTOR");
    } finally {
      view.unmount();
    }
  });
});

describe("ScanHub comp: a grade change after a version read", () => {
  it("looks the new grade up as before, for the version read", async () => {
    const lookups: { parallel: string; grade: string }[] = [];
    let reads = 0;
    const view = await mount(
      "comp",
      nativeDeps({
        identify: async () => result([fixtures.PREVIEW_SLAB_VERSION]),
        compLookup: async (identity) => (lookups.push({ parallel: identity.parallel, grade: identity.grade }), { status: "none" }),
        solds: async (_capture, matches) => {
          reads += 1;
          if (reads === 1) return { matches, comp: { status: "version" as const }, query: null };
          return {
            matches,
            comp: { status: "ok" as const, sales: [{ priceCents: 15000, soldAt: "2026-11-10" }], nSales: 1, medianCents: null, lowCents: null, highCents: null, trend: null, asOf: null, source: "live" as const, parallel: "X-Fractor" },
            query: "fixture",
          };
        },
      }),
    );
    try {
      await waitFor(() => text().includes("Pick your version"));
      await act(async () => button("X-Fractor").click());
      await waitFor(() => {
        const chip = [...win.document.querySelectorAll("button")].find((node) => node.textContent?.trim() === "X-Fractor");
        return Boolean(chip && chip.getAttribute("aria-pressed") === "true" && text().includes("Not sure"));
      });
      assert.equal(lookups.length, 0);
      const nine = [...win.document.querySelectorAll("button")].find((node) => node.textContent?.trim() === "PSA 9");
      assert.ok(nine);
      await act(async () => (nine as HTMLElement).click());
      await waitFor(() => lookups.length === 1);
      assert.deepEqual(lookups[0], { parallel: "X-Fractor", grade: "PSA 9" });
      assert.equal(reads, 2, "a grade change is a lookup, not another read");
    } finally {
      view.unmount();
    }
  });
});

describe("ScanHub: Flip it over", () => {
  const FRONT: ScanCapture = { lines: ["JAXSON DART", "NEW YORK GIANTS"], backLines: null, image: null, kind: "card" };
  const BACK: ScanCapture = { lines: ["No. 306", "© 2025 THE TOPPS COMPANY"], backLines: null, image: null, kind: "card" };
  const open = () => ({ ...fixtures.PREVIEW_RAW[0], grade: null, cardNumber: "" });
  const pinned = () => ({ ...fixtures.PREVIEW_RAW[0], grade: null, cardNumber: "306", sureness: { ...fixtures.PREVIEW_RAW[0].sureness, year: "sure" as const, set: "likely" as const, number: "sure" as const } });

  function flipDeps(seen: { identified: ScanCapture[]; sold: ScanCapture[]; scans: number }, overrides: Partial<ScanHubDeps> = {}) {
    return nativeDeps({
      scannerAvailable: async () => true,
      pickAndRead: async () => FRONT,
      scan: async () => {
        seen.scans += 1;
        return BACK;
      },
      identify: async (capture) => {
        seen.identified.push(capture);
        return result([capture.backLines?.length ? pinned() : open()]);
      },
      solds: async (capture, matches) => {
        seen.sold.push(capture);
        return fixtures.previewSolds(capture, matches);
      },
      ...overrides,
    });
  }

  async function mountLibrary(deps: Partial<ScanHubDeps>) {
    pushed.length = 0;
    const { createRoot } = await import("react-dom/client");
    const host = win.document.createElement("div");
    win.document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => {
      root.render(createElement(AppRouterContext.Provider, { value: router }, createElement(ScanHub, { start: "library", deps })));
    });
    return { unmount: () => (act(() => root.unmount()), host.remove()) };
  }

  it("a front that can't pin the card asks for the back, with no sold search yet; one tap scans it and both sides are read together", async () => {
    const seen = { identified: [] as ScanCapture[], sold: [] as ScanCapture[], scans: 0 };
    const view = await mountLibrary(flipDeps(seen));
    try {
      await waitFor(() => text().includes("Flip it over"));
      assert.ok(text().includes("Card #"), "says what's still missing");
      assert.equal(seen.sold.length, 0, "no sold search before the back");
      await act(async () => button("Scan the back").click());
      await waitFor(() => seen.sold.length > 0);
      assert.equal(seen.scans, 1);
      assert.deepEqual(seen.identified[1].lines, FRONT.lines);
      assert.deepEqual(seen.identified[1].backLines, BACK.lines);
      assert.deepEqual(seen.sold[0].backLines, BACK.lines);
      await waitFor(() => !text().includes("Flip it over"));
    } finally {
      view.unmount();
    }
  });

  it("Skip goes on with the front as read: its sold search runs and no camera opens", async () => {
    const seen = { identified: [] as ScanCapture[], sold: [] as ScanCapture[], scans: 0 };
    const view = await mountLibrary(flipDeps(seen));
    try {
      await waitFor(() => text().includes("Flip it over"));
      await act(async () => button("Skip the back and use the front").click());
      await waitFor(() => seen.sold.length > 0);
      assert.equal(seen.scans, 0);
      assert.equal(seen.identified.length, 1);
      assert.equal(seen.sold[0].backLines, null);
      await waitFor(() => !text().includes("Flip it over"));
    } finally {
      view.unmount();
    }
  });

  it("a cancelled back scan keeps the step, so Skip is still one tap away", async () => {
    const seen = { identified: [] as ScanCapture[], sold: [] as ScanCapture[], scans: 0 };
    const view = await mountLibrary(
      flipDeps(seen, {
        scan: async () => {
          seen.scans += 1;
          return null;
        },
      }),
    );
    try {
      await waitFor(() => text().includes("Flip it over"));
      await act(async () => button("Scan the back").click());
      await waitFor(() => seen.scans === 1);
      assert.ok(text().includes("Flip it over"));
      assert.equal(seen.sold.length, 0);
    } finally {
      view.unmount();
    }
  });

  it("a front that already pins the card goes straight to the card, as before", async () => {
    const seen = { identified: [] as ScanCapture[], sold: [] as ScanCapture[], scans: 0 };
    const view = await mountLibrary(flipDeps(seen, { identify: async (capture) => (seen.identified.push(capture), result([pinned()])) }));
    try {
      await waitFor(() => seen.sold.length > 0);
      assert.ok(!text().includes("Flip it over"));
    } finally {
      view.unmount();
    }
  });

  it("never asks twice: the phone's camera already asked for this front's back and it was skipped", async () => {
    const seen = { identified: [] as ScanCapture[], sold: [] as ScanCapture[], scans: 0 };
    let first = true;
    const view = await mount(
      "add",
      flipDeps(seen, {
        scan: async () => {
          seen.scans += 1;
          if (!first) return BACK;
          first = false;
          return FRONT;
        },
      }),
    );
    try {
      await waitFor(() => seen.sold.length > 0);
      assert.ok(!text().includes("Flip it over"));
      assert.equal(seen.scans, 1);
    } finally {
      view.unmount();
    }
  });
});

describe("ScanHub: the photo's look for Which version?", () => {
  const RAW: ScanCapture = { lines: ["JAXSON DART", "NEW YORK GIANTS"], backLines: ["No. 306", "2025 TOPPS CHROME"], image: "data:image/jpeg;base64,QUJD", kind: "card" };

  it("a raw card's photo is read for its look once, and the look goes to the match and the solds, as names only", async () => {
    const looked: string[] = [];
    const identified: ScanCapture[] = [];
    const sold: ScanCapture[] = [];
    const view = await mount(
      "add",
      nativeDeps({
        scan: async () => RAW,
        look: async (image) => {
          looked.push(image);
          return { border: null, sheen: "rainbow" };
        },
        identify: async (capture) => {
          identified.push(capture);
          return result([fixtures.PREVIEW_SLAB]);
        },
        solds: async (capture, matches) => {
          sold.push(capture);
          return fixtures.previewSolds(capture, matches);
        },
      }),
    );
    try {
      await waitFor(() => sold.length > 0);
      assert.deepEqual(looked, [RAW.image]);
      assert.deepEqual(identified[0].look, { border: null, sheen: "rainbow" });
      assert.deepEqual(sold[0].look, { border: null, sheen: "rainbow" });
    } finally {
      view.unmount();
    }
  });

  it("a slab's photo is never read for a look, and an unreadable photo changes nothing", async () => {
    let looks = 0;
    const identified: ScanCapture[] = [];
    const slab = await mount(
      "add",
      nativeDeps({
        scan: async () => ({ ...CAPTURE, image: "data:image/jpeg;base64,QUJD" }),
        look: async () => {
          looks += 1;
          return { border: "green", sheen: "flat" };
        },
        identify: async (capture) => {
          identified.push(capture);
          return result([fixtures.PREVIEW_SLAB]);
        },
      }),
    );
    try {
      await waitFor(() => identified.length > 0);
      assert.equal(looks, 0);
      assert.equal(identified[0].look, undefined);
    } finally {
      slab.unmount();
    }
    identified.length = 0;
    const raw = await mount(
      "add",
      nativeDeps({
        scan: async () => RAW,
        look: async () => {
          throw new Error("no canvas");
        },
        identify: async (capture) => {
          identified.push(capture);
          return result([fixtures.PREVIEW_SLAB]);
        },
      }),
    );
    try {
      await waitFor(() => identified.length > 0);
      assert.equal(identified[0].look, undefined);
    } finally {
      raw.unmount();
    }
  });

  it("on top of Flip it over: the front's look is read once and carried into the read of both sides", async () => {
    const FRONT_ONLY: ScanCapture = { ...RAW, backLines: null };
    const BACK: ScanCapture = { lines: ["No. 306", "© 2025 THE TOPPS COMPANY"], backLines: null, image: "data:image/jpeg;base64,QkFDSw==", kind: "card" };
    const open = () => ({ ...fixtures.PREVIEW_RAW[0], grade: null, cardNumber: "" });
    const looked: string[] = [];
    const identified: ScanCapture[] = [];
    const sold: ScanCapture[] = [];
    pushed.length = 0;
    const { createRoot } = await import("react-dom/client");
    const host = win.document.createElement("div");
    win.document.body.appendChild(host);
    const root = createRoot(host);
    const deps = nativeDeps({
      pickAndRead: async () => FRONT_ONLY,
      scan: async () => BACK,
      look: async (image) => {
        looked.push(image);
        return { border: "green", sheen: "rainbow" };
      },
      identify: async (capture) => {
        identified.push(capture);
        return result([capture.backLines?.length ? { ...open(), cardNumber: "306", sureness: { ...open().sureness, year: "sure" as const, set: "likely" as const, number: "sure" as const } } : open()]);
      },
      solds: async (capture, matches) => {
        sold.push(capture);
        return fixtures.previewSolds(capture, matches);
      },
    });
    await act(async () => {
      root.render(createElement(AppRouterContext.Provider, { value: router }, createElement(ScanHub, { start: "library", deps })));
    });
    try {
      await waitFor(() => text().includes("Flip it over"));
      await act(async () => button("Scan the back").click());
      await waitFor(() => sold.length > 0);
      assert.deepEqual(looked, [RAW.image], "the front's photo only, once");
      assert.equal(identified.length, 2);
      assert.deepEqual(identified[0].look, { border: "green", sheen: "rainbow" });
      assert.deepEqual(identified[1].look, { border: "green", sheen: "rainbow" });
      assert.deepEqual(identified[1].backLines, BACK.lines);
      assert.equal(identified[1].image, RAW.image, "the front's photo stays the card's photo");
      assert.deepEqual(sold[0].look, { border: "green", sheen: "rainbow" });
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });
});

describe("ScanHub: Add to my collection is one tap", () => {
  it("saves the card right there: a pop with a light haptic, then the collection, with no Add card sheet", async () => {
    const { CollectionContext } = await import("@/components/collection-provider");
    const added: unknown[] = [];
    const collection = {
      ready: true,
      loaded: true,
      loadFailed: false,
      cards: [],
      syncError: null,
      getCard: () => undefined,
      addCard: (input: Record<string, unknown>) => {
        added.push(input);
        const card = { ...input, id: "new", createdAt: "", updatedAt: "" };
        return { card, saved: Promise.resolve() };
      },
      updateCard: () => {
        throw new Error("not here");
      },
      removeCard: () => {},
      reload: async () => [],
    };
    pushed.length = 0;
    win.sessionStorage.clear();
    const { createRoot } = await import("react-dom/client");
    const host = win.document.createElement("div");
    win.document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => {
      root.render(
        createElement(
          AppRouterContext.Provider,
          { value: router },
          createElement(CollectionContext.Provider, { value: collection as never }, createElement(ScanHub, { deps: nativeDeps() })),
        ),
      );
    });
    try {
      await waitFor(() => text().includes("Add to my collection"));
      await tapAdd();
      assert.equal(added.length, 1, "saved once, right here");
      const card = added[0] as { playerName: string; parallel: string; grade: string; certNumber: string };
      assert.equal(card.playerName, fixtures.PREVIEW_SLAB.playerName);
      assert.equal(card.parallel, "Silver");
      assert.equal(card.grade, "PSA 10");
      assert.equal(card.certNumber, "00000000");
      assert.ok(win.document.querySelector("[data-added-pop]"), "the pop");
      assert.equal(win.document.querySelector('[role="dialog"]'), null, "no sheet after it");
      assert.equal(win.sessionStorage.getItem("cardflip.scan-match"), null, "no Add card handoff");
      await waitFor(() => pushed.includes("/collection"));
      assert.ok(!pushed.some((path) => /cards\/new|market|sell/.test(path)), pushed.join(", "));
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });
});

describe("never a dead end: only the player was read", () => {
  const FRONT: ScanCapture = { lines: ["Cooper", "MARIO LEMIEUX", "C"], backLines: null, image: null, kind: "card" };
  const TOPPS = { playerName: "Mario Lemieux", sport: "Hockey", yearLabel: "1985-86", setBrand: "Topps", cardNumber: "9" };
  const OPC = { ...TOPPS, setBrand: "O-Pee-Chee" };
  const picked: ScanMatch = {
    ...({} as ScanMatch),
    catalogId: null,
    playerName: "Mario Lemieux",
    sport: "Hockey",
    yearLabel: "1985-86",
    setBrand: "Topps",
    cardNumber: "9",
    parallel: "Base",
    serialRun: null,
    serialNo: "",
    isRookie: false,
    isAuto: false,
    grade: null,
    score: 90,
    sureness: { player: "sure", year: "sure", set: "sure", number: "sure", parallel: "sure" },
    parallelOptions: [{ name: "Base", serialRun: null }],
  };

  /** Waits without tapping anything: the shared waitFor taps the list's first row, and here the tap is the test. */
  async function until(check: () => boolean) {
    for (let i = 0; i < 80; i += 1) {
      if (check()) return;
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 20));
      });
    }
    throw new Error(text().slice(0, 600));
  }

  function closestDeps(seen: { identified: ScanCapture[]; misses: { closest: number; matches: number }[]; confirmed: string[] }, confirmedBefore: boolean | number = false) {
    return nativeDeps({
      scan: async () => FRONT,
      identify: async (capture) => {
        seen.identified.push(capture);
        return result(capture.pickedLines?.length ? [picked] : []);
      },
      solds: async (_capture, matches) => ({ matches, comp: { status: "none" }, query: null }),
      closest: async () => ({ player: "Mario Lemieux", readKey: "mariolemieux|hockey||||", cards: [confirmedBefore ? { ...TOPPS, confirmed: confirmedBefore === true ? 2 : confirmedBefore } : TOPPS, OPC] }),
      logMiss: (report) => void seen.misses.push({ closest: report.closest, matches: report.result?.matches.length ?? 0 }),
      confirm: (key, card) => void seen.confirmed.push(`${key} ${card.yearLabel} ${card.setBrand} #${card.cardNumber}`),
    });
  }

  it("shows the player's real cards to pick from, labeled, with nothing preselected, and logs the miss", async () => {
    const seen = { identified: [] as ScanCapture[], misses: [] as { closest: number; matches: number }[], confirmed: [] as string[] };
    const view = await mount("add", closestDeps(seen, true));
    try {
      await until(() => text().includes("Is it one of these?"));
      assert.ok(text().includes("We read Mario Lemieux, but not the year, set or card number"));
      assert.ok(!text().includes("We couldn't find this one yet"));
      assert.ok(!text().includes("Most likely"), "choices, not a guess");
      const rows = [...win.document.querySelectorAll('[data-pick="list"] li')].map((row) => row.textContent ?? "");
      assert.equal(rows.length, 2);
      assert.match(rows[0], /Picked by other collectors.*1985-86.*Topps.*#9/);
      assert.match(rows[1], /1985-86.*O-Pee-Chee.*#9/);
      assert.ok(!rows[1].includes("Picked by other collectors"));
      assert.ok(button("Add it step by step"), "the exact version can still be added by hand");
      assert.deepEqual(seen.misses, [{ closest: 2, matches: 0 }]);
      assert.deepEqual(seen.confirmed, []);
    } finally {
      view.unmount();
    }
  });

  it("one tap reads the same scan as that card; adding it saves the pick for the next collector", async () => {
    const seen = { identified: [] as ScanCapture[], misses: [] as { closest: number; matches: number }[], confirmed: [] as string[] };
    const view = await mount("add", closestDeps(seen));
    try {
      await until(() => text().includes("Is it one of these?"));
      const row = win.document.querySelector<HTMLElement>('[data-pick="list"] li button');
      await act(async () => row!.click());
      await waitFor(() => text().includes("Add to my collection"));
      assert.deepEqual(seen.identified[1].lines, [...FRONT.lines, "1985-86 TOPPS", "#9"]);
      assert.equal(seen.misses.length, 1, "the pick itself is not logged as a miss");
      assert.deepEqual(seen.confirmed, [], "nothing is saved until the collector adds it");
      await tapAdd();
      assert.deepEqual(seen.confirmed, ["mariolemieux|hockey|||| 1985-86 Topps #9"]);
    } finally {
      view.unmount();
    }
  });

  it("one collector's pick is one person's word: the note shows only from 2 picks", async () => {
    const seen = { identified: [] as ScanCapture[], misses: [] as { closest: number; matches: number }[], confirmed: [] as string[] };
    const view = await mount("add", closestDeps(seen, 1));
    try {
      await until(() => text().includes("Is it one of these?"));
      assert.ok(!text().includes("Picked by other collectors"));
      assert.equal(win.document.querySelectorAll('[data-pick="list"] li').length, 2, "the card is still a choice");
    } finally {
      view.unmount();
    }
  });

  it("\"Add it step by step\" after a miss keeps the read, so the card typed in can be remembered; a new scan clears it", async () => {
    const seen = { identified: [] as ScanCapture[], misses: [] as { closest: number; matches: number }[], confirmed: [] as string[] };
    const view = await mount("add", closestDeps(seen));
    try {
      await until(() => text().includes("Is it one of these?"));
      assert.equal(win.sessionStorage.getItem("cardflip.scan-miss"), null);
      await act(async () => button("Add it step by step").click());
      assert.equal(win.sessionStorage.getItem("cardflip.scan-miss"), "mariolemieux|hockey||||");
      assert.ok(pushed.includes("/cards/new"));
      await act(async () => button("Scan a card").click());
      await until(() => text().includes("Is it one of these?"));
      assert.equal(win.sessionStorage.getItem("cardflip.scan-miss"), null, "a new scan starts clean");
    } finally {
      view.unmount();
    }
  });

  it("only the player read (a match with a name and no year, set or card #) is shown the same way: his cards to pick from, never a bare name", async () => {
    const seen = { identified: [] as ScanCapture[], misses: [] as { closest: number; matches: number }[], confirmed: [] as string[] };
    const nameOnly: ScanMatch = { ...picked, yearLabel: "", setBrand: "", cardNumber: "", parallel: "", parallelOptions: [], sureness: { player: "sure", year: "unsure", set: "unsure", number: "unsure", parallel: "unsure" } };
    const view = await mount("add", { ...closestDeps(seen), identify: async (capture) => result(capture.pickedLines?.length ? [picked] : [nameOnly]) });
    try {
      await until(() => text().includes("Is it one of these?"));
      assert.ok(!text().includes("Add to my collection"), "a name alone is not a card to add");
      assert.equal(win.document.querySelectorAll('[data-pick="list"] li').length, 2);
      assert.deepEqual(seen.misses, [{ closest: 2, matches: 0 }]);
    } finally {
      view.unmount();
    }
  });

  it("the year and set read, the card # open among several of his cards: those cards to pick from, no sold search, and never one from sold titles on top", async () => {
    const seen = { identified: [] as ScanCapture[], misses: [] as { closest: number; matches: number }[], confirmed: [] as string[] };
    let searches = 0;
    let asked = 0;
    const open: ScanMatch = {
      ...picked,
      yearLabel: "1985-86",
      setBrand: "Topps",
      cardNumber: "",
      parallel: "",
      parallelOptions: [],
      sureness: { player: "sure", year: "sure", set: "likely", number: "unsure", parallel: "unsure" },
      cardChoices: [
        { cardNumber: "9", insertName: "" },
        { cardNumber: "ST-2", insertName: "Sticker Inserts" },
      ],
    };
    // What sold titles named: it stays below, never the answer.
    const fromTitles: ScanMatch = { ...picked, cardNumber: "ST-2", sureness: { ...picked.sureness, number: "unsure" } };
    const view = await mount("add", {
      ...closestDeps(seen),
      identify: async (capture) => {
        seen.identified.push(capture);
        return result(capture.pickedLines?.length ? [picked] : [open, fromTitles]);
      },
      solds: async (_capture, matches) => {
        searches += 1;
        return { matches, comp: { status: "none" }, query: null };
      },
      closest: async () => {
        asked += 1;
        return null;
      },
    });
    try {
      await until(() => text().includes("Is it one of these?"));
      assert.ok(text().includes("We read Mario Lemieux, 1985-86 Topps, but not the card number"), text().slice(0, 400));
      assert.ok(!text().includes("Add to my collection"), "no card is shown as the answer");
      assert.ok(!text().includes("Most likely"));
      const rows = [...win.document.querySelectorAll('[data-pick="list"] li')].map((row) => row.textContent ?? "");
      assert.equal(rows.length, 2);
      assert.match(rows[0], /1985-86 Topps #9/);
      assert.match(rows[1], /1985-86 Topps Sticker Inserts #ST-2/);
      assert.equal(searches, 0, "no sold search before the card is picked");
      assert.equal(asked, 0, "the choices are the checklist's own for that year and set");
      assert.deepEqual(seen.misses, [{ closest: 2, matches: 2 }]);
      const row = win.document.querySelectorAll<HTMLElement>('[data-pick="list"] li button')[1];
      await act(async () => row.click());
      await waitFor(() => text().includes("Add to my collection"));
      assert.deepEqual(seen.identified[1].lines, [...FRONT.lines, "1985-86 TOPPS", "#ST-2"]);
      assert.equal(searches, 1, "the picked card's own sales are looked up");
    } finally {
      view.unmount();
    }
  });

  it("a long pick list opens on 8 cards with Show all under them, and a row past the 8th still picks its own card", async () => {
    const seen = { identified: [] as ScanCapture[], misses: [] as { closest: number; matches: number }[], confirmed: [] as string[] };
    const open: ScanMatch = {
      ...picked,
      cardNumber: "",
      parallel: "",
      parallelOptions: [],
      sureness: { player: "sure", year: "sure", set: "likely", number: "unsure", parallel: "unsure" },
      cardChoices: Array.from({ length: 11 }, (_, index) => ({ cardNumber: index === 0 ? "9" : `IN-${index}`, insertName: index === 0 ? "" : "Inserts" })),
    };
    const view = await mount("add", {
      ...closestDeps(seen),
      identify: async (capture) => {
        seen.identified.push(capture);
        return result(capture.pickedLines?.length ? [picked] : [open]);
      },
    });
    try {
      await until(() => text().includes("Is it one of these?"));
      const cards = () => [...win.document.querySelectorAll<HTMLElement>('[data-pick="list"] li button:not([data-pick="show-all"])')];
      assert.equal(cards().length, 8);
      assert.match(cards()[0].textContent ?? "", /#9/, "the base card leads");
      const more = win.document.querySelector<HTMLElement>('[data-pick="show-all"]');
      assert.equal(more?.textContent, "Show all 11 cards");
      await act(async () => more!.click());
      assert.equal(cards().length, 11);
      assert.equal(win.document.querySelector('[data-pick="show-all"]'), null);
      await act(async () => cards()[10].click());
      await waitFor(() => text().includes("Add to my collection"));
      assert.deepEqual(seen.identified[1].lines.slice(-2), ["1985-86 TOPPS", "#IN-10"]);
    } finally {
      view.unmount();
    }
  });

  /** A raw 2026-27 Topps #277 the way the matcher returns it, and the rows that can sit under it. */
  const philon: ScanMatch = { ...picked, playerName: "Labaron Philon Jr.", sport: "Basketball", yearLabel: "2026-27", setBrand: "Topps", cardNumber: "277", parallel: "", serialRun: 50, serialNo: "50", parallelOptions: [] };
  const setOpen: ScanMatch = { ...philon, setBrand: "", sureness: { ...philon.sureness, set: "unsure" } };
  const hoops: ScanMatch = { ...philon, setBrand: "Hoops", cardNumber: "", otherBrand: true };
  const listRows = () => [...win.document.querySelectorAll('[data-pick="list"] li')].map((row) => row.textContent ?? "");

  it("the set open and two or more sets fit: one row per set, each with its set name, no sold search, and a tap reads the scan again as that set", async () => {
    const seen = { identified: [] as ScanCapture[], misses: [] as { closest: number; matches: number }[], confirmed: [] as string[] };
    let searches = 0;
    const open: ScanMatch = {
      ...setOpen,
      setChoices: [
        { setBrand: "Topps", yearLabel: "2026-27", cardNumber: "277" },
        { setBrand: "Topps Finest", yearLabel: "2026-27", cardNumber: "277" },
        { setBrand: "Topps Chrome", yearLabel: "2026-27", cardNumber: "" },
        { setBrand: "Hoops", yearLabel: "2026-27", cardNumber: "", otherBrand: true },
      ],
    };
    const view = await mount("add", {
      ...closestDeps(seen),
      identify: async (capture) => {
        seen.identified.push(capture);
        return result(capture.pickedLines?.length ? [philon] : [open]);
      },
      solds: async (_capture, matches) => {
        searches += 1;
        return { matches, comp: { status: "none" }, query: null };
      },
      closest: async () => null,
    });
    try {
      await until(() => text().includes("Is it one of these?"));
      assert.ok(text().includes("We read Labaron Philon Jr., #277, but not the set. Tap your card, or add it yourself."), text().slice(0, 400));
      assert.ok(!text().includes("Most likely"), "choices, not a guess");
      assert.ok(!text().includes("Add to my collection"), "no card is shown as the answer");
      const rows = listRows();
      assert.equal(rows.length, 4);
      assert.match(rows[0], /2026-27 Topps #277/);
      assert.match(rows[1], /2026-27 Topps Finest #277/);
      assert.match(rows[2], /2026-27 Topps Chrome/);
      assert.ok(!rows[2].includes("#"), "its card # is open");
      assert.match(rows[3], /Other brand.*2026-27 Hoops/);
      for (const row of rows.slice(0, 3)) assert.ok(!row.includes("Other brand"), row);
      assert.equal(win.document.querySelector('[data-pick="list"] ul')?.getAttribute("aria-label"), "Sets this card could be from");
      assert.equal(searches, 0, "no sold search before the set is picked");
      // A set with its # open adds the set's line alone.
      await act(async () => win.document.querySelectorAll<HTMLElement>('[data-pick="list"] li button')[2].click());
      await waitFor(() => text().includes("Add to my collection"));
      assert.deepEqual(seen.identified[1].lines, [...FRONT.lines, "2026-27 TOPPS CHROME"]);
      assert.equal(searches, 1, "the picked card's own sales are looked up");
      await tapAdd();
      assert.deepEqual(seen.confirmed, [], "a set picked with the set open is not filed for the next collector");
    } finally {
      view.unmount();
    }
  });

  it("a card with no set over a row that names one is never listed: the named rows to pick from, nothing preselected", async () => {
    const seen = { identified: [] as ScanCapture[], misses: [] as { closest: number; matches: number }[], confirmed: [] as string[] };
    const wrongNumber: ScanMatch = { ...setOpen, cardNumber: "1" };
    const fromTitles: ScanMatch = { ...philon, setBrand: "Hoops", cardNumber: "" };
    const view = await mount("add", {
      ...closestDeps(seen),
      identify: async (capture) => {
        seen.identified.push(capture);
        return result(capture.pickedLines?.length ? [{ ...fromTitles }] : [wrongNumber, fromTitles]);
      },
      closest: async () => null,
    });
    try {
      await until(() => text().includes("Is it one of these?"));
      assert.ok(text().includes("We read Labaron Philon Jr., #1, but not the set."), text().slice(0, 400));
      assert.ok(!text().includes("Most likely"));
      assert.ok(!text().includes("Pick your card"));
      const rows = listRows();
      assert.equal(rows.length, 1);
      assert.match(rows[0], /2026-27 Hoops/);
      assert.ok(!rows.some((row) => /2026-27 #1/.test(row)), "the card with no set is not a row");
    } finally {
      view.unmount();
    }
  });

  it("Pick your card: a row with no set under a card that names its set is left out, and a Hoops row kept last says Other brand", async () => {
    const seen = { identified: [] as ScanCapture[], misses: [] as { closest: number; matches: number }[], confirmed: [] as string[] };
    const view = await mount("add", {
      ...closestDeps(seen),
      identify: async (capture) => {
        seen.identified.push(capture);
        return result([philon, { ...setOpen, cardNumber: "1" }, hoops]);
      },
      closest: async () => null,
    });
    try {
      // A sure card opens on the card itself: the list is one tap away.
      await until(() => text().includes("Not this one? Pick another"));
      await act(async () => button("Not this one? Pick another").click());
      await until(() => listRows().length > 0);
      const rows = listRows();
      assert.equal(rows.length, 2, rows.join(" | "));
      assert.match(rows[0], /Most likely.*2026-27 Topps #277/);
      assert.ok(!rows[0].includes("Other brand"));
      assert.match(rows[1], /Other brand.*2026-27 Hoops/);
      const note = win.document.querySelector<HTMLElement>('[data-pick="quiet-note"]');
      assert.equal(note?.textContent, "Other brand");
      assert.ok(!/violet|A78BFA/.test(note?.className ?? ""), "a muted label: the accent stays on Most likely");
    } finally {
      view.unmount();
    }
  });
});

describe("every scan ends with a card added: the miss path", () => {
  const FRONT: ScanCapture = { lines: ["Cooper", "MARIO LEMIEUX", "C"], backLines: null, image: null, kind: "card" };
  const TOPPS = { playerName: "Mario Lemieux", sport: "Hockey", yearLabel: "1985-86", setBrand: "Topps", cardNumber: "9" };
  const READ = { player: "Mario Lemieux", year: "", set: "", number: "" };
  type Seen = { added: Record<string, unknown>[]; finishes: string[]; searched: string[]; misses: string[] };
  const fresh = (): Seen => ({ added: [], finishes: [], searched: [], misses: [] });

  async function until(check: () => boolean) {
    for (let i = 0; i < 80; i += 1) {
      if (check()) return;
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 20));
      });
    }
    throw new Error(text().slice(0, 600));
  }

  function missDeps(seen: Seen, overrides: Partial<ScanHubDeps> = {}) {
    return nativeDeps({
      scan: async () => FRONT,
      identify: async () => result([]),
      solds: async (_capture, matches) => ({ matches, comp: { status: "none" }, query: null }),
      readChips: async () => READ,
      findCards: async (query) => {
        seen.searched.push(query);
        const { matchFromCatalog } = await import("@/lib/scan/miss-finder");
        return [matchFromCatalog({ id: "t9", ...TOPPS, parallel: "Base" }), matchFromCatalog({ id: "o9", ...TOPPS, setBrand: "O-Pee-Chee", parallel: "Base" })];
      },
      logMiss: (report) => void seen.misses.push(report.leftForSearch ? "left" : "miss"),
      logFinish: (finish) => void seen.finishes.push(`${finish.path} ${finish.added.yearLabel} ${finish.added.setBrand} ${finish.added.sport}`),
      ...overrides,
    });
  }

  /** The hub inside a collection, so an add saves right here. `owned`: cards already in it. */
  async function mountInCollection(seen: Seen, deps: Partial<ScanHubDeps>, owned = 0, userId: string | null = null, username = "fixture_collector") {
    const { CollectionContext } = await import("@/components/collection-provider");
    const { SocialContext } = await import("@/components/social-provider");
    const social = { ready: true, mode: "local", user: userId ? { id: userId, username } : null };
    const collection = {
      ready: true,
      loaded: true,
      loadFailed: false,
      cards: Array.from({ length: owned }, (_, index) => ({ id: `old-${index}` })),
      syncError: null,
      getCard: () => undefined,
      addCard: (input: Record<string, unknown>) => {
        seen.added.push(input);
        return { card: { ...input, id: "new", createdAt: "", updatedAt: "" }, saved: Promise.resolve() };
      },
      updateCard: () => {
        throw new Error("not here");
      },
      removeCard: () => {},
      reload: async () => [],
    };
    pushed.length = 0;
    win.sessionStorage.clear();
    const { createRoot } = await import("react-dom/client");
    const host = win.document.createElement("div");
    win.document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => {
      root.render(createElement(AppRouterContext.Provider, { value: router }, createElement(SocialContext.Provider, { value: social as never }, createElement(CollectionContext.Provider, { value: collection as never }, createElement(ScanHub, { deps })))));
    });
    return {
      unmount() {
        act(() => root.unmount());
        host.remove();
      },
    };
  }

  const foundRows = () => [...win.document.querySelectorAll<HTMLButtonElement>('[data-miss="results"] li button')];

  it("Copy this read: the team gets it after a scan, with made-up digits for the cert and no photo. Nobody else sees it", async () => {
    const copyButton = () => win.document.querySelector<HTMLButtonElement>("[data-scan-copy-read] button");
    const copied: string[] = [];
    Object.defineProperty(win.navigator, "clipboard", { configurable: true, value: { writeText: async (value: string) => void copied.push(value) } });
    const slab = { ...FRONT, lines: [...FRONT.lines, "87654321"], image: "data:image/jpeg;base64,QUJD" };
    for (const [username, sees] of [["donnietaz", true], ["fixture_collector", false]] as const) {
      const seen = fresh();
      const view = await mountInCollection(seen, missDeps(seen, { scan: async () => slab }), 0, "fixture-user", username);
      try {
        await until(() => foundRows().length === 2);
        assert.equal(Boolean(copyButton()), sees, username);
        if (!sees) continue;
        assert.equal(copyButton()!.textContent, "Copy this read");
        await act(async () => copyButton()!.click());
        await until(() => copyButton()!.textContent === "Copied");
        assert.equal(copied.length, 1);
        assert.doesNotMatch(copied[0], /87654321|base64/);
        assert.match(copied[0], /12345678/);
      } finally {
        view.unmount();
      }
    }
  });

  it("a one-tap add saves public from the start once the collector said Show my cards, and private otherwise", async () => {
    const key = "slabhold.card-visibility.fixture-user";
    for (const [answer, expected] of [["public", true], ["private", false], [null, false]] as const) {
      const seen = fresh();
      const view = await mountInCollection(seen, missDeps(seen), 0, "fixture-user");
      try {
        if (answer) win.localStorage.setItem(key, answer);
        else win.localStorage.removeItem(key);
        await until(() => foundRows().length === 2);
        await act(async () => foundRows()[0].click());
        assert.equal(seen.added.length, 1);
        assert.equal(seen.added[0].isPublic, expected, `saved choice: ${answer}`);
      } finally {
        view.unmount();
        win.localStorage.removeItem(key);
      }
    }
  });

  it("search: the read fills the chips and the search, and one tap on a result adds the card with the same moment as a scan", async () => {
    const seen = fresh();
    const view = await mountInCollection(seen, missDeps(seen));
    try {
      await until(() => foundRows().length === 2);
      assert.equal(win.document.querySelector<HTMLInputElement>('[data-miss="chips"] input[aria-label="Player"]')?.value, "Mario Lemieux");
      assert.deepEqual(seen.searched, ["Mario Lemieux"], "already filled in, already searched");
      assert.deepEqual(seen.added, [], "nothing is added until the collector taps their card");
      await act(async () => foundRows()[0].click());
      assert.equal(seen.added.length, 1, "one tap");
      const card = seen.added[0] as { playerName: string; yearLabel: string; setBrand: string; cardNumber: string; parallel: string };
      assert.deepEqual([card.playerName, card.yearLabel, card.setBrand, card.cardNumber, card.parallel], ["Mario Lemieux", "1985-86", "Topps", "9", "Base"]);
      assert.ok(win.document.querySelector("[data-added-pop]"), "the same pop as any scanned card");
      // A first card: "Nice pickup" (sold prices, Post it, Scan another) opens on Collection, as after a normal scan.
      assert.match(win.sessionStorage.getItem("slabhold.firstPickup") ?? "", /"cardId":"new"/);
      assert.deepEqual(seen.finishes, ["search 1985-86 Topps Hockey"]);
      await until(() => pushed.includes("/collection"));
    } finally {
      view.unmount();
    }
  });

  it("suggestion: a card picked from the choices and added is logged as a suggestion", async () => {
    const seen = fresh();
    const picked = { ...fixtures.PREVIEW_SLAB, ...TOPPS, grade: null, parallel: "Base", serialRun: null, serialNo: "", parallelOptions: [{ name: "Base", serialRun: null }], sureness: { player: "sure", year: "sure", set: "sure", number: "sure", parallel: "sure" } } as ScanMatch;
    const view = await mountInCollection(
      seen,
      missDeps(seen, {
        identify: async (capture) => result(capture.pickedLines?.length ? [picked] : []),
        closest: async () => ({ player: "Mario Lemieux", readKey: "mariolemieux|hockey||||", cards: [TOPPS] }),
      }),
      3,
    );
    try {
      await until(() => text().includes("Is it one of these?"));
      assert.ok(text().includes("Not there? Find your card"), "the search is under the choices");
      await act(async () => win.document.querySelector<HTMLElement>('[data-pick="list"] li button')!.click());
      await waitFor(() => text().includes("Add to my collection"));
      assert.deepEqual(seen.finishes, [], "nothing is logged until the add");
      await tapAdd();
      assert.equal(seen.added.length, 1);
      assert.deepEqual(seen.finishes, ["suggestion 1985-86 Topps Hockey"]);
      assert.equal(win.sessionStorage.getItem("slabhold.firstPickup"), null, "not a first card: the pop, then the collection");
    } finally {
      view.unmount();
    }
  });

  it("scan: the card the scan showed, added as it is, is logged as scan; the hub never decides whether it was a miss", async () => {
    const seen = fresh();
    const view = await mountInCollection(seen, missDeps(seen, { scan: async () => CAPTURE, identify: async () => result([fixtures.PREVIEW_SLAB]), solds: fixtures.previewSolds }));
    try {
      await waitFor(() => text().includes("Add to my collection"));
      await tapAdd();
      assert.equal(seen.finishes.length, 1);
      assert.match(seen.finishes[0], /^scan /);
    } finally {
      view.unmount();
    }
  });

  it("None of these opens the search right here, filled in with the card that was shown", async () => {
    const seen = fresh();
    const view = await mountInCollection(seen, missDeps(seen, { scan: async () => CAPTURE, identify: async () => result([fixtures.PREVIEW_SLAB]), solds: fixtures.previewSolds }));
    try {
      await waitFor(() => text().includes("Add to my collection"));
      await act(async () => button("None of these").click());
      assert.ok(!pushed.includes("/cards/new"), "not sent away to start over");
      const box = win.document.querySelector<HTMLInputElement>('[data-miss="finder"] input[type="search"]');
      assert.ok(box?.value.startsWith(fixtures.PREVIEW_SLAB.playerName), box?.value);
      assert.ok(box?.value.includes(`#${fixtures.PREVIEW_SLAB.cardNumber}`));
      assert.equal(seen.misses.at(-1), "left", "leaving the card is logged");
      await until(() => foundRows().length === 2);
      // A slab's grade is never guessed for a search result: Add card asks for it.
      await act(async () => foundRows()[0].click());
      assert.equal(seen.added.length, 0);
      assert.ok(pushed.some((path) => path.startsWith("/cards/new")), pushed.join(", "));
      assert.match(win.sessionStorage.getItem("cardflip.scan-match") ?? "", /"autoSave":false/);
      assert.match(seen.finishes[0], /^search /);
    } finally {
      view.unmount();
    }
  });

  it("a scan whose kind is missing or unknown is never saved as raw: a search hit goes through Add card to ask the grade", async () => {
    for (const kind of [null, undefined, "unknown"]) {
      const seen = fresh();
      const view = await mountInCollection(seen, missDeps(seen, { scan: async () => ({ ...FRONT, kind }) as ScanCapture }));
      try {
        await until(() => foundRows().length === 2);
        await act(async () => foundRows()[0].click());
        assert.equal(seen.added.length, 0, `kind ${String(kind)}: not saved right here`);
        assert.equal(win.document.querySelector("[data-added-pop]"), null);
        assert.ok(pushed.some((path) => path.startsWith("/cards/new")), pushed.join(", "));
        assert.match(win.sessionStorage.getItem("cardflip.scan-match") ?? "", /"autoSave":false/, "Add card opens to ask, it doesn't save on open");
        assert.deepEqual(seen.finishes, ["search 1985-86 Topps Hockey"], "still logged as found by search");
      } finally {
        view.unmount();
      }
    }
  });

  it("typed: Add it step by step holds the miss for the card typed in next, and a new scan lets it go", async () => {
    const seen = fresh();
    const held: (string | null)[] = [];
    const view = await mountInCollection(seen, missDeps(seen, { holdFinish: (miss) => void held.push(miss ? `${miss.closest} ${miss.result?.matches.length ?? 0}` : null) }));
    try {
      await until(() => foundRows().length === 2);
      assert.deepEqual(held, [null], "a new scan starts clean");
      await act(async () => button("Add it step by step").click());
      assert.deepEqual(held, [null, "0 0"], "this scan's miss is held");
      assert.ok(pushed.includes("/cards/new"));
      assert.deepEqual(seen.finishes, [], "nothing is logged until the typed card saves");
      await act(async () => button("Scan a card").click());
      await until(() => held.length === 3);
      assert.equal(held[2], null);
    } finally {
      view.unmount();
    }
  });

  it("the scan's own read never reaches the catalog search as anything but words: no photo, no cert", async () => {
    const seen = fresh();
    const view = await mountInCollection(seen, missDeps(seen, { scan: async () => ({ ...FRONT, image: "data:image/jpeg;base64,AAAA" }) }));
    try {
      await until(() => foundRows().length === 2);
      assert.ok(seen.searched.every((query) => !query.includes("data:")));
    } finally {
      view.unmount();
    }
  });
});

describe("Not this card", () => {
  it("opens the pick list and search, and a pick is saved as a correction", async () => {
    const saved: { wasCorrected: boolean; source: string; hash: string; cardNumber: string; gradeCompany: string }[] = [];
    const view = await mount(
      "add",
      nativeDeps({
        scan: async () => ({ ...CAPTURE, image: "data:image/jpeg;base64,/9j/4AAQSkZJRg==" }),
        picture: async () => ({
          hash: "a1b2c3d4e5f60718",
          notice: null,
          source: "cardsight",
          confidence: "High",
          use: { playerName: "Luka Doncic", sport: "Basketball", yearLabel: "2018-19", setBrand: "Panini Prizm", setKnown: true, cardNumber: "280" },
          choices: [],
          hints: [],
          slab: null,
        }),
        feedback: (row) => saved.push(row),
        identify: async (capture) =>
          result([
            capture.named
              ? { ...fixtures.PREVIEW_SLAB, playerName: capture.named.playerName, yearLabel: capture.named.yearLabel, setBrand: capture.named.setBrand, cardNumber: capture.named.cardNumber }
              : fixtures.PREVIEW_SLAB,
          ]),
      }),
    );
    try {
      await waitFor(() => text().includes("Not this card?"));
      await act(async () => button("Not this card?").click());
      assert.match(text(), /Tap your card, or search/);
      assert.ok(win.document.querySelector("input"), "the search");
      await waitFor(() => saved.length === 1);
      assert.equal(saved[0].wasCorrected, true);
      assert.equal(saved[0].source, "pick_list");
      assert.equal(saved[0].hash, "a1b2c3d4e5f60718");
      assert.equal(saved[0].cardNumber, "280");
      assert.equal(saved[0].gradeCompany, "PSA");
      assert.equal("certNumber" in saved[0], false);
    } finally {
      view.unmount();
    }
  });

  /** Waits without tapping a pick-list row. waitFor would tap one. */
  async function settle(check: () => boolean) {
    for (let i = 0; i < 80; i += 1) {
      if (check()) return;
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 20));
      });
    }
    throw new Error(text().slice(0, 500));
  }

  function twoScans() {
    const saved: { wasCorrected: boolean; cardNumber: string; playerName: string }[] = [];
    let pictures = 0;
    const other = { playerName: "Jalen Green", sport: "Basketball", yearLabel: "2023-24", setBrand: "Panini Prizm", setKnown: true, cardNumber: "1" };
    return {
      saved,
      deps: nativeDeps({
        scan: async () => ({ ...CAPTURE, image: "data:image/jpeg;base64,/9j/4AAQSkZJRg==" }),
        picture: async () => {
          pictures += 1;
          if (pictures === 1) {
            return {
              hash: "a1b2c3d4e5f60718",
              notice: null,
              source: "cardsight" as const,
              confidence: "High" as const,
              use: { playerName: "Luka Doncic", sport: "Basketball", yearLabel: "2018-19", setBrand: "Panini Prizm", setKnown: true, cardNumber: "280" },
              choices: [],
              hints: [],
              slab: null,
            };
          }
          return { hash: "b2c3d4e5f6071822", notice: null, source: "cardsight" as const, confidence: "Low" as const, use: null, choices: [other], hints: [], slab: null };
        },
        feedback: (row) => saved.push(row),
        identify: async (capture) =>
          result([
            capture.named
              ? { ...fixtures.PREVIEW_SLAB, playerName: capture.named.playerName, yearLabel: capture.named.yearLabel, setBrand: capture.named.setBrand, cardNumber: capture.named.cardNumber }
              : fixtures.PREVIEW_SLAB,
          ]),
      }),
    };
  }

  it("after Not this card, closing and scanning a new photo does not save the next pick as a correction", async () => {
    const { saved, deps } = twoScans();
    const view = await mount("add", deps);
    try {
      await waitFor(() => text().includes("Not this card?"));
      await act(async () => button("Not this card?").click());
      assert.match(text(), /Tap your card, or search/);
      await act(async () => button("Close").click());
      assert.equal(win.document.querySelector('[role="dialog"]'), null);
      await act(async () => button("Scan a card").click());
      await settle(() => text().includes("Jalen Green"));
      const row = win.document.querySelector<HTMLButtonElement>('[data-pick="list"] button, [data-guess="list"] button');
      assert.ok(row);
      await act(async () => row.click());
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 40));
      });
      assert.equal(saved.filter((row) => row.wasCorrected).length, 0);
    } finally {
      view.unmount();
    }
  });

  it("Scan again clears the correction, so the next pick is not saved as one", async () => {
    const { saved, deps } = twoScans();
    const view = await mount("add", deps);
    try {
      await waitFor(() => text().includes("Not this card?"));
      await act(async () => button("Not this card?").click());
      await act(async () => button("Scan again").click());
      await settle(() => text().includes("Jalen Green"));
      const row = win.document.querySelector<HTMLButtonElement>('[data-pick="list"] button, [data-guess="list"] button');
      assert.ok(row);
      await act(async () => row.click());
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 40));
      });
      assert.equal(saved.filter((row) => row.wasCorrected).length, 0);
    } finally {
      view.unmount();
    }
  });

  it("a Not sure card, then a different card from Not this card, takes that card's label and price", async () => {
    const raw = { ...fixtures.PREVIEW_SERIAL, grade: null };
    const priced = (cents: number) => ({
      comp: {
        status: "ok" as const,
        sales: [{ priceCents: cents, soldAt: "2026-11-10" }],
        nSales: 1,
        medianCents: cents,
        lowCents: cents,
        highCents: cents,
        trend: null,
        asOf: null,
        source: "live" as const,
        parallel: "",
      },
      query: "fixture",
    });
    const view = await mount(
      "add",
      nativeDeps({
        scan: async () => ({ ...CAPTURE, kind: "card", image: null, lines: ["VICTOR WEMBANYAMA", "2023-24 PANINI PRIZM #136"] }),
        picture: async () => null,
        identify: async (capture) => result(capture.named ? [fixtures.PREVIEW_SLAB] : [raw, fixtures.PREVIEW_SLAB]),
        solds: async (capture, matches) => ({ matches, ...(capture.named ? priced(22000) : priced(4000)) }),
      }),
    );
    try {
      await waitFor(() => text().includes("Not this card?") && text().includes("Not sure"));
      assert.match(text(), /Compare with a sold listing/);
      assert.doesNotMatch(text(), /\$\d/, "Not sure holds the first card's price back");
      await act(async () => button("Not this card?").click());
      await settle(() => text().includes("Tap your card, or search") && text().includes("Luka Doncic"));
      const row = [...win.document.querySelectorAll("button")].find((node) => node.textContent?.includes("Luka Doncic"));
      assert.ok(row);
      await act(async () => row.click());
      await waitFor(() => text().includes("Matched") && text().includes("$220"));
      assert.equal(text().includes("Not sure"), false, "the label follows the picked card");
      assert.doesNotMatch(text(), /\$40/, "the first card's price does not stay");
      assert.ok(text().includes("Luka Doncic"));
    } finally {
      view.unmount();
    }
  });
});
