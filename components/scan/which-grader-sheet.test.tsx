import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { JSDOM } from "jsdom";
import { act, createElement, type ComponentType } from "react";
import type { ConfirmSheetState } from "./confirm-sheet";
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

/* eslint-disable @typescript-eslint/no-explicit-any */
let CompSheet: ComponentType<any>;
let ConfirmSheet: ComponentType<any>;
let fixtures: typeof import("@/lib/scan/preview-fixtures");

before(async () => {
  ({ CompSheet } = await import("./comp-sheet"));
  ({ ConfirmSheet } = await import("./confirm-sheet"));
  fixtures = await import("@/lib/scan/preview-fixtures");
});

after(() => win.close());

/** What the server answers for a slab whose grader or grade didn't read: nothing searched, nothing priced. */
const ASKING = { status: "done", comp: { status: "grade" }, query: null } as const;

async function pickFirst(host: HTMLElement) {
  const label = host.querySelector<HTMLElement>('[data-reveal="label"]');
  if (label) {
    await act(async () => {
      label.click();
    });
  }
  const row = host.querySelector<HTMLButtonElement>('[data-pick="list"] button');
  if (!row) return;
  await act(async () => {
    row.click();
  });
}

async function mount(sheet: "comp" | "confirm", state: ConfirmSheetState, options: { reread?: boolean } = {}) {
  const calls = { grades: [] as string[], versions: [] as string[], lookups: [] as string[], added: [] as { match: ScanMatch; save: boolean }[] };
  const { createRoot } = await import("react-dom/client");
  const host = win.document.createElement("div");
  win.document.body.appendChild(host);
  const root = createRoot(host);
  const add = (match: ScanMatch, added: { save: boolean }) => calls.added.push({ match, save: added.save });
  const lookup = async (identity: { grade: string }) => {
    calls.lookups.push(identity.grade);
    return { status: "none" };
  };
  const shared = {
    photo: null,
    state,
    lookup,
    onClose: () => {},
    onVersion: (name: string) => calls.versions.push(name),
    ...(options.reread === false ? {} : { onGrade: (grade: string) => calls.grades.push(grade) }),
  };
  await act(async () => {
    root.render(
      sheet === "comp"
        ? createElement(CompSheet, { ...shared, onAdd: add, onScanAnother: () => {}, onSearch: () => {} })
        : createElement(ConfirmSheet, { ...shared, onConfirm: add, onStepByStep: () => {}, onRetake: () => {} }),
    );
  });
  await pickFirst(host);
  const button = (name: string) => [...host.querySelectorAll<HTMLButtonElement>("button")].find((node) => node.getAttribute("aria-label") === name || node.textContent?.trim() === name);
  const ask = () => host.querySelector<HTMLElement>('[data-slot="grade-ask"]');
  return {
    host,
    calls,
    button,
    ask,
    chips: () => [...(ask()?.querySelectorAll<HTMLButtonElement>("button") ?? [])].map((node) => node.textContent?.trim()),
    text: () => host.textContent ?? "",
    unmount: () => {
      act(() => root.unmount());
      host.remove();
    },
  };
}

const settle = () => act(async () => new Promise<void>((resolve) => setTimeout(resolve, 0)));

describe("a slab whose grader didn't read", () => {
  for (const sheet of ["comp", "confirm"] as const) {
    it(`${sheet}: asks "Which grader?" with PSA, BGS, SGC, CGC and Other; no price, no Raw, nothing looked up`, async () => {
      const view = await mount(sheet, { kind: "ready", matches: [fixtures.PREVIEW_SLAB_GRADER], solds: ASKING });
      try {
        assert.match(view.text(), /Which grader\?/);
        assert.match(view.text(), /Pick the grader to see its sold prices/);
        assert.deepEqual(view.chips(), ["PSA", "BGS", "SGC", "CGC", "Other", "Not graded"]);
        assert.doesNotMatch(view.text(), /\$\d/);
        // No Grade chip row with Raw picked, and the version isn't asked until the grader is known.
        assert.equal(view.button("Raw"), undefined);
        assert.equal(view.host.querySelector('[role="group"][aria-label="Parallel"]'), null);
        assert.equal(view.host.querySelector('[data-slot="pick-version"]'), null);
        assert.deepEqual(view.calls.lookups, []);
        assert.deepEqual(view.calls.grades, []);
      } finally {
        view.unmount();
      }
    });
  }

  it("every choice is a real button with a name, at least 44px tall by its class", async () => {
    const view = await mount("comp", { kind: "ready", matches: [fixtures.PREVIEW_SLAB_GRADER], solds: ASKING });
    try {
      const buttons = [...(view.ask()?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
      assert.equal(buttons.length, 6);
      for (const node of buttons) {
        assert.equal(node.getAttribute("type"), "button");
        assert.ok((node.getAttribute("aria-label") ?? node.textContent ?? "").trim().length > 0);
        assert.match(node.className, /min-h-11|h-11|min-h-12/);
      }
      assert.equal(view.button("Another grader")?.textContent?.trim(), "Other");
      assert.equal(view.ask()?.querySelector('[role="group"]')?.getAttribute("aria-label"), "Which grader?");
    } finally {
      view.unmount();
    }
  });

  it("a tap reads the slab again with that grader: the label's own grade number stays the label's", async () => {
    const view = await mount("comp", { kind: "ready", matches: [fixtures.PREVIEW_SLAB_GRADER], solds: ASKING });
    try {
      await act(async () => view.button("PSA")!.click());
      assert.deepEqual(view.calls.grades, ["PSA 10"]);
      // The price comes from that read, never from a lookup made here.
      assert.deepEqual(view.calls.lookups, []);
    } finally {
      view.unmount();
    }
  });

  it("Add before the grader is picked says so, and adds nothing", async () => {
    const view = await mount("confirm", { kind: "ready", matches: [fixtures.PREVIEW_SLAB_GRADER], solds: ASKING });
    try {
      await act(async () => view.button("Add to my collection")!.click());
      await settle();
      assert.match(view.host.querySelector('[role="alert"]')?.textContent ?? "", /Pick the grader first/);
      assert.deepEqual(view.calls.added, []);
    } finally {
      view.unmount();
    }
  });

  it("'Not graded' is the collector's own say: the Grade row comes back on Raw, and the version is asked as usual", async () => {
    const view = await mount("comp", { kind: "ready", matches: [fixtures.PREVIEW_SLAB_GRADER], solds: ASKING });
    try {
      await act(async () => view.button("Not graded")!.click());
      await settle();
      assert.equal(view.ask(), null);
      assert.equal(view.button("Raw")?.getAttribute("aria-pressed"), "true");
      assert.ok(view.host.querySelector('[role="group"][aria-label="Parallel"]'));
      assert.deepEqual(view.calls.grades, []);
      assert.deepEqual(view.calls.lookups, ["Raw"]);
    } finally {
      view.unmount();
    }
  });

  it("with nothing to read the slab again (a preview), a whole grade is kept on the sheet", async () => {
    const view = await mount("comp", { kind: "ready", matches: [fixtures.PREVIEW_SLAB_GRADER], solds: ASKING }, { reread: false });
    try {
      await act(async () => view.button("BGS")!.click());
      await settle();
      assert.equal(view.ask(), null);
      assert.equal(view.button("BGS 10")?.getAttribute("aria-pressed"), "true");
      assert.deepEqual(view.calls.lookups, ["BGS 10"]);
    } finally {
      view.unmount();
    }
  });
});

describe("a slab whose label was cut off under the grader", () => {
  it("asks \"Which grade?\" with the grade numbers, and the tap is read as that grader and grade", async () => {
    const view = await mount("comp", { kind: "ready", matches: [fixtures.PREVIEW_SLAB_GRADE], solds: ASKING });
    try {
      assert.match(view.text(), /Which grade\?/);
      assert.match(view.text(), /Pick the grade to see its sold prices/);
      assert.deepEqual(view.chips(), ["10", "9.5", "9", "8.5", "8", "7", "6", "5", "Not graded"]);
      assert.doesNotMatch(view.text(), /\$\d/);
      await act(async () => view.button("PSA 9")!.click());
      assert.deepEqual(view.calls.grades, ["PSA 9"]);
    } finally {
      view.unmount();
    }
  });

  it("Add before the grade is picked says so", async () => {
    const view = await mount("confirm", { kind: "ready", matches: [fixtures.PREVIEW_SLAB_GRADE], solds: ASKING });
    try {
      await act(async () => view.button("Add to my collection")!.click());
      await settle();
      assert.match(view.host.querySelector('[role="alert"]')?.textContent ?? "", /Pick the grade first/);
      assert.deepEqual(view.calls.added, []);
    } finally {
      view.unmount();
    }
  });
});

describe("a slab whose grade read never asks", () => {
  it("PSA 10 on the label: no 'Which grader?', the Grade row as it was", async () => {
    const view = await mount("comp", { kind: "ready", matches: [fixtures.PREVIEW_SLAB], solds: fixtures.PREVIEW_SOLDS });
    try {
      assert.equal(view.ask(), null);
      assert.doesNotMatch(view.text(), /Which grader\?|Which grade\?/);
      assert.equal(view.button("PSA 10")?.getAttribute("aria-pressed"), "true");
    } finally {
      view.unmount();
    }
  });
});
