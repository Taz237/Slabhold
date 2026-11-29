import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { JSDOM } from "jsdom";
import { act, createElement, type ComponentType } from "react";
import type { ScanMatch } from "@/lib/scan/match";
import type { ConfirmSheetState } from "./confirm-sheet";
import type { FindCards } from "./miss-finder";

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

type Props = {
  photo: string | null;
  state: ConfirmSheetState;
  onConfirm: (match: ScanMatch, options: { save: boolean }) => void;
  onStepByStep: () => void;
  onRetake: () => void;
  onPickClosest?: (index: number) => void;
  onFind?: FindCards;
  onAddFound?: (match: ScanMatch) => void;
  onClose: () => void;
};

let ConfirmSheet: ComponentType<Props>;
let finder: typeof import("@/lib/scan/miss-finder");
let closestMatch: typeof import("@/lib/scan/closest").closestMatch;

before(async () => {
  ({ ConfirmSheet } = await import("./confirm-sheet"));
  finder = await import("@/lib/scan/miss-finder");
  ({ closestMatch } = await import("@/lib/scan/closest"));
});

after(() => win.close());

const CATALOG = [
  { id: "t9", playerName: "Mario Lemieux", sport: "Hockey", yearLabel: "1985-86", setBrand: "Topps", cardNumber: "9", parallel: "Base" },
  { id: "o9", playerName: "Mario Lemieux", sport: "Hockey", yearLabel: "1985-86", setBrand: "O-Pee-Chee", cardNumber: "9", parallel: "Base" },
];

async function mount(state: ConfirmSheetState, find: FindCards | null = async () => CATALOG.map(finder.matchFromCatalog)) {
  const calls = { searched: [] as string[], added: [] as ScanMatch[], picked: [] as number[], stepByStep: 0, retake: 0 };
  const { createRoot } = await import("react-dom/client");
  const host = win.document.createElement("div");
  win.document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(
      createElement(ConfirmSheet, {
        photo: null,
        state,
        onConfirm: () => {},
        onStepByStep: () => void (calls.stepByStep += 1),
        onRetake: () => void (calls.retake += 1),
        onPickClosest: (index) => void calls.picked.push(index),
        ...(find
          ? {
              onFind: (query: string, signal: AbortSignal) => {
                calls.searched.push(query);
                return find(query, signal);
              },
              onAddFound: (match: ScanMatch) => void calls.added.push(match),
            }
          : {}),
        onClose: () => {},
      }),
    );
  });
  return {
    calls,
    unmount() {
      act(() => root.unmount());
      host.remove();
    },
  };
}

const text = () => win.document.body.textContent ?? "";
const chip = (label: string) => win.document.querySelector<HTMLInputElement>(`[data-miss="chips"] input[aria-label="${label}"]`);
const searchBox = () => win.document.querySelector<HTMLInputElement>('[data-miss="finder"] input[type="search"]');
const rows = () => [...win.document.querySelectorAll<HTMLButtonElement>('[data-miss="results"] li button')];
function button(name: string): HTMLButtonElement {
  const found = [...win.document.querySelectorAll("button")].find((node) => node.getAttribute("aria-label") === name || node.textContent?.trim() === name);
  assert.ok(found, `button ${name}`);
  return found as HTMLButtonElement;
}

async function until(check: () => boolean) {
  for (let i = 0; i < 80; i += 1) {
    if (check()) return;
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
  }
  throw new Error(text().slice(0, 600));
}

/** Types into a React-controlled input the way a keyboard does. */
async function type(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, "value")!.set!;
  await act(async () => {
    setter.call(input, value);
    input.dispatchEvent(new win.Event("input", { bubbles: true }));
  });
}

const READ = { player: "Mario Lemieux", year: "1985-86", set: "", number: "" };

describe("a miss shows what it read as chips you can fix", () => {
  it("each of player, year, set and card # is a named text box: read ones filled, the rest open", async () => {
    const view = await mount({ kind: "none", read: READ });
    try {
      assert.ok(text().includes("What we read"));
      assert.equal(chip("Player")?.value, "Mario Lemieux");
      assert.equal(chip("Year")?.value, "1985-86");
      assert.equal(chip("Set")?.value, "");
      assert.equal(chip("Set")?.placeholder, "Set", "an open chip says what it is");
      assert.equal(chip("Card #")?.value, "");
      assert.equal(win.document.querySelectorAll('[data-miss="chips"] input').length, 4);
      for (const input of win.document.querySelectorAll('[data-miss="chips"] input')) assert.match(input.className, /\bh-11\b/, "44px tall");
    } finally {
      view.unmount();
    }
  });

  it("fixing a chip rewrites the search with the fixed word, and searches again", async () => {
    const view = await mount({ kind: "none", read: READ });
    try {
      await until(() => rows().length === 2);
      await type(chip("Set")!, "Topps");
      assert.equal(searchBox()?.value, "Mario Lemieux 1985-86 Topps");
      await type(chip("Card #")!, "9");
      assert.equal(searchBox()?.value, "Mario Lemieux 1985-86 Topps #9");
      await until(() => view.calls.searched.at(-1) === "Mario Lemieux 1985-86 Topps #9");
    } finally {
      view.unmount();
    }
  });
});

describe("Find your card is already filled in", () => {
  it("opens with the words the scan read, searches without a tap, and one tap on a result adds that card", async () => {
    const view = await mount({ kind: "none", read: READ });
    try {
      assert.ok(text().includes("Find your card"));
      assert.equal(searchBox()?.value, "Mario Lemieux 1985-86");
      await until(() => rows().length === 2);
      assert.deepEqual(view.calls.searched, ["Mario Lemieux 1985-86"]);
      assert.match(rows()[0].textContent ?? "", /Mario Lemieux.*1985-86 Topps #9.*Base/, "a row names its version");
      assert.equal(rows()[1].getAttribute("aria-label"), "Add Mario Lemieux, 1985-86 O-Pee-Chee #9, Base");
      assert.equal(view.calls.added.length, 0, "nothing is picked for the collector");
      await act(async () => rows()[1].click());
      assert.equal(view.calls.added.length, 1);
      assert.equal(view.calls.added[0].setBrand, "O-Pee-Chee");
      assert.ok(rows().every((row) => row.disabled), "one tap, one add");
    } finally {
      view.unmount();
    }
  });

  it("the search box can be typed in directly", async () => {
    const view = await mount({ kind: "none", read: READ });
    try {
      await type(searchBox()!, "lemieux topps");
      await until(() => view.calls.searched.at(-1) === "lemieux topps");
      assert.equal(chip("Player")?.value, "Mario Lemieux", "the chips stay as read");
    } finally {
      view.unmount();
    }
  });

  it("no card for those words, or a search that failed: a calm line, never a red one, and step by step still there", async () => {
    const empty = await mount({ kind: "none", read: READ }, async () => []);
    try {
      await until(() => text().includes("No card matched those words"));
      assert.equal(win.document.querySelector('[role="alert"]'), null);
      await act(async () => button("Add it step by step").click());
      assert.equal(empty.calls.stepByStep, 1);
    } finally {
      empty.unmount();
    }
    const down = await mount({ kind: "none", read: READ }, async () => null);
    try {
      await until(() => text().includes("Search isn't answering right now"));
      assert.doesNotMatch(win.document.body.innerHTML, /rose-|red-/, "no error red");
    } finally {
      down.unmount();
    }
  });

  it("suggestions stay on top: the player's cards first, then the search, and nothing is picked silently", async () => {
    const cards = [closestMatch({ playerName: "Mario Lemieux", sport: "Hockey", yearLabel: "1985-86", setBrand: "Topps", cardNumber: "9" })];
    const view = await mount({ kind: "none", read: { ...finder.EMPTY_MISS_READ, player: "Mario Lemieux" }, closest: { player: "Mario Lemieux", cards, confirmed: [false] } });
    try {
      assert.ok(text().includes("Is it one of these?"));
      const list = win.document.querySelector('[data-pick="list"]')!;
      const find = win.document.querySelector('[data-miss="finder"]')!;
      assert.ok(list.compareDocumentPosition(find) & win.Node.DOCUMENT_POSITION_FOLLOWING, "the choices come before the search");
      assert.ok(text().includes("Not there? Find your card"));
      assert.equal(searchBox()?.value, "Mario Lemieux");
      await until(() => rows().length === 2);
      assert.deepEqual([view.calls.picked, view.calls.added], [[], []]);
      await act(async () => list.querySelector<HTMLButtonElement>("button")!.click());
      assert.deepEqual(view.calls.picked, [0]);
    } finally {
      view.unmount();
    }
  });
});

describe("nothing was read at all", () => {
  it("one calm line with Scan again and Search: no error red, no alert", async () => {
    const view = await mount({ kind: "none" });
    try {
      assert.ok(text().includes("Couldn't read this one. Try better light, or search it."));
      assert.equal(win.document.querySelector('[data-miss="finder"]'), null, "no chips for a read that has none");
      assert.equal(win.document.querySelector('[role="alert"]'), null);
      assert.doesNotMatch(win.document.querySelector('[role="dialog"]')!.innerHTML, /rose-|red-/);
      const buttons = [...win.document.querySelectorAll('[data-miss="no-read"] button')].map((node) => node.textContent?.trim());
      assert.deepEqual(buttons, ["Search", "Scan again"]);
      assert.deepEqual(view.calls.searched, [], "nothing is searched until asked");
      await act(async () => button("Scan again").click());
      assert.equal(view.calls.retake, 1);
    } finally {
      view.unmount();
    }
  });

  it("Search opens Find your card with empty chips and the keyboard on the box", async () => {
    const view = await mount({ kind: "none", read: finder.EMPTY_MISS_READ });
    try {
      await act(async () => button("Search").click());
      assert.ok(searchBox(), "the search is right here");
      assert.equal(searchBox()?.value, "");
      assert.equal(win.document.activeElement, searchBox());
      assert.equal(chip("Player")?.value, "");
      assert.ok(text().includes("Type a player, a set or a card number"));
      await type(searchBox()!, "lemieux");
      await until(() => rows().length === 2);
      await act(async () => rows()[0].click());
      assert.equal(view.calls.added[0]?.setBrand, "Topps");
    } finally {
      view.unmount();
    }
  });

  it("offline keeps its own note: a search can't run, so step by step and Retake stay", async () => {
    const view = await mount({ kind: "none", offline: true });
    try {
      assert.ok(text().includes("You're offline"));
      assert.equal(win.document.querySelector('[data-miss="finder"]'), null);
      assert.ok(button("Add it step by step"));
    } finally {
      view.unmount();
    }
  });
});
