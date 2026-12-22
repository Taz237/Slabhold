import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, describe, it } from "node:test";
import { JSDOM } from "jsdom";
import { act, createElement, type ComponentType, type ReactNode } from "react";
import type { ScanMatch, ScanMatchResult } from "@/lib/scan/match";
import type { NamedCard } from "@/lib/scan/named-card";
import type { ScanFeedback } from "@/lib/scan/picture";
import type { PictureStep } from "@/lib/scan/picture-step";
import type { ScanCapture } from "@/lib/scan/session";
import type { ScanHubDeps } from "./scan-hub";

/**
 * The hybrid scan on the Scan screen: the picture match first, the pick list when it isn't sure,
 * the text reader when it has nothing, and the confirmed card saved for next time. Every answer
 * here is made up: no photo is sent and nothing is fetched.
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

const pushed: string[] = [];
const router = { back() {}, forward() {}, refresh() {}, hmrRefresh() {}, push: (href: string) => void pushed.push(href), replace() {}, prefetch() {} };

let ScanHub: ComponentType<{ deps?: Partial<ScanHubDeps> }>;
let fixtures: typeof import("@/lib/scan/preview-fixtures");
let ADD_SUCCESS_MS = 0;

before(async () => {
  ({ ScanHub } = await import("./scan-hub"));
  ({ ADD_SUCCESS_MS } = await import("./comp-sheet"));
  fixtures = await import("@/lib/scan/preview-fixtures");
});

after(() => win.close());

const PHOTO = "data:image/jpeg;base64,/9j/4AAQSkZJRg==";
/** A raw card whose back's bio names another player: the text reader alone would be tempted by it. */
const CAPTURE: ScanCapture = { lines: ["76ERS"], backLines: ["15", "Often compared to Hakeem Olajuwon.", "HAKEEM OLAJUWON"], image: PHOTO, kind: "card", backAsked: true };

const EMBIID: NamedCard = { playerName: "Joel Embiid", sport: "Basketball", yearLabel: "2019-20", setBrand: "Panini Prizm", setKnown: true, cardNumber: "15" };
const OTHER: NamedCard = { playerName: "Joel Embiid", sport: "Basketball", yearLabel: "2019-20", setBrand: "Donruss Optic", setKnown: true, cardNumber: "77" };
const HASH = "a1b2c3d4e5f60718";

function step(overrides: Partial<PictureStep>): PictureStep {
  return { hash: HASH, notice: null, source: "none", confidence: null, use: null, choices: [], hints: [], slab: null, ...overrides };
}

function match(overrides: Partial<ScanMatch> = {}): ScanMatch {
  return { ...fixtures.PREVIEW_RAW[0], catalogId: null, playerName: "Joel Embiid", sport: "Basketball", yearLabel: "2019-20", setBrand: "Panini Prizm", cardNumber: "15", parallel: "Base", serialRun: null, serialNo: "", grade: null, ...overrides };
}

const result = (matches: ScanMatch[]): ScanMatchResult => ({ matches, settled: true });

async function mount(deps: Partial<ScanHubDeps>) {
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

const text = () => win.document.body.textContent ?? "";

function button(name: string): HTMLElement {
  const found = [...win.document.querySelectorAll("button, a")].find((node) => node.getAttribute("aria-label") === name || node.textContent?.trim() === name);
  assert.ok(found, `control ${name}`);
  return found as HTMLElement;
}

async function waitFor(check: () => boolean, attempts = 100) {
  for (let i = 0; i < attempts; i += 1) {
    if (check()) return;
    // The reveal types in first: a tap on its label goes on.
    const label = win.document.querySelector<HTMLElement>('[data-reveal="label"]');
    if (label) await act(async () => label.click());
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
  }
  throw new Error(text().slice(0, 600));
}

async function tapAdd() {
  await act(async () => button("Add to my collection").click());
  await act(async () => new Promise((resolve) => setTimeout(resolve, ADD_SUCCESS_MS + 40)));
}

type Seen = { pictures: number; identified: ScanCapture[]; saved: ScanFeedback[] };

function hubDeps(seen: Seen, overrides: Partial<ScanHubDeps> = {}): Partial<ScanHubDeps> {
  return {
    scannerAvailable: async () => true,
    scan: async () => CAPTURE,
    pickAndRead: async () => CAPTURE,
    settle: async (capture) => capture,
    peek: async () => null,
    look: async () => null,
    picture: async () => {
      seen.pictures += 1;
      return step({});
    },
    feedback: (feedback) => void seen.saved.push(feedback),
    // The told card comes back as the card; with nothing told, the text reader's own answer.
    identify: async (capture) => {
      seen.identified.push(capture);
      return result([capture.named ? match({ playerName: capture.named.playerName, setBrand: capture.named.setBrand, cardNumber: capture.named.cardNumber }) : match({ playerName: "Hakeem Olajuwon", yearLabel: "1986-87", setBrand: "Fleer", cardNumber: "82" })]);
    },
    compLookup: fixtures.previewCompLookup,
    solds: async (_capture, matches) => ({ matches, comp: { status: "none" }, query: null }),
    photoCheck: async () => null,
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

const fresh = (): Seen => ({ pictures: 0, identified: [], saved: [] });

const AGREED_SURENESS = { player: "sure", year: "sure", set: "sure", number: "sure", parallel: "sure" } as const;

function pricedComp() {
  const solds = fixtures.PREVIEW_SOLDS_SERIAL;
  if (solds.status !== "done") throw new Error("preview solds");
  return solds.comp;
}

describe("the hybrid scan", () => {
  it("a slab's grade from the picture match is still on the scan after its back is read: never a raw card", async () => {
    const seen: Seen = { pictures: 0, identified: [], saved: [] };
    const slabRead = { company: "PSA", grade: "8", cert: "" };
    const front: ScanCapture = { lines: ["JADEN HARDY", "MAVERICKS"], backLines: null, image: PHOTO, kind: "slab" };
    const scans = [front, { lines: ["No. 248", "JADEN HARDY"], backLines: null, image: PHOTO, kind: "slab" } as ScanCapture];
    const view = await mount(
      hubDeps(seen, {
        scan: async () => scans.shift() ?? null,
        picture: async () => step({ slab: slabRead }),
        identify: async (capture) => {
          seen.identified.push(capture);
          return { matches: [match({ cardNumber: capture.backLines ? "248" : "", grade: { company: "PSA", number: "8", qualifier: "", certNumber: "", authentic: false, autoGrade: "" } })], settled: false, labelUnread: true };
        },
      }),
    );
    try {
      await waitFor(() => text().includes("Flip it over"));
      await act(async () => button("Scan the back").click());
      await waitFor(() => seen.identified.length > 1);
      assert.deepEqual(seen.identified[1].backLines, ["No. 248", "JADEN HARDY"]);
      assert.deepEqual(seen.identified[1].slabRead, slabRead);
    } finally {
      view.unmount();
    }
  });

  it("uses a High answer as the card: Joel Embiid stays Joel Embiid over the back's bio", async () => {
    const seen = fresh();
    const view = await mount(hubDeps(seen, { picture: async () => (seen.pictures++, step({ source: "cardsight", confidence: "High", use: EMBIID })) }));
    try {
      await waitFor(() => text().includes("Your card"));
      assert.ok(text().includes("Joel Embiid"));
      assert.equal(text().includes("Olajuwon"), false);
      assert.equal(seen.pictures, 1, "one picture match per scan");
      assert.equal(seen.identified.length, 1, "the text reader's own run is not needed");
      assert.deepEqual(seen.identified[0].named, EMBIID);
      // The card's own text still goes with it: the checklist and the serial number read from it.
      assert.deepEqual(seen.identified[0].lines, CAPTURE.lines);
      await tapAdd();
      assert.equal(seen.saved.length, 1);
      assert.deepEqual([seen.saved[0].hash, seen.saved[0].source, seen.saved[0].wasCorrected, seen.saved[0].confidence], [HASH, "cardsight", false, "High"]);
      assert.deepEqual([seen.saved[0].playerName, seen.saved[0].yearLabel, seen.saved[0].setBrand, seen.saved[0].cardNumber], ["Joel Embiid", "2019-20", "Panini Prizm", "15"]);
    } finally {
      view.unmount();
    }
  });

  it("uses a card collectors already confirmed, and still lets it be confirmed again", async () => {
    const seen = fresh();
    const view = await mount(hubDeps(seen, { picture: async () => step({ source: "memory", use: EMBIID }) }));
    try {
      await waitFor(() => text().includes("Your card"));
      assert.deepEqual(seen.identified[0].named, EMBIID);
      await tapAdd();
      assert.deepEqual([seen.saved[0].source, seen.saved[0].wasCorrected], ["memory", false]);
    } finally {
      view.unmount();
    }
  });

  it("the pick list row shows the collector's photo, not an empty box", async () => {
    const seen = fresh();
    const view = await mount(hubDeps(seen, { picture: async () => step({ source: "cardsight", confidence: "Medium", choices: [EMBIID] }) }));
    try {
      await waitFor(() => text().includes("Is it one of these?"));
      const img = win.document.querySelector<HTMLImageElement>('[data-guess="list"] [data-thumb="own"] img');
      assert.equal(img?.getAttribute("src"), PHOTO);
    } finally {
      view.unmount();
    }
  });

  it("shows the pick list for a less sure answer, and a tap is the answer", async () => {
    const seen = fresh();
    const view = await mount(hubDeps(seen, { picture: async () => step({ source: "cardsight", confidence: "Medium", choices: [EMBIID, OTHER] }) }));
    try {
      await waitFor(() => text().includes("Is it one of these?"));
      const rows = [...win.document.querySelectorAll<HTMLButtonElement>('[data-guess="list"] [data-pick="list"] button')];
      assert.equal(rows.length, 2);
      assert.ok(rows[0].textContent?.includes("Panini Prizm"));
      assert.ok(rows[1].textContent?.includes("Donruss Optic"));
      assert.ok(button("None of these"));
      // Nothing was picked for the collector: no card is read until they tap.
      assert.equal(seen.identified.length, 0);
      await act(async () => rows[1].click());
      await waitFor(() => text().includes("Your card"));
      assert.deepEqual(seen.identified[0].named, OTHER);
      assert.equal(seen.pictures, 0, "the tap doesn't ask the picture match again");
      await tapAdd();
      assert.deepEqual([seen.saved[0].source, seen.saved[0].wasCorrected, seen.saved[0].setBrand], ["pick_list", false, "Donruss Optic"]);
    } finally {
      view.unmount();
    }
  });

  it("goes on with the scan as it always has on None of these", async () => {
    const seen = fresh();
    const view = await mount(hubDeps(seen, { picture: async () => (seen.pictures++, step({ source: "cardsight", confidence: "Low", choices: [EMBIID] })) }));
    try {
      await waitFor(() => text().includes("Is it one of these?"));
      await act(async () => button("None of these").click());
      await waitFor(() => text().includes("Your card"));
      assert.equal(seen.identified.length, 1);
      assert.equal(seen.identified[0].named ?? null, null);
      assert.ok(text().includes("Hakeem Olajuwon"));
      assert.equal(seen.pictures, 1, "the picture match is not asked twice for one scan");
      await tapAdd();
      assert.deepEqual([seen.saved[0].source, seen.saved[0].wasCorrected], ["ocr", true]);
    } finally {
      view.unmount();
    }
  });

  it("reads the card's text exactly as before with no answer, an error or a timeout", async () => {
    for (const picture of [async () => step({}), async () => null, async () => Promise.reject(new Error("timeout"))] as ScanHubDeps["picture"][]) {
      const seen = fresh();
      const view = await mount(hubDeps(seen, { picture }));
      try {
        await waitFor(() => text().includes("Your card"));
        assert.equal(seen.identified.length, 1);
        assert.equal("named" in seen.identified[0], false);
        assert.equal("slabRead" in seen.identified[0], false);
        assert.deepEqual(seen.identified[0].lines, CAPTURE.lines);
        assert.deepEqual(seen.identified[0].backLines, CAPTURE.backLines);
      } finally {
        view.unmount();
      }
    }
  });

  it("falls back to the text reader when nothing we know fits the told card", async () => {
    const seen = fresh();
    const view = await mount(
      hubDeps(seen, {
        picture: async () => step({ source: "cardsight", confidence: "High", use: EMBIID }),
        identify: async (capture) => {
          seen.identified.push(capture);
          return capture.named ? { matches: [], unpinned: true, settled: false } : result([match({ playerName: "Tyrese Maxey", cardNumber: "40" })]);
        },
      }),
    );
    try {
      await waitFor(() => text().includes("Your card"));
      assert.equal(seen.identified.length, 2);
      assert.equal(seen.identified[1].named ?? null, null);
      assert.ok(text().includes("Tyrese Maxey"));
      await tapAdd();
      assert.equal(seen.saved[0].source, "ocr");
    } finally {
      view.unmount();
    }
  });

  it("lets a slab's grader, grade and cert from the picture match ride with the scan", async () => {
    const seen = fresh();
    const slab = { company: "PSA", grade: "10", cert: "12345678" };
    const view = await mount(hubDeps(seen, { picture: async () => step({ source: "cardsight", confidence: "High", use: EMBIID, slab }) }));
    try {
      await waitFor(() => seen.identified.length > 0);
      assert.deepEqual(seen.identified[0].slabRead, slab);
      assert.deepEqual(seen.identified[0].named, EMBIID);
    } finally {
      view.unmount();
    }
  });

  it("asks no picture match for a scan with no photo", async () => {
    const seen = fresh();
    const view = await mount(hubDeps(seen, { scan: async () => ({ ...CAPTURE, image: null }) }));
    try {
      await waitFor(() => text().includes("Your card"));
      assert.equal(seen.pictures, 0);
      await tapAdd();
      assert.equal(seen.saved.length, 0, "no fingerprint, nothing to remember");
    } finally {
      view.unmount();
    }
  });

  it("shows the server's admin notice, and nothing when there is none", async () => {
    const line = "CardSight no-cost scans almost used up (750/month). Upgrade is $14.95/month. Ask Donnie.";
    const seen = fresh();
    const view = await mount(hubDeps(seen, { picture: async () => step({ notice: line }) }));
    try {
      await waitFor(() => win.document.querySelector("[data-scan-admin-notice]") !== null);
      assert.equal(win.document.querySelector("[data-scan-admin-notice]")?.textContent, line);
    } finally {
      view.unmount();
    }
    const quiet = await mount(hubDeps(fresh()));
    try {
      await waitFor(() => text().includes("Your card"));
      assert.equal(win.document.querySelector("[data-scan-admin-notice]"), null);
    } finally {
      quiet.unmount();
    }
  });

  it("a High picture match that agrees says Matched, and the value stays", async () => {
    const seen = fresh();
    const agreed = match({
      parallel: "Blue",
      serialRun: 150,
      sureness: AGREED_SURENESS,
      versions: [{ name: "Blue", serialRun: 150 }, { name: "Base", serialRun: null }],
    });
    const view = await mount(
      hubDeps(seen, {
        picture: async () => (seen.pictures++, step({ source: "cardsight", confidence: "High", use: EMBIID })),
        identify: async (capture) => {
          seen.identified.push(capture);
          return result([agreed]);
        },
        solds: async (_capture, matches) => ({ matches, comp: pricedComp(), query: null }),
        compLookup: async () => pricedComp(),
      }),
    );
    try {
      await waitFor(() => win.document.querySelector('[data-slot="value-price"]') !== null);
      assert.match(text(), /Matched/);
      await act(async () => button("Matched").click());
      assert.match(text(), /The photo, the number and the version agree/);
    } finally {
      view.unmount();
    }
  });

  it("a text read says Not sure and does not show the sales as this card's value", async () => {
    const seen = fresh();
    const agreed = match({ parallel: "Blue", sureness: AGREED_SURENESS });
    const view = await mount(
      hubDeps(seen, {
        picture: async () => step({ source: "none" }),
        identify: async () => result([agreed]),
        solds: async (_capture, matches) => ({ matches, comp: pricedComp(), query: null }),
        compLookup: async () => pricedComp(),
      }),
    );
    try {
      await waitFor(() => win.document.querySelector('[data-slot="compare-instead"]') !== null);
      assert.equal(win.document.querySelector('[data-slot="value-price"]'), null);
      assert.match(text(), /Compare with a sold listing/);
      await act(async () => button("Not sure").click());
      assert.match(text(), /Read from the card's text/);
    } finally {
      view.unmount();
    }
  });
});
