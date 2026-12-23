import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, describe, it } from "node:test";
import { JSDOM } from "jsdom";
import { act, createElement, type ComponentType, type ReactNode } from "react";
import { CollectionContext } from "@/components/collection-provider";
import { SocialContext } from "@/components/social-provider";

const require = createRequire(process.cwd() + "/package.json");
const { AppRouterContext } = require(
  "next/dist/shared/lib/app-router-context.shared-runtime",
) as {
  AppRouterContext: {
    Provider: (props: { value: unknown; children?: ReactNode }) => ReactNode;
  };
};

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

const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "http://localhost:3000/cards/new",
  pretendToBeVisual: true,
});
const win = dom.window;

function expose(name: string, value: unknown) {
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
}

expose("window", win);
expose("document", win.document);
expose("navigator", win.navigator);
expose("HTMLElement", win.HTMLElement);
expose("HTMLInputElement", win.HTMLInputElement);
expose("HTMLSelectElement", win.HTMLSelectElement);
expose("HTMLTextAreaElement", win.HTMLTextAreaElement);
expose("HTMLFormElement", win.HTMLFormElement);
expose("Node", win.Node);
expose("Element", win.Element);
expose("localStorage", win.localStorage);
expose("sessionStorage", win.sessionStorage);
expose("requestAnimationFrame", win.requestAnimationFrame.bind(win));
expose("cancelAnimationFrame", win.cancelAnimationFrame.bind(win));
const quickComp: string[] = [];
const quickCompAnswer: () => Response = () => new Response(null, { status: 503 });
expose("fetch", async (input: unknown) => {
  const url = String(input);
  if (url.startsWith("/api/quick-comp")) {
    quickComp.push(url);
    return quickCompAnswer();
  }
  return new Response(null, { status: 404 });
});
// Quick Comp on, as in production when the flag is set. Read at render time.
process.env.NEXT_PUBLIC_QUICK_COMP = "1";

expose("IS_REACT_ACT_ENVIRONMENT", true);

type Saved = Record<string, unknown>;
type FormProps = {
  guided?: boolean;
  initialSport?: string;
  initialPrefill?: { player: string; year: string; set: string; number?: string; noNumber?: boolean } | null;
};
type Social = {
  user: { id: string; username: string } | null;
  postError: string | null;
  posts: Saved[];
};
let CardForm: ComponentType<FormProps>;

describe("Add card: a pasted card title", () => {
  before(async () => {
    ({ CardForm } = await import("@/components/card-form"));
  });

  after(() => {
    win.close();
  });

  /** Type in the search box, as a paste does: the whole text at once. */
  async function paste(text: string) {
    await act(async () => setNativeValue(playerInput(), text));
    await settle();
  }
  const rowText = () => win.document.body.textContent ?? "";
  /** The row under the search box, not a Recent chip with the same name. */
  const titleRow = (name: string) => {
    const row = win.document.querySelector<HTMLButtonElement>(`button[aria-label^="${name}, "]`);
    assert.ok(row, name);
    return row;
  };
  const JAZZ = "2025-26 Panini Donruss Zero Gravity Jazz #4 VJ Edgecombe (/49)";

  it("a pasted title saves the player and its details, and asks only for the parallel", async () => {
    const capture: Saved[] = [];
    const view = await mount({ guided: true, initialSport: "Basketball", initialPrefill: null }, capture);
    try {
      await waitFor(() => textIncludes("What's on the card?"));
      await paste(JAZZ);
      await waitFor(() => rowText().includes("2025-26 · Panini Donruss · #4 · /49"));
      assert.equal(rowText().includes("Use “"), false, "the title is never offered as the name");
      await clickButton(buttonWithText("VJ Edgecombe")!);
      await waitFor(() => textIncludes("Which parallel or insert?"));
      const preview = win.document.querySelector('[aria-label="Card preview"]')?.textContent ?? "";
      assert.match(preview, /VJ Edgecombe/);
      assert.match(preview, /2025-26 · Panini Donruss · #4/);
      await clickButton(buttonByLabel("Base")!);
      await waitFor(() => textIncludes("Look right?"));
      await clickButton(buttonWithText("Add to collection")!);
      await waitFor(() => capture.length === 1);
      assert.deepEqual([capture[0].playerName, capture[0].cardNumber, capture[0].setBrand, capture[0].yearLabel, capture[0].serialRun], ["VJ Edgecombe", "4", "Panini Donruss", "2025-26", 49]);
    } finally {
      view.unmount();
    }
  });

  it("Enter picks the player too, and a title that is missing a detail asks for it", async () => {
    const view = await mount({ guided: true, initialSport: "Basketball", initialPrefill: null });
    try {
      await waitFor(() => textIncludes("What's on the card?"));
      await paste("2025-26 Topps finest basketball Arrivals #A-3 VJ Edgecombe /25");
      await waitFor(() => textIncludes("VJ Edgecombe"));
      await act(async () => fire(playerInput(), new win.KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
      await settle();
      await waitFor(() => textIncludes("Which set?"));
    } finally {
      view.unmount();
    }
  });

  it("the step-by-step box reads a title the same way", async () => {
    const view = await mount({ guided: true, initialSport: "Basketball", initialPrefill: null });
    try {
      await waitFor(() => textIncludes("What's on the card?"));
      await clickText("Or add step by step");
      await waitFor(() => textIncludes("Who's on the card?"));
      await paste(JAZZ);
      await waitFor(() => Boolean(buttonWithText("VJ Edgecombe")));
      assert.equal(rowText().includes("Use “"), false);
      await clickButton(buttonWithText("VJ Edgecombe")!);
      await waitFor(() => textIncludes("What year is it?"));
      assert.equal(rowText().includes(JAZZ), false);
    } finally {
      view.unmount();
    }
  });

  it("says what to do when no name can be read, and a plain name still works", async () => {
    const view = await mount({ guided: true, initialSport: "Basketball", initialPrefill: null });
    try {
      await waitFor(() => textIncludes("What's on the card?"));
      await paste("2025-26 Topps Chrome Youthquake #YQ-3 /25");
      await waitFor(() => textIncludes("Type just the player's name."));
      assert.equal(rowText().includes("Use “"), false);
      await paste("Johnny Nobodyson Jr.");
      await waitFor(() => textIncludes("Use “Johnny Nobodyson Jr.”"));
      await clickText("Use “Johnny Nobodyson Jr.”");
      await waitFor(() => textIncludes("What year is it?"));
    } finally {
      view.unmount();
    }
  });

  it("one title's print run and insert never stay on the next card", async () => {
    const view = await mount({ guided: true, initialSport: "Basketball", initialPrefill: null });
    const preview = () => win.document.querySelector('[aria-label="Card preview"]')?.textContent ?? "";
    const backToPlayer = async () => {
      for (let step = 0; step < 6 && !textIncludes("What's on the card?"); step += 1) await clickButton(buttonByLabel("Back")!);
    };
    try {
      await waitFor(() => textIncludes("What's on the card?"));
      await paste(JAZZ);
      await waitFor(() => Boolean(buttonWithText("VJ Edgecombe")));
      await clickButton(buttonWithText("VJ Edgecombe")!);
      await waitFor(() => textIncludes("Which parallel or insert?"));
      assert.match(preview(), /\/49/);
      await backToPlayer();
      await paste("Cooper Flagg");
      await waitFor(() => Boolean(buttonWithText("Cooper Flagg")));
      await clickButton(buttonWithText("Cooper Flagg")!);
      await waitFor(() => textIncludes("What year is it?"));
      assert.doesNotMatch(preview(), /\/49/);
      // A second title with nothing to fill in clears it too.
      await backToPlayer();
      await paste(JAZZ);
      await waitFor(() => rowText().includes("#4 · /49"));
      await clickButton(titleRow("VJ Edgecombe"));
      await waitFor(() => textIncludes("Which parallel or insert?"));
      await backToPlayer();
      await paste("Shohei Ohtani #17");
      await waitFor(() => Boolean(buttonWithText("Shohei Ohtani")));
      await clickButton(buttonWithText("Shohei Ohtani")!);
      await waitFor(() => textIncludes("What year is it?"));
      assert.doesNotMatch(preview(), /\/49/);
      // So does a card from the Cards list.
      await backToPlayer();
      await paste(JAZZ);
      await waitFor(() => rowText().includes("#4 · /49"));
      await clickButton(titleRow("VJ Edgecombe"));
      await waitFor(() => textIncludes("Which parallel or insert?"));
      assert.match(preview(), /\/49/);
      await backToPlayer();
      await paste("Victor Wembanyama");
      const cardRow = () => win.document.querySelector<HTMLButtonElement>('button[aria-label^="Victor Wembanyama, 20"]');
      await waitFor(() => Boolean(cardRow()));
      await clickButton(cardRow()!);
      await waitFor(() => textIncludes("Which parallel or insert?"));
      assert.match(preview(), /Victor Wembanyama/);
      assert.doesNotMatch(preview(), /\/49/);
      await backToPlayer();
      await paste("2023 Panini Donruss Josh Allen Kaboom #12");
      await waitFor(() => rowText().includes("2023 · Panini Donruss · #12 · Kaboom"));
      await clickButton(buttonWithText("Josh Allen")!);
      await waitFor(() => textIncludes("Which parallel or insert?"));
      assert.match(preview(), /Kaboom/);
      await backToPlayer();
      await paste("2024 Panini Prizm Caleb Williams Silver #301");
      await waitFor(() => rowText().includes("2024 · Panini Prizm · #301 · Silver"));
      await clickButton(buttonWithText("Caleb Williams")!);
      await waitFor(() => textIncludes("Which parallel or insert?"));
      assert.match(preview(), /Silver/);
      assert.doesNotMatch(preview(), /Kaboom/);
    } finally {
      view.unmount();
    }
  });
});

function playerInput(): HTMLInputElement {
  const el = win.document.querySelector<HTMLInputElement>('input[data-field="playerName"]');
  assert.ok(el);
  return el;
}

/** Tailwind classes that give 44px or more, on the element or a wrapping hit area. */

function textIncludes(value: string): boolean {
  return win.document.body.textContent?.includes(value) === true;
}

function buttonWithText(label: string): HTMLButtonElement | undefined {
  return [...win.document.querySelectorAll("button")].find((node) => node.textContent?.trim() === label) ??
    [...win.document.querySelectorAll("button")].find((node) => node.textContent?.includes(label));
}

function buttonByLabel(label: string): HTMLButtonElement | null {
  if (label === "Base") {
    // The big Base button has a subtitle under its name.
    return (
      [...win.document.querySelectorAll("button")].find((node) =>
        node.textContent?.startsWith("BaseNo color"),
      ) ?? null
    );
  }
  return win.document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`) ??
    [...win.document.querySelectorAll("button")].find((node) => node.textContent?.trim() === label) ??
    null;
}

async function clickText(label: string) {
  const exact = [...win.document.querySelectorAll("button")].find((node) => node.textContent?.trim() === label);
  const el = exact ?? buttonWithText(label);
  assert.ok(el, `button ${label}`);
  await clickButton(el);
}

async function clickButton(el: HTMLElement) {
  await act(async () => {
    el.click();
  });
  await settle();
}

function fire(el: object, event: object) {
  (el as { dispatchEvent(ev: object): void }).dispatchEvent(event);
}

function setNativeValue(el: object, value: string) {
  const proto =
    el instanceof win.HTMLTextAreaElement
      ? win.HTMLTextAreaElement.prototype
      : el instanceof win.HTMLSelectElement
        ? win.HTMLSelectElement.prototype
        : win.HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  setter?.call(el, value);
  fire(el, new win.Event("input", { bubbles: true }));
  fire(el, new win.Event("change", { bubbles: true }));
}

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 60));
  });
}

async function waitFor(check: () => boolean, attempts = 100) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (check()) return;
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
  }
  throw new Error(win.document.body.textContent?.slice(0, 800) ?? "timed out");
}

function Harness({ children, capture, social }: { children?: ReactNode; capture: Saved[]; social: Social }) {
  const value = {
    ready: true,
    mode: "supabase" as const,
    user: social.user,
    createPost: async (draft: Saved) => {
      if (social.postError) return { error: social.postError, postId: null };
      social.posts.push(draft);
      return { error: null, postId: `post-${social.posts.length}` };
    },
  };
  let stored: Saved[] = [];
  const collection = {
    ready: true,
    loaded: true,
    cards: stored,
    syncError: null,
    getCard: () => undefined,
    addCard: (input: Saved) => {
      capture.push(input);
      const card = { ...input, id: (input.id as string) ?? "new-card", createdAt: "2026-11-10T00:00:00Z", updatedAt: "2026-11-10T00:00:00Z" };
      stored = [card];
      collection.cards = stored;
      return { card, saved: Promise.resolve() };
    },
    updateCard: (id: string, patch: Saved) => ({ card: { ...patch, id }, saved: Promise.resolve() }),
    removeCard() {},
    reload() {},
  };
  return createElement(
    AppRouterContext.Provider,
    { value: router },
    createElement(
      SocialContext.Provider,
      { value: value as never },
      createElement(CollectionContext.Provider, { value: collection as never }, children),
    ),
  );
}

async function mount(
  props: FormProps,
  capture: Saved[] = [],
  social: Social = { user: null, postError: null, posts: [] },
) {
  win.localStorage.clear();
  win.sessionStorage.clear();
  const { clearNewCardDraft } = await import("@/lib/cards/new-card-draft");
  const { clearFlowPosition } = await import("@/lib/cards/add-flow");
  const { clearDoorQuery } = await import("@/lib/cards/add-door");
  clearNewCardDraft();
  clearFlowPosition();
  clearDoorQuery();
  const { createRoot } = await import("react-dom/client");
  const host = win.document.createElement("div");
  win.document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(createElement(Harness, { capture, social }, createElement(CardForm, props)));
  });
  return {
    unmount() {
      act(() => root.unmount());
      host.remove();
    },
  };
}

/** Public / Private moved to the Added screen; a remembered Public (from the last add) is how a new card starts public. */
