import "@/lib/test/server-only-stub";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, createElement, type ReactNode } from "react";
import type { Root } from "react-dom/client";
import { afterEach, before, beforeEach, describe, it } from "node:test";
import { installDom } from "@/lib/test/dom";
import type { FeedCard } from "@/lib/catalog-feed/feed";
import type { ListedCardComment } from "@/lib/catalog-feed/card-client";
import type { SocialContextValue } from "@/components/social-provider";
import { REPORT_REASON_CHOICES } from "@/lib/safety/report";

installDom();

// react-dom reads the DOM when it loads, so it and the components load after installDom.
let createRoot: typeof import("react-dom/client").createRoot;
let CommentsSheet: typeof import("@/components/catalog-feed-comments").CommentsSheet;
let SafetyMenu: typeof import("@/components/safety-menu").SafetyMenu;
let SocialContext: typeof import("@/components/social-provider").SocialContext;
let client: typeof import("@/lib/catalog-feed/card-client").cardSocialClient;
before(async () => {
  ({ createRoot } = await import("react-dom/client"));
  ({ CommentsSheet } = await import("@/components/catalog-feed-comments"));
  ({ SafetyMenu } = await import("@/components/safety-menu"));
  ({ SocialContext } = await import("@/components/social-provider"));
  ({ cardSocialClient: client } = await import("@/lib/catalog-feed/card-client"));
});

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

// Made-up collectors. Nobody here is a real account.
const ME = id(1);
const KEV = id(2);
const OWNER = id(3);
const MY_COMMENT = id(601);
const KEVS_COMMENT = id(602);

type Viewer = { id: string; username: string; displayName: string; avatarDataUrl: null };
const me: Viewer = { id: ME, username: "riley", displayName: "Riley", avatarDataUrl: null };

function social(user: Viewer | null, lists: { blockedIds?: string[]; mutedIds?: string[] } = {}): SocialContextValue {
  return {
    user,
    blockedIds: lists.blockedIds ?? [],
    mutedIds: lists.mutedIds ?? [],
    applySafetyChange: () => {},
    refresh: async () => {},
  } as unknown as SocialContextValue;
}

const comment = (commentId: string, userId: string, username: string, body: string): ListedCardComment => ({
  id: commentId,
  userId,
  body,
  createdAt: new Date(Date.now() - 5 * 60000).toISOString(),
  author: { username, displayName: username, avatarUrl: null },
});

const card = (ownerId = OWNER) =>
  ({ id: id(40), commentCount: 2, owner: { id: ownerId, username: "sam", displayName: "Sam", avatarUrl: null } }) as unknown as FeedCard;

let root: Root | null = null;
let host: HTMLElement;
let listed: ListedCardComment[] = [];

beforeEach(() => {
  document.body.innerHTML = "";
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  listed = [comment(MY_COMMENT, ME, "riley", "Mine"), comment(KEVS_COMMENT, KEV, "kev", "Nobody wants this junk card.")];
  client.list = async () => listed;
});

afterEach(() => {
  if (root) act(() => root!.unmount());
  root = null;
});

async function flush(ms = 0) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

function mount(element: ReactNode, value: SocialContextValue) {
  act(() => root!.render(createElement(SocialContext.Provider, { value }, element)));
}

async function openComments(value: SocialContextValue, feedCard = card()) {
  mount(createElement(CommentsSheet, { card: feedCard, onClose: () => {}, onCountChange: () => {} }), value);
  for (let i = 0; i < 20 && !document.querySelector("[data-comments]"); i++) await flush(5);
  return [...document.querySelectorAll<HTMLElement>("[data-comments] > li")];
}

const moreButton = (row: Element) => row.querySelector<HTMLButtonElement>("button[aria-label='More']");
const menuItems = () => [...document.querySelectorAll<HTMLElement>("[data-menu-sheet] [role='menuitem']")].map((item) => item.textContent);
const reportDialog = () => document.querySelector<HTMLFormElement>("form[role='dialog']");

describe("Report on a card comment", () => {
  it("shows the ⋯ menu on other people's comments only, never on your own", async () => {
    const [mine, kevs] = await openComments(social(me));
    assert.match(mine.textContent ?? "", /Mine/);
    assert.equal(moreButton(mine), null, "no Report on my own comment");
    assert.ok(moreButton(kevs), "a menu on someone else's");
    // My own still has Delete, as before.
    assert.ok([...mine.querySelectorAll("button")].some((button) => button.textContent === "Delete"));
    assert.ok(![...kevs.querySelectorAll("button")].some((button) => button.textContent === "Delete"));
  });

  it("shows no menu signed out, or on a comment that hasn't posted yet", async () => {
    const rows = await openComments(social(null));
    assert.equal(rows.length, 2);
    for (const row of rows) assert.equal(moreButton(row), null);
    assert.match(readFileSync(join(process.cwd(), "components/catalog-feed-comments.tsx"), "utf8"), /\{!comment\.state && viewerId && comment\.userId !== viewerId \? \(/);
  });

  it("the card's owner keeps Delete on other people's comments and gets Report beside it", async () => {
    const owner: Viewer = { id: OWNER, username: "sam", displayName: "Sam", avatarDataUrl: null };
    const rows = await openComments(social(owner));
    for (const row of rows) {
      assert.ok([...row.querySelectorAll("button")].some((button) => button.textContent === "Delete"));
      assert.ok(moreButton(row));
    }
  });

  it("opens the same menu sheet as posts and replies, with Report comment and nothing else", async () => {
    const [, kevs] = await openComments(social(me));
    act(() => moreButton(kevs)!.click());
    const menu = document.querySelector<HTMLElement>("[data-menu-sheet]")!;
    assert.ok(menu, "the shared menu sheet");
    assert.equal(menu.querySelector("h2")?.textContent, "Options for @kev");
    assert.deepEqual(menuItems(), ["Report comment"]);
    assert.match(menu.className, /z-\[70\]/, "over the comments sheet");
  });

  it("opens the existing report sheet over the comments, with the same reasons", async () => {
    const [, kevs] = await openComments(social(me));
    act(() => moreButton(kevs)!.click());
    act(() => document.querySelector<HTMLElement>("[data-menu-sheet] [role='menuitem']")!.click());
    await flush(300);
    const form = reportDialog()!;
    assert.ok(form, "the report sheet");
    assert.equal(form.querySelector("h2")?.textContent, "Report comment");
    assert.deepEqual(
      [...form.querySelectorAll("label")].filter((label) => label.querySelector("input[type='radio']")).map((label) => label.textContent),
      REPORT_REASON_CHOICES.map((reason) => reason.label),
    );
    assert.ok(form.querySelector("textarea"), "optional details");
    assert.equal(form.querySelector<HTMLButtonElement>("button[type='submit']")?.disabled, true, "a reason first");
    const layer = form.parentElement!;
    assert.equal(layer.parentElement, document.body);
    assert.match(layer.className, /z-\[70\]/, "over the comments sheet (z-60), not under it");
    assert.match(document.querySelector<HTMLElement>("[data-feed-sheet]")!.className, /z-\[60\]/);
    // The comment and its sheet are still there behind it.
    assert.match(document.querySelector("[data-comments]")?.textContent ?? "", /Nobody wants this junk card\./);
  });

  it("leaves comments from muted or blocked accounts drawn as the list gives them", async () => {
    const rows = await openComments(social(me, { mutedIds: [KEV], blockedIds: [KEV] }));
    assert.equal(rows.length, 2, "the sheet shows what the read returns; blocks are applied by that read");
    act(() => moreButton(rows[1])!.click());
    assert.deepEqual(menuItems(), ["Report comment"], "no mute or block rows are added here");
    const list = readFileSync(join(process.cwd(), "lib/catalog-feed/card-client.ts"), "utf8");
    assert.match(list, /from\("card_comments"\)\s*\.select\("id, user_id, body, created_at"\)/);
  });
});

describe("Sending a card comment report", () => {
  type Sent = { targetType: string; targetId: string; reportedUserId: string; reason: string; details?: string | null };

  async function openReport(submitReport: (input: Sent) => Promise<{ ok: true } | { ok: false; error: string }>) {
    mount(
      createElement(SafetyMenu, {
        targetType: "card_comment",
        targetId: KEVS_COMMENT,
        reportedUserId: KEV,
        username: "kev",
        reportOnly: true,
        actions: { submitReport },
      }),
      social(me),
    );
    act(() => document.querySelector<HTMLButtonElement>("button[aria-label='More']")!.click());
    act(() => document.querySelector<HTMLElement>("[data-menu-sheet] [role='menuitem']")!.click());
    await flush(300);
    return reportDialog()!;
  }

  async function send(form: HTMLFormElement, reason: string, details = "") {
    act(() => form.querySelector<HTMLInputElement>(`input[value='${reason}']`)!.click());
    if (details) {
      const field = form.querySelector("textarea")!;
      act(() => {
        Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")!.set!.call(field, details);
        field.dispatchEvent(new window.Event("input", { bubbles: true }));
      });
    }
    await act(async () => {
      form.querySelector<HTMLButtonElement>("button[type='submit']")!.click();
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
  }

  it("submits the comment, the reason and the details, then confirms like every other report", async () => {
    const sent: Sent[] = [];
    const form = await openReport(async (input) => {
      sent.push(input);
      return { ok: true };
    });
    await send(form, "harassment", "Keeps calling people names");
    assert.deepEqual(sent, [
      { targetType: "card_comment", targetId: KEVS_COMMENT, reportedUserId: KEV, reason: "harassment", details: "Keeps calling people names" },
    ]);
    assert.equal(reportDialog(), null, "the sheet closes");
    const toast = document.querySelector<HTMLElement>("[role='status']")!;
    assert.equal(toast.textContent, "Thanks, we'll review it");
    assert.match(toast.className, /z-\[70\]/, "shown over the comments sheet");
  });

  it("confirms a second report of the same comment the same way (the server treats a duplicate as sent)", async () => {
    let calls = 0;
    const submit = async () => {
      calls += 1;
      return { ok: true as const };
    };
    await send(await openReport(submit), "spam");
    assert.equal(document.querySelector("[role='status']")?.textContent, "Thanks, we'll review it");
    act(() => document.querySelector<HTMLButtonElement>("button[aria-label='More']")!.click());
    act(() => document.querySelector<HTMLElement>("[data-menu-sheet] [role='menuitem']")!.click());
    await flush(300);
    await send(reportDialog()!, "spam");
    assert.equal(calls, 2);
    assert.equal(reportDialog(), null);
    assert.equal(document.querySelector("[role='status']")?.textContent, "Thanks, we'll review it");
  });

  it("keeps the sheet open and says why when the report can't be saved", async () => {
    const form = await openReport(async () => ({ ok: false, error: "Comment reports aren't switched on yet. Try again later." }));
    await send(form, "spam");
    assert.ok(reportDialog(), "still open");
    assert.match(reportDialog()!.textContent ?? "", /Comment reports aren't switched on yet\. Try again later\./);
    assert.equal(document.querySelector("[role='status']"), null);
  });

  it("is not offered on your own comment", () => {
    mount(
      createElement(SafetyMenu, { targetType: "card_comment", targetId: MY_COMMENT, reportedUserId: ME, username: "riley", reportOnly: true }),
      social(me),
    );
    assert.equal(document.querySelector("button[aria-label='More']"), null);
  });

  it("keeps Mute and Block on posts and replies", () => {
    mount(createElement(SafetyMenu, { targetType: "reply", targetId: id(700), reportedUserId: KEV, username: "kev" }), social(me));
    act(() => document.querySelector<HTMLButtonElement>("button[aria-label='More']")!.click());
    assert.deepEqual(menuItems(), ["Report reply", "Mute @kev", "Block @kev"]);
  });
});
