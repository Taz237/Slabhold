import "@/lib/test/server-only-stub";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, afterEach, beforeEach, describe, it } from "node:test";
import { act, createElement, type ReactNode } from "react";
import type { Root } from "react-dom/client";
import { installDom } from "@/lib/test/dom";
import { CollectionContext } from "@/components/collection-provider";
import { SocialContext } from "@/components/social-provider";
import type { Notification } from "@/lib/social/types";

after(() => new Promise((resolve) => setTimeout(resolve, 1500)));
installDom();

const require = createRequire(process.cwd() + "/package.json");
type Provider = { Provider: (props: { value: unknown; children?: ReactNode }) => ReactNode };
const { AppRouterContext } = require("next/dist/shared/lib/app-router-context.shared-runtime") as { AppRouterContext: Provider };
const { PathnameContext } = require("next/dist/shared/lib/hooks-client-context.shared-runtime") as { PathnameContext: Provider };

const router = { back() {}, forward() {}, refresh() {}, push() {}, replace() {}, prefetch() {} };

// Made-up collectors and ids.
const CARD = "00000000-0000-4000-8000-000000000040";
const COMMENT = "00000000-0000-4000-8000-000000000060";
const ME = { id: "me", username: "owner", displayName: "Owner", createdAt: "2026-01-01T00:00:00Z" };
const KEV = { id: "kev", username: "kev", displayName: "Kev", createdAt: "2026-01-01T00:00:00Z" };

function note(partial: Partial<Notification>): Notification {
  return {
    id: "n1",
    recipientId: ME.id,
    actorId: KEV.id,
    kind: "card_like",
    postId: null,
    preview: null,
    href: null,
    metadata: { card_id: CARD },
    createdAt: new Date(Date.now() - 60_000).toISOString(),
    read: false,
    ...partial,
  };
}

let marked: string[][] = [];

function screen(child: ReactNode, notifications: Notification[], seenOnOpen: Notification[]) {
  const social = {
    ready: true,
    inboxReady: true,
    mode: "supabase",
    user: ME,
    profiles: [ME, KEV],
    notifications,
    commentsFor: () => [],
    refresh: async () => [],
    refreshInbox: async () => seenOnOpen,
    markNotificationsRead: (ids?: readonly string[]) => {
      marked.push([...(ids ?? [])]);
    },
    inboxMore: { notifications: false, messages: false },
    loadOlderNotifications: async () => {},
  };
  return createElement(
    AppRouterContext.Provider,
    { value: router },
    createElement(
      PathnameContext.Provider,
      { value: "/notifications" },
      createElement(
        SocialContext.Provider,
        { value: social as never },
        createElement(CollectionContext.Provider, { value: { ready: true, cards: [] } as never }, child),
      ),
    ),
  );
}

let root: Root | null = null;
let host: HTMLElement;

beforeEach(async () => {
  const { createRoot } = await import("react-dom/client");
  marked = [];
  document.body.innerHTML = "";
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  (globalThis as { fetch?: unknown }).fetch = async () =>
    new Response(JSON.stringify({}), { status: 200, headers: { "content-type": "application/json" } });
});

afterEach(() => {
  if (root) act(() => root!.unmount());
  root = null;
});

async function render(node: ReactNode) {
  await act(async () => root!.render(node));
  await act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
}

describe("card notifications on the notifications screen", () => {
  it("shows who liked and who commented, each linked to the card or the comment", async () => {
    const { NotificationsView } = await import("@/components/notifications-view");
    const notes = [
      note({ id: "like-1" }),
      note({ id: "comment-1", kind: "card_comment", preview: "Clean card", metadata: { card_id: CARD, comment_id: COMMENT } }),
    ];
    await render(screen(createElement(NotificationsView), notes, notes));
    const rows = [...host.querySelectorAll<HTMLAnchorElement>("li > a")];
    const liked = rows.find((row) => /liked your card/.test(row.textContent ?? ""));
    const commented = rows.find((row) => /commented on your card/.test(row.textContent ?? ""));
    assert.ok(liked && commented);
    assert.match(liked.textContent ?? "", /Kev liked your card/);
    assert.equal(liked.getAttribute("href"), `/catalog?card=${CARD}`);
    assert.match(commented.textContent ?? "", /Kev commented on your card/);
    assert.match(commented.textContent ?? "", /Clean card/);
    assert.equal(commented.getAttribute("href"), `/catalog?card=${CARD}&comment=${COMMENT}`);
    // Never worded as a follow, and never a link to Home.
    assert.doesNotMatch(host.textContent ?? "", /followed you/);
    // Opening the list marks what it showed as read.
    assert.deepEqual(marked, [["like-1", "comment-1"]]);
  });

  it("tapping a notice that arrived while the list was open marks it read", async () => {
    const { NotificationsView } = await import("@/components/notifications-view");
    // Nothing was unread when the list opened; this one came in after.
    const late = note({ id: "late-1" });
    await render(screen(createElement(NotificationsView), [late], []));
    assert.deepEqual(marked, [[]]);
    const row = host.querySelector<HTMLAnchorElement>("li > a")!;
    row.addEventListener("click", (event) => event.preventDefault());
    await act(async () => row.click());
    assert.deepEqual(marked.at(-1), ["late-1"]);
  });

  it("tapping a notice that is already read marks nothing", async () => {
    const { NotificationsView } = await import("@/components/notifications-view");
    await render(screen(createElement(NotificationsView), [note({ id: "old-1", read: true })], []));
    const before = marked.length;
    const row = host.querySelector<HTMLAnchorElement>("li > a")!;
    row.addEventListener("click", (event) => event.preventDefault());
    await act(async () => row.click());
    assert.equal(marked.length, before);
  });
});

describe("card notifications: rules in the code", () => {
  const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");

  it("the app never writes these notices itself, and sends no push for them", () => {
    // Only the database triggers write card notices; the server actions just save the heart or comment.
    assert.doesNotMatch(read("lib/catalog-feed/card-actions.ts"), /notifications/);
    assert.doesNotMatch(read("lib/push/prefs.ts"), /card_like|card_comment/);
    assert.doesNotMatch(read("lib/push/payload.ts"), /card_like|card_comment/);
  });

  it("the migration is unapplied, explains its rollback, and leaves push and other kinds alone", () => {
    const sql = read("supabase/migrations/20261209140000_card_notifications.sql");
    assert.match(sql, /^-- UNAPPLIED\. Needs review before running\./);
    assert.match(sql, /ROLLBACK:/);
    assert.match(sql, /DEPLOY ORDER:/);
    for (const kind of ["like", "comment", "follow", "repost", "mention", "quote", "want_alert", "deal_confirm", "dm_reaction", "poll_ended", "vouch", "vouch_reply", "card_like", "card_comment"]) {
      assert.match(sql, new RegExp(`'${kind}'`), kind);
    }
    const code = sql.replace(/^\s*--.*$/gm, "");
    assert.doesNotMatch(code, /push_outbox|drop policy|create policy|grant /i);
    assert.match(read("supabase/undo/20261209140000_card_notifications_undo.sql"), /^-- UNDO\. Do not run without Donnie's OK\./);
  });
});
