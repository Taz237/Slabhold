import "@/lib/test/server-only-stub";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { act, createElement, useContext, type ReactNode } from "react";
import { SaveTimeoutError } from "@/lib/save/attempt";
import { installDom } from "@/lib/test/dom";
import type { CardInput } from "@/lib/types";

const { win } = installDom();
for (const name of ["HTMLInputElement", "HTMLTextAreaElement", "MutationObserver", "sessionStorage"] as const) {
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value: win[name] });
}

/** A made-up collector. Nobody real. */
const ada = {
  id: "user-fixture",
  username: "fixture_collector",
  displayName: "Fixture Collector",
  bio: "",
  avatarDataUrl: null,
  accent: "#7C3AED",
  createdAt: new Date().toISOString(),
};
const CHOICE_KEY = "slabhold.card-visibility.user-fixture";

type Posted = { body: string; card: { id: string; playerName: string } | null; shareOfNewCard?: boolean };
let posts: Posted[] = [];
type PostResult = { error?: string; postId?: string };
let postResult: PostResult | Promise<PostResult> | "throw" = { postId: "post-1" };

function social() {
  return {
    ready: true,
    mode: "local",
    user: ada,
    resetPublicCards() {},
    createPost: async (input: Posted) => {
      posts.push(input);
      if (postResult === "throw") throw new Error("offline");
      return postResult;
    },
  };
}

function cardInput(playerName: string, isPublic = false): CardInput {
  return {
    playerName,
    year: 2023,
    yearLabel: "2023",
    setBrand: "Fixture Chrome",
    setIsCustom: false,
    cardNumber: "12",
    noNumber: false,
    grade: "",
    parallel: "Base",
    parallelIsCustom: false,
    serialRun: null,
    serialNo: null,
    isRookie: false,
    isAuto: false,
    isRelic: false,
    conditionType: "raw",
    gradeQualifier: "",
    certNumber: "",
    sport: "Football",
    purchasePrice: null,
    purchaseDate: "",
    estimatedSellPrice: 0,
    sellPrice: null,
    sellDate: null,
    notes: "",
    photoDataUrl: null,
    accent: "#7C3AED",
    category: "pc",
    isPublic,
  } as CardInput;
}

type Collection = {
  addCard: (input: CardInput) => { card: { id: string } };
  updateCard: (id: string, patch: { isPublic: boolean }) => unknown;
  cards: { id: string; isPublic?: boolean }[];
};
let collection: Collection | null = null;
/** What the sheet's next card saves do: fail outright, time out, or (null) work. */
let saveFails: ("error" | "timeout" | null)[] = [];
let updates: object[] = [];
let unmount: (() => void) | null = null;

/** The real collection (local mode), with the sheet mounted the way Collection mounts it. */
async function mount(props: { when?: boolean } = {}) {
  const { SocialContext } = await import("@/components/social-provider");
  const { CollectionProvider, CollectionContext } = await import("@/components/collection-provider");
  const { PostItOffer } = await import("@/components/post-it-offer");
  const { createRoot } = await import("react-dom/client");
  function Grab(): ReactNode {
    collection = useContext(CollectionContext) as unknown as Collection;
    return null;
  }
  const host = win.document.createElement("div");
  win.document.body.appendChild(host);
  const root = createRoot(host);
  /** Lets a test make the next card saves fail, the way a remote save can. */
  function FlakySaves({ children }: { children: ReactNode }): ReactNode {
    const real = useContext(CollectionContext) as unknown as { updateCard: (id: string, patch: object) => { saved: Promise<unknown> } };
    const value = {
      ...real,
      updateCard: (id: string, patch: object) => {
        const fail = saveFails.shift() ?? null;
        updates.push(patch);
        if (fail === "error") return { card: null, saved: Promise.reject(new Error("offline")) }; // the change is put back
        const result = real.updateCard(id, patch);
        return fail === "timeout" ? { ...result, saved: Promise.reject(new SaveTimeoutError(null)) } : result; // the change stays on screen
      },
    };
    return createElement(CollectionContext.Provider, { value: value as never }, children);
  }
  const tree = (next: { when?: boolean }) =>
    createElement(
      SocialContext.Provider,
      { value: social() as never },
      createElement(CollectionProvider, null, createElement(Grab), createElement(FlakySaves, null, createElement(PostItOffer, { when: next.when ?? true }))),
    );
  await act(async () => root.render(tree(props)));
  await settle();
  unmount = () => {
    act(() => root.unmount());
    host.remove();
  };
  return { rerender: async (next: { when?: boolean }) => act(async () => root.render(tree(next))) };
}

async function settle(ms = 20) {
  await act(async () => new Promise((resolve) => setTimeout(resolve, ms)));
}

/** Adds like the app does, then lets the next screen (a remount) take the offer. */
async function add(...names: string[]) {
  const ids: string[] = [];
  await act(async () => {
    for (const name of names) ids.push(collection!.addCard(cardInput(name)).card.id);
  });
  return ids;
}

async function addPublic(name: string) {
  let id = "";
  await act(async () => {
    id = collection!.addCard(cardInput(name, true)).card.id;
  });
  return [id];
}

function sheet() {
  return win.document.querySelector<HTMLElement>('[data-slot="post-it"] [role="dialog"]');
}

function button(name: string) {
  const found = [...(sheet()?.querySelectorAll<HTMLElement>("button") ?? [])].find((node) => node.textContent?.trim() === name);
  assert.ok(found, `button ${name}`);
  return found;
}

async function click(name: string) {
  const target = button(name);
  await act(async () => target.click());
  await settle();
}

function caption() {
  return sheet()?.querySelector<HTMLTextAreaElement>("textarea") ?? null;
}

/** An account with cards already, and (by default) a saved answer to the profile question. */
async function start(options: { answered?: "public" | "private" | null; when?: boolean } = {}) {
  const answered = options.answered === undefined ? "private" : options.answered;
  if (answered) win.localStorage.setItem(CHOICE_KEY, answered);
  const view = await mount({ when: false });
  // The first card has its own "Nice pickup" prompt: it never gets this sheet.
  await add("First Fixture");
  return view;
}

beforeEach(async () => {
  win.localStorage.clear();
  win.sessionStorage.clear();
  posts = [];
  saveFails = [];
  updates = [];
  postResult = { postId: "post-1" };
  (await import("@/lib/social/post-offer")).postOffers.reset();
});

afterEach(() => {
  unmount?.();
  unmount = null;
  collection = null;
});

describe("Post it, after a card is added", () => {
  it("shows after a single add: the card, a filled-in caption to edit, Post it and Not now", async () => {
    const view = await start();
    await add("Fixture Player");
    assert.equal(sheet(), null, "held back while another scene is up");
    await view.rerender({ when: true });
    await settle();
    const node = sheet();
    assert.ok(node, "the sheet");
    assert.equal(node.getAttribute("aria-modal"), "true");
    assert.equal(win.document.getElementById(node.getAttribute("aria-labelledby") ?? "")?.textContent, "Post it to your feed");
    assert.equal(caption()?.value, "Added Fixture Player 2023 Fixture Chrome to the collection");
    assert.equal(caption()?.disabled, false);
    assert.ok(node.querySelector("[data-slab], img, svg, [class*='aspect']"), "the card art");
    assert.deepEqual([...node.querySelectorAll("button")].map((item) => item.textContent?.trim()), ["Post it", "Not now"]);
    assert.equal(win.document.activeElement?.textContent, "Post it", "the keyboard stays down");
    assert.doesNotMatch(node.textContent ?? "", /\bfree\b/i);
  });

  it("sits centered and full width on a phone: never pushed to the right edge by a narrower max width", async () => {
    const view = await start();
    await add("Fixture Player");
    await view.rerender({ when: true });
    await settle();
    const node = sheet();
    assert.ok(node, "the sheet");
    const wrapper = node.parentElement;
    assert.equal(wrapper?.getAttribute("data-slot"), "post-it");
    const outer = (wrapper?.className ?? "").split(/\s+/);
    const panel = node.className.split(/\s+/);
    // "place-items-end" also sends the sheet to the right: on a phone wider than its max width it sat off center.
    assert.equal(outer.includes("place-items-end"), false, "not sent to the right edge");
    for (const name of ["flex", "items-end", "justify-center", "sm:items-center"]) assert.ok(outer.includes(name), name);
    // Full width on a phone of any size; the narrower card shape only from the sm breakpoint up.
    assert.ok(panel.includes("w-full"));
    assert.equal(panel.includes("max-w-sm"), false, "no max width on a phone");
    assert.ok(panel.includes("sm:max-w-sm"));
    for (const name of panel) assert.doesNotMatch(name, /^-?(?:left|right|ml|mr|translate-x)-/, "no sideways nudge");
  });

  it("the first card never gets it: Nice pickup already offers the post", async () => {
    await mount({ when: true });
    await add("First Fixture");
    await settle();
    assert.equal(sheet(), null);
  });

  it("one tap posts once, with the card attached and the edited caption, through the normal post", async () => {
    const view = await start();
    const [id] = await add("Fixture Player");
    await view.rerender({ when: true });
    await settle();
    const field = caption()!;
    const setter = Object.getOwnPropertyDescriptor(win.HTMLTextAreaElement.prototype, "value")?.set;
    await act(async () => {
      setter?.call(field, "Sunday pickup");
      field.dispatchEvent(new win.Event("input", { bubbles: true }));
    });
    const post = button("Post it");
    await act(async () => {
      post.click();
      post.click();
      post.click();
    });
    await settle(60);
    assert.equal(posts.length, 1, "three taps, one post");
    assert.equal(posts[0].body, "Sunday pickup");
    assert.equal(posts[0].card?.id, id);
    assert.equal(posts[0].shareOfNewCard, true, "the same card post Add card makes");
    assert.match(sheet()?.textContent ?? "", /Posted to your feed/);
    // Posting is what shows a private card.
    assert.equal(collection!.cards.find((card) => card.id === id)?.isPublic, true);
    await settle(1300);
    assert.equal(sheet(), null, "then it closes on its own");
    assert.equal(posts.length, 1);
  });

  it("a failed post says so, keeps the sheet and lets them try again", async () => {
    const view = await start();
    await add("Fixture Player");
    await view.rerender({ when: true });
    await settle();
    postResult = { error: "offline" };
    await click("Post it");
    await settle(40);
    assert.match(sheet()?.textContent ?? "", /Couldn't post it\. Try again\./);
    postResult = { postId: "post-2" };
    await click("Post it");
    await settle(40);
    assert.equal(posts.length, 2);
    assert.match(sheet()?.textContent ?? "", /Posted to your feed/);
  });

  it("a failed post leaves a private card private, even after Keep them private", async () => {
    const view = await start({ answered: null });
    const [id] = await add("Fixture Player");
    await view.rerender({ when: true });
    await settle();
    await click("Keep them private");
    postResult = { error: "offline" };
    await click("Post it");
    await settle(60);
    assert.match(sheet()?.textContent ?? "", /Couldn't post it\. Try again\./);
    assert.equal(collection!.cards.find((card) => card.id === id)?.isPublic, false, "no post, so still private");
    // The retry works, and only then is the card shown.
    postResult = { postId: "post-2" };
    await click("Post it");
    await settle(60);
    assert.equal(collection!.cards.find((card) => card.id === id)?.isPublic, true);
  });

  it("says the card is still public when the post fails and it can't be put back to private", async () => {
    const view = await start();
    const [id] = await add("Fixture Player");
    await view.rerender({ when: true });
    await settle();
    postResult = { error: "offline" };
    saveFails = [null, "error"]; // shown for the post, then the undo fails
    await click("Post it");
    await settle(60);
    assert.equal(collection!.cards.find((card) => card.id === id)?.isPublic, true);
    assert.match(sheet()?.textContent ?? "", /Couldn't post it\. This card is still public on your profile\./);
    assert.doesNotMatch(sheet()?.textContent ?? "", /Try again\./);
    // Another failed try, and the undo fails again: the note stays.
    saveFails = ["error"];
    await click("Post it");
    await settle(60);
    assert.match(sheet()?.textContent ?? "", /This card is still public on your profile\./);
    // A failed try whose undo works: private again, and the plain message.
    await click("Post it");
    await settle(60);
    assert.equal(collection!.cards.find((card) => card.id === id)?.isPublic, false);
    assert.doesNotMatch(sheet()?.textContent ?? "", /still public/);
    assert.match(sheet()?.textContent ?? "", /Couldn't post it\. Try again\./);
  });

  it("a timeout while showing the card still puts it back to private, and posts nothing", async () => {
    const view = await start();
    const [id] = await add("Fixture Player");
    await view.rerender({ when: true });
    await settle();
    saveFails = ["timeout"];
    await click("Post it");
    await settle(60);
    assert.equal(posts.length, 0, "no post for a card that may not be public");
    assert.deepEqual(updates.map((patch) => (patch as { isPublic?: boolean }).isPublic), [true, false], "the undo ran");
    assert.equal(collection!.cards.find((card) => card.id === id)?.isPublic, false);
    assert.match(sheet()?.textContent ?? "", /Couldn't post it\. Try again\./);
  });

  it("a timeout while showing the card, then a failed undo, says it is still public", async () => {
    const view = await start();
    await add("Fixture Player");
    await view.rerender({ when: true });
    await settle();
    saveFails = ["timeout", "error"];
    await click("Post it");
    await settle(60);
    assert.equal(posts.length, 0);
    assert.match(sheet()?.textContent ?? "", /Couldn't post it\. This card is still public on your profile\./);
  });

  it("a post that throws leaves a private card private too", async () => {
    const view = await start();
    const [id] = await add("Fixture Player");
    await view.rerender({ when: true });
    await settle();
    postResult = "throw";
    await click("Post it");
    await settle(60);
    assert.match(sheet()?.textContent ?? "", /Couldn't post it\. Try again\./);
    assert.equal(collection!.cards.find((card) => card.id === id)?.isPublic, false);
  });

  it("while a post is sending, Escape, the backdrop and Not now don't close the sheet", async () => {
    const view = await start();
    await add("Fixture Player");
    await view.rerender({ when: true });
    await settle();
    let finish: (value: { error?: string; postId?: string }) => void = () => {};
    postResult = new Promise((resolve) => (finish = resolve));
    await click("Post it");
    await act(async () => {
      win.document.dispatchEvent(new win.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    await act(async () => win.document.querySelector<HTMLElement>('[data-slot="post-it"] > button')!.click());
    await click("Not now");
    assert.ok(sheet(), "still open while it sends");
    await act(async () => finish({ error: "offline" }));
    await settle(60);
    assert.match(sheet()?.textContent ?? "", /Couldn't post it\. Try again\./, "the failure is seen");
    await click("Not now");
    assert.equal(sheet(), null, "closes again once it has settled");
  });

  it("posts the card as it is now: one switched to Private after the add is shown only by the post", async () => {
    const view = await start({ answered: "public" });
    const [id] = await addPublic("Fixture Player");
    // Added public, then switched to Private (the Added screen's switch) before the sheet.
    await act(async () => void collection!.updateCard(id, { isPublic: false }));
    await view.rerender({ when: true });
    await settle(40);
    assert.equal(collection!.cards.find((card) => card.id === id)?.isPublic, false, "Collection leaves it private");
    assert.match(sheet()?.textContent ?? "", /Posting shows this card on your profile/);
    postResult = { error: "offline" };
    await click("Post it");
    await settle(60);
    assert.equal(collection!.cards.find((card) => card.id === id)?.isPublic, false);
    postResult = { postId: "post-2" };
    await click("Post it");
    await settle(60);
    assert.equal(collection!.cards.find((card) => card.id === id)?.isPublic, true, "a card on the feed is a public card");
  });

  for (const how of ["Not now", "Escape", "backdrop"] as const) {
    it(`${how} closes it, posts nothing, and it never comes back for that card`, async () => {
      const view = await start();
      const [id] = await add("Fixture Player");
      await view.rerender({ when: true });
      await settle();
      if (how === "Not now") await click("Not now");
      else if (how === "Escape") {
        await act(async () => {
          win.document.dispatchEvent(new win.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
        });
      } else {
        const backdrop = win.document.querySelector<HTMLElement>('[data-slot="post-it"] > button');
        await act(async () => backdrop?.click());
      }
      await settle();
      assert.equal(sheet(), null);
      assert.equal(posts.length, 0);
      assert.equal(collection!.cards.find((card) => card.id === id)?.isPublic, false, "the card is untouched");
      await view.rerender({ when: false });
      await view.rerender({ when: true });
      await settle();
      assert.equal(sheet(), null, "never twice for the same card");
    });
  }

  it("batch adds show it one time, for the last card", async () => {
    const view = await start();
    await add("Fixture One", "Fixture Two", "Fixture Three");
    await view.rerender({ when: true });
    await settle();
    assert.equal(win.document.querySelectorAll('[data-slot="post-it"]').length, 1);
    assert.match(caption()?.value ?? "", /Fixture Three/);
    await click("Not now");
    await view.rerender({ when: false });
    await view.rerender({ when: true });
    await settle();
    assert.equal(sheet(), null, "not once per card");
  });
});

describe("Post it: show new cards on your profile?", () => {
  it("asks once, the first time, then goes on to the post; the answer is remembered", async () => {
    const view = await start({ answered: null });
    const [first] = await add("Fixture Player");
    await view.rerender({ when: true });
    await settle();
    assert.equal(win.document.getElementById(sheet()?.getAttribute("aria-labelledby") ?? "")?.textContent, "Show new cards on your profile?");
    assert.deepEqual([...sheet()!.querySelectorAll("button")].map((item) => item.textContent?.trim()), ["Show my cards", "Keep them private"]);
    assert.match(sheet()?.textContent ?? "", /price paid stays private/);
    await click("Show my cards");
    assert.equal(win.localStorage.getItem(CHOICE_KEY), "public");
    assert.equal(collection!.cards.find((card) => card.id === first)?.isPublic, true, "this card follows the answer");
    assert.ok(button("Post it"), "then the post step");
    await click("Not now");

    await view.rerender({ when: false });
    await add("Fixture Second");
    await view.rerender({ when: true });
    await settle();
    assert.ok(button("Post it"));
    assert.doesNotMatch(sheet()?.textContent ?? "", /Show new cards on your profile\?/, "never asked again");
  });

  it("Keep them private is remembered too, and Post it says it shows this one card", async () => {
    const view = await start({ answered: null });
    const [id] = await add("Fixture Player");
    await view.rerender({ when: true });
    await settle();
    await click("Keep them private");
    assert.equal(win.localStorage.getItem(CHOICE_KEY), "private");
    assert.equal(collection!.cards.find((card) => card.id === id)?.isPublic, false);
    assert.match(sheet()?.textContent ?? "", /Posting shows this card on your profile/);
    assert.equal(posts.length, 0);
  });

  it("a card added by hand as private, shown on Collection, stays private until they post it", async () => {
    const view = await start({ answered: "public" });
    const [id] = await add("Fixture Player");
    await view.rerender({ when: true });
    await settle(40);
    assert.equal(collection!.cards.find((card) => card.id === id)?.isPublic, false);
    assert.match(sheet()?.textContent ?? "", /Posting shows this card on your profile/);
  });
});
