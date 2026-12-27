import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { JSDOM } from "jsdom";
import { act, createElement, type ComponentType } from "react";
import type { QuickCompIdentity } from "@/lib/quick-comp/identity";
import type { ScanCompResult, SoldsState } from "@/lib/scan/comp";
import type { ScanMatch } from "@/lib/scan/match";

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
(win as unknown as { matchMedia: unknown }).matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });

/* eslint-disable @typescript-eslint/no-explicit-any */
let CompSheet: ComponentType<any>;
let fixtures: typeof import("@/lib/scan/preview-fixtures");

before(async () => {
  ({ CompSheet } = await import("./comp-sheet"));
  fixtures = await import("@/lib/scan/preview-fixtures");
});

after(() => win.close());

type State = { matches: ScanMatch[]; solds?: SoldsState; photoVersion?: { name: string; serialRun: number | null } };
const LOOKING: SoldsState = { status: "looking" };
const NONE: SoldsState = { status: "done", comp: { status: "none", searched: true }, query: "q" };

/** The whole sheet, as the scan shows it. */
async function mount(first: State) {
  const asked: { parallel: string; exact: boolean }[] = [];
  const added: { match: ScanMatch; save: boolean }[] = [];
  const { createRoot } = await import("react-dom/client");
  const host = win.document.createElement("div");
  win.document.body.appendChild(host);
  const root = createRoot(host);
  const lookup = async (identity: QuickCompIdentity, extra?: { exact?: boolean }): Promise<ScanCompResult> => {
    asked.push({ parallel: identity.parallel, exact: extra?.exact === true });
    return { status: "ok", sales: [{ priceCents: 4200, soldAt: "2026-10-10" }], nSales: 1, medianCents: null, lowCents: null, highCents: null, trend: null, asOf: null, source: "live", parallel: identity.parallel };
  };
  const noop = () => {};
  const show = (state: State) =>
    act(async () => {
      root.render(createElement(CompSheet, { photo: null, state: { kind: "ready", ...state }, lookup, onAdd: (match: ScanMatch, how: { save: boolean }) => added.push({ match, save: how.save }), onScanAnother: noop, onSearch: noop, onClose: noop }));
    });
  await show(first);
  const wait = async (check: () => boolean, what: string) => {
    for (let tries = 0; tries < 80 && !check(); tries += 1) await act(() => new Promise<void>((resolve) => setTimeout(resolve, 25)));
    assert.ok(check(), `waited for ${what}: ${host.textContent}`);
  };
  const ask = () => host.querySelector<HTMLElement>('[data-slot="pick-version"]');
  await wait(() => Boolean(ask()) || /Value|\$/.test(host.textContent ?? ""), "the card");
  const button = (name: string) => [...host.querySelectorAll<HTMLButtonElement>("button")].find((node) => (node.getAttribute("aria-label") ?? node.textContent ?? "").trim() === name);
  const tap = async (name: string) => {
    const found = button(name);
    assert.ok(found, `button ${name} in: ${ask()?.textContent}`);
    await act(async () => found.click());
  };
  return {
    host,
    asked,
    added,
    show,
    ask,
    tap,
    wait,
    button,
    title: () => ask()?.querySelector("h3")?.textContent ?? null,
    chips: () => [...(ask()?.querySelectorAll<HTMLElement>("[data-version]") ?? [])].map((node) => node.dataset.version),
    picked: () => [...host.querySelectorAll('[role="group"][aria-label="Parallel"] button[aria-pressed="true"]')].map((node) => node.getAttribute("aria-label")),
    unmount: () => (act(() => root.unmount()), host.remove()),
  };
}

describe("is it numbered, what color, then the versions left", () => {
  it("three taps lock the version and search its own sold prices", async () => {
    const view = await mount({ matches: [fixtures.PREVIEW_ASK], solds: fixtures.PREVIEW_SOLDS_ASK });
    try {
      assert.equal(view.title(), "Is it numbered?");
      assert.deepEqual(view.chips(), ["Base"], "only Base is offered by name, and nothing is preselected");
      assert.deepEqual(view.picked(), []);
      assert.deepEqual(view.asked, [], "nothing is searched before the version is locked");
      await view.tap("Not numbered");
      assert.equal(view.title(), "What color is it?");
      assert.equal(win.document.activeElement?.textContent, "What color is it?", "the new question takes the focus the old button had");
      await view.tap("Green");
      assert.equal(view.title(), "Pick your version");
      assert.deepEqual(view.chips(), ["Green Wave", "Green", "Green Ice"], "the one that sold leads");
      assert.match(view.ask()?.querySelector('[data-version="Green Wave"]')?.textContent ?? "", /\$18\.00 2 sold/);
      await view.tap("Green Ice");
      assert.equal(view.ask(), null);
      assert.deepEqual(view.picked(), ["Green Ice"]);
      assert.deepEqual(view.asked, [{ parallel: "Green Ice", exact: true }]);
    } finally {
      view.unmount();
    }
  });

  it("two taps when the number leaves a few, and one version of a color is locked right there", async () => {
    const view = await mount({ matches: [fixtures.PREVIEW_ASK], solds: NONE });
    try {
      await view.tap("Numbered to 99");
      assert.deepEqual(view.chips(), ["Purple Ice", "Purple Wave"]);
      await view.tap("Change the number, now /99");
      assert.equal(view.title(), "Is it numbered?");
      await view.tap("Not numbered");
      await view.tap("Orange Ice");
      assert.deepEqual(view.picked(), ["Orange Ice"]);
    } finally {
      view.unmount();
    }
  });

  it("a plain Base is one tap on the first question, and spends no search of its own", async () => {
    const view = await mount({ matches: [fixtures.PREVIEW_ASK], solds: NONE });
    try {
      assert.equal(view.title(), "Is it numbered?");
      await view.tap("Base");
      assert.deepEqual(view.picked(), ["Base"]);
      assert.ok(view.asked.every((ask) => !ask.exact), JSON.stringify(view.asked));
    } finally {
      view.unmount();
    }
  });

  it("an autograph or a numbered card is never offered as Base", async () => {
    const view = await mount({ matches: [fixtures.PREVIEW_VERSIONS], solds: NONE });
    try {
      assert.equal(view.title(), "What is it numbered to?");
      assert.deepEqual(view.chips(), []);
    } finally {
      view.unmount();
    }
  });

  it("Not sure keeps every version, and the whole list is always a tap away", async () => {
    const view = await mount({ matches: [fixtures.PREVIEW_ASK], solds: NONE });
    try {
      await view.tap("Not sure");
      await view.tap("Not sure");
      assert.equal(view.chips().length, 8);
      await view.tap("Show 25 more");
      assert.equal(view.chips().length, 33);
      await view.tap("Change the number, now Number not sure");
      await view.tap("See all 33 versions");
      assert.equal(view.chips().length, 33);
      await view.tap("Back to the questions");
      assert.equal(view.title(), "Is it numbered?");
    } finally {
      view.unmount();
    }
  });

  it("another number is typed; one we don't have is said, and Add card opens with the version open", async () => {
    const view = await mount({ matches: [fixtures.PREVIEW_ASK], solds: NONE });
    const type = async (value: string) => {
      await view.tap("Another number");
      const input = view.ask()?.querySelector("input");
      assert.ok(input);
      await act(async () => {
        Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, "value")!.set!.call(input, value);
        input.dispatchEvent(new win.Event("input", { bubbles: true }));
      });
      await act(async () => view.ask()?.querySelector("form")?.dispatchEvent(new win.Event("submit", { bubbles: true, cancelable: true })));
    };
    try {
      await type("12/35");
      assert.deepEqual(view.chips(), ["Red Shimmer"]);
      await view.tap("Change the number, now /35");
      await type("88");
      assert.match(view.ask()?.textContent ?? "", /We don't have a version with that number/);
      assert.deepEqual(view.chips(), []);
      await view.tap("Type the version");
      assert.equal(view.added.length, 1);
      assert.deepEqual([view.added[0].match.parallel, view.added[0].save], ["", false], "never saved as a guess");
    } finally {
      view.unmount();
    }
  });

  it("Change version goes back to the last question after a pick", async () => {
    const view = await mount({ matches: [fixtures.PREVIEW_ASK], solds: NONE });
    try {
      await view.tap("Numbered to 99");
      assert.ok(view.button("Mine isn't here"));
      await view.tap("Purple Ice, numbered to 99");
      await view.tap("Change version");
      assert.deepEqual(view.chips(), ["Purple Ice", "Purple Wave"]);
    } finally {
      view.unmount();
    }
  });
});

describe("while the prices are still loading", () => {
  it("the card and its question are up, and nothing moves when the prices land", async () => {
    const view = await mount({ matches: [fixtures.PREVIEW_ASK], solds: LOOKING });
    try {
      assert.match(view.host.textContent ?? "", /Jaxson Dart/);
      assert.equal(view.title(), "Is it numbered?");
      await view.tap("Not numbered");
      await view.tap("Green");
      const before = view.chips();
      assert.deepEqual(before, ["Green", "Green Ice", "Green Wave"]);
      await view.show({ matches: [fixtures.PREVIEW_ASK], solds: fixtures.PREVIEW_SOLDS_ASK });
      assert.deepEqual(view.chips(), before);
      assert.match(view.ask()?.querySelector('[data-version="Green Wave"]')?.textContent ?? "", /\$18\.00/);
    } finally {
      view.unmount();
    }
  });

  /** The sold search came back having named the parallel itself: the sheet starts over with it. */
  const named = (): ScanMatch => ({ ...fixtures.PREVIEW_ASK, parallel: "Silver", parallelSource: "sales", parallelOptions: [{ name: "Silver", serialRun: null }], sureness: { ...fixtures.PREVIEW_ASK.sureness, parallel: "likely" } });

  it("a version already picked is never swapped for the one the sales name", async () => {
    const view = await mount({ matches: [fixtures.PREVIEW_ASK], solds: LOOKING });
    try {
      await view.tap("Numbered to 99");
      await view.tap("Purple Wave, numbered to 99");
      await view.show({ matches: [named()], solds: NONE });
      assert.deepEqual(view.picked(), ["Purple Wave, numbered to 99"]);
      assert.deepEqual(view.asked, [{ parallel: "Purple Wave", exact: true }]);
    } finally {
      view.unmount();
    }
  });

  it("an answer already given stands: the question goes on from there", async () => {
    const view = await mount({ matches: [fixtures.PREVIEW_ASK], solds: LOOKING });
    try {
      await view.tap("Numbered to 99");
      await view.show({ matches: [named()], solds: NONE });
      assert.deepEqual(view.chips(), ["Purple Ice", "Purple Wave"]);
      assert.deepEqual(view.picked(), []);
    } finally {
      view.unmount();
    }
  });

  it("with nothing said yet, the sales' version is picked as before; another card starts clean", async () => {
    const view = await mount({ matches: [fixtures.PREVIEW_ASK], solds: LOOKING });
    try {
      await view.show({ matches: [named()], solds: NONE });
      assert.deepEqual(view.picked(), ["Silver"]);
    } finally {
      view.unmount();
    }
    const other = await mount({ matches: [fixtures.PREVIEW_ASK], solds: LOOKING });
    try {
      await other.tap("Numbered to 99");
      await other.show({ matches: [{ ...fixtures.PREVIEW_ASK, playerName: "Cam Ward", cardNumber: "301" }], solds: NONE });
      assert.equal(other.title(), "Is it numbered?");
    } finally {
      other.unmount();
    }
  });

  it("the photo check's version lands only when it fits what was said", async () => {
    const silver = { name: "Silver", serialRun: null };
    for (const [answer, picked] of [["Numbered to 99", []], ["Not numbered", ["Silver"]]] as const) {
      const matches = [fixtures.PREVIEW_ASK];
      const view = await mount({ matches, solds: NONE });
      try {
        await view.tap(answer);
        await view.show({ matches, solds: NONE, photoVersion: silver });
        assert.deepEqual(view.picked(), picked, answer);
      } finally {
        view.unmount();
      }
    }
  });
});

describe("a serial the scan read", () => {
  it("is never asked again: its versions show at once", async () => {
    const view = await mount({ matches: [{ ...fixtures.PREVIEW_ASK, serialRun: 99, serialNo: "12" }], solds: NONE });
    try {
      assert.equal(view.title(), "Pick your version");
      assert.deepEqual(view.chips(), ["Purple Ice", "Purple Wave"]);
    } finally {
      view.unmount();
    }
  });
});
