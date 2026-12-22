import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { afterEach, describe, it } from "node:test";
import { act, createElement, type ReactNode } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { installDom } from "@/lib/test/dom";
import { INVITE_STORAGE_KEY } from "@/lib/invites/attribution";
import { readInviteCardPath, type PublicCollector } from "@/lib/invites/public-collector";
import { INVITE_SHARE_TEXT } from "@/lib/share/links";
import type { Profile } from "@/lib/social/types";
import { SIDE_MENU_ITEMS } from "@/lib/ui/side-menu";

/**
 * "Invite a collector" everywhere: the card share link, the Stories option,
 * the profile and menu entries, the landing page and the first-run note.
 */

const { win } = installDom();

const require = createRequire(process.cwd() + "/package.json");
const { AppRouterContext } = require("next/dist/shared/lib/app-router-context.shared-runtime") as {
  AppRouterContext: { Provider: (props: { value: unknown; children?: ReactNode }) => ReactNode };
};

const CARD = "3f1c2b8e-1d2a-4f5b-9c8d-7e6f5a4b3c2d";
const CODE = "0123456789abcdef0123456789abcdef";
const card = { id: CARD, playerName: "Sample Player", year: 2023, yearLabel: "2023", setBrand: "Prizm" };

const replaced: string[] = [];
const router = {
  back() {},
  forward() {},
  refresh() {},
  hmrRefresh() {},
  push() {},
  replace(href: string) {
    replaced.push(href);
  },
  prefetch() {},
};

const maya = {
  id: "user-maya",
  username: "maya",
  displayName: "Maya Chen",
  bio: "",
  avatarDataUrl: null,
  coverDataUrl: null,
  accent: "#7c5cff",
  createdAt: "2026-01-01T00:00:00Z",
  email: "",
} as Profile;

const collector: PublicCollector = {
  id: maya.id,
  username: "maya",
  displayName: "Maya Chen",
  avatarUrl: null,
  followerCount: 12,
  publicCardCount: 3,
  cards: [],
};

type Social = Record<string, unknown>;

function social(overrides: Social = {}): Social {
  return {
    ready: true,
    mode: "local",
    user: null,
    profiles: [maya],
    publicCards: [],
    blockedIds: [],
    followerCount: () => 0,
    isFollowing: () => false,
    toggleFollow: async () => ({}),
    refresh: async () => [],
    ...overrides,
  };
}

async function render(node: ReactNode, value: Social) {
  const { SocialContext } = await import("@/components/social-provider");
  const { createRoot } = await import("react-dom/client");
  const host = win.document.createElement("div");
  win.document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(
      createElement(AppRouterContext.Provider, { value: router }, createElement(SocialContext.Provider, { value: value as never }, node)),
    );
  });
  return () => {
    act(() => root.unmount());
    host.remove();
  };
}

function read(path: string): string {
  return readFileSync(join(process.cwd(), path), "utf8");
}

let cleanup: (() => void) | null = null;
const realFetch = globalThis.fetch;
afterEach(() => {
  cleanup?.();
  cleanup = null;
  replaced.length = 0;
  win.localStorage.clear();
  win.document.body.innerHTML = "";
  globalThis.fetch = realFetch;
});

async function openCardSheet(isPublic: boolean) {
  const { CardShareButton } = await import("@/components/card-share");
  cleanup = await render(
    createElement(CardShareButton, { card: { ...card, isPublic }, username: "maya", onTogglePublic() {}, variant: "pill", label: "Share this card" }),
    social({ user: maya }),
  );
  const button = win.document.querySelector<HTMLButtonElement>("button[aria-label='Share card']");
  assert.ok(button, "share button");
  await act(async () => {
    button.dispatchEvent(new win.MouseEvent("click", { bubbles: true }));
    await (await import("@/components/share-sheet")).ShareSheet.preload();
  });
  return button;
}

describe("1. Share this card", () => {
  it("the share target is the owner's invite link that opens the card, with both images", async () => {
    const { cardShareTarget } = await import("@/components/card-share");
    const target = cardShareTarget({ card: { ...card, isPublic: true }, username: "Maya", inviteCode: CODE });
    assert.equal(target.path, `/i/maya?c=${CODE}&card=${CARD}`);
    assert.equal(target.imagePath, `/api/share-image/card/${CARD}`);
    assert.equal(target.storyPath, `/api/share-image/card/${CARD}/story`);
    assert.equal(target.storyFilename, "slabhold-card-story.png");
    assert.equal(target.sheetFirst, true);
    assert.equal(target.text, "2023 Prizm Sample Player on Slabhold");
  });

  it("a private card's target has no link, no code and no image of either size", async () => {
    const { cardShareTarget } = await import("@/components/card-share");
    const target = cardShareTarget({ card: { ...card, isPublic: false }, username: "maya", inviteCode: CODE });
    assert.equal(target.path, "/");
    assert.equal(target.imagePath, undefined);
    assert.equal(target.storyPath, undefined);
    assert.equal(target.sheetFirst, false);
    assert.equal(JSON.stringify(target).includes(CODE), false);
  });

  it("says Share this card on the button and opens the sheet with the link, the image and Save for Stories", async () => {
    const button = await openCardSheet(true);
    assert.equal(button.textContent, "Share this card");
    const x = win.document.querySelector<HTMLAnchorElement>("a[href*='x.com']");
    assert.ok(x, "Post on X");
    const shared = new URL(new URL(x.getAttribute("href")!).searchParams.get("url") ?? "");
    assert.equal(shared.pathname, "/i/maya");
    assert.equal(shared.searchParams.get("card"), CARD);
    assert.equal(win.document.querySelector("a[download]")?.getAttribute("href"), `/api/share-image/card/${CARD}`);
    assert.match(win.document.querySelector("[data-share-story]")?.textContent ?? "", /^Save for Stories/);
  });

  it("Save for Stories asks for the 9:16 image, and says so plainly when it can't be made", async () => {
    await openCardSheet(true);
    const asked: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      asked.push(String(input));
      return new Response("Not found", { status: 404 });
    }) as typeof fetch;
    const story = win.document.querySelector<HTMLButtonElement>("[data-share-story]");
    assert.ok(story);
    await act(async () => {
      story.dispatchEvent(new win.MouseEvent("click", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    assert.deepEqual(asked, [`/api/share-image/card/${CARD}/story`]);
    assert.match(win.document.body.textContent ?? "", /Couldn't make the Story image\. Try again\./);
  });

  it("a private card opens the public switch instead: no link, no images, no Stories", async () => {
    await openCardSheet(false);
    const text = win.document.body.textContent ?? "";
    assert.match(text, /Make this card public to share/);
    assert.equal(win.document.querySelector("[data-share-story]"), null);
    assert.equal(win.document.querySelector("a[download]"), null);
    assert.equal(win.document.querySelector("a[href*='x.com']"), null);
    assert.equal(win.document.body.innerHTML.includes(CARD), false);
  });

  it("is on the Added screen, which a scan's one-tap add lands on too", () => {
    const panel = read("components/card-added-panel.tsx");
    assert.match(panel, /share: "Share this card",/);
    assert.match(panel, /<CardShareButton[\s\S]{0,220}label=\{ADDED_COPY\.share\}/);
  });
});

describe("3. Invite a collector on your profile and in the side menu", () => {
  it("the profile button says Invite a collector", async () => {
    const { InviteButton } = await import("@/components/invite/invite-button");
    cleanup = await render(createElement(InviteButton, { username: "maya", className: "" }), social({ user: maya }));
    assert.equal(win.document.querySelector("[data-invite-button]")?.textContent, "Invite a collector");
    assert.match(read("components/profile-view.tsx"), /<InviteButton username=\{profile\.username\}/);
  });

  it("the side menu has Invite a collector", () => {
    assert.ok(SIDE_MENU_ITEMS.some((item) => item.label === "Invite a collector"));
    assert.match(read("components/side-menu.tsx"), /useInviteShare\(user\.username\)/);
  });

  it("shares your invite link with the line Come see my cards on Slabhold.", async () => {
    const { inviteTarget } = await import("@/components/invite/invite-button");
    assert.deepEqual(inviteTarget("Maya", CODE), {
      path: `/i/maya?c=${CODE}`,
      title: "Invite a collector",
      text: "Come see my cards on Slabhold.",
      source: "invite",
    });
    assert.equal(INVITE_SHARE_TEXT, "Come see my cards on Slabhold.");
  });
});

describe("4. The invite landing page", () => {
  it("shows the inviter's top 3 cards and one big Join Slabhold button", async () => {
    const { InviteLanding } = await import("@/components/invite/invite-landing");
    cleanup = await render(createElement(InviteLanding, { handle: "maya", collector }), social());
    const join = win.document.querySelector<HTMLAnchorElement>("[data-invite-join]");
    assert.equal(join?.textContent, "Join Slabhold");
    assert.match(join?.className ?? "", /\bh-14\b/);
    assert.match(join?.className ?? "", /bg-\[#7C3AED\]/);
    const landing = read("components/invite/invite-landing.tsx");
    assert.match(landing, /<SlabFan cards=\{collector\?\.cards \?\? \[\]\} size="lg" \/>/);
    assert.match(read("lib/invites/public-collector.ts"), /export const INVITE_CARD_LIMIT = 3;/);
  });

  it("a shared card: remembers the invite, then lands on the card", async () => {
    const { InviteLanding } = await import("@/components/invite/invite-landing");
    const cardPath = `/u/maya/cards/${CARD}`;
    cleanup = await render(createElement(InviteLanding, { handle: "maya", code: CODE, collector, cardPath }), social());
    const saved = JSON.parse(win.localStorage.getItem(INVITE_STORAGE_KEY) ?? "{}");
    assert.deepEqual([saved.username, saved.code], ["maya", CODE], "invited by the sharer, with their code");
    assert.deepEqual(replaced, [cardPath]);
    assert.ok(win.document.querySelector("[data-invite-card-opening]"));
    assert.equal(win.document.querySelector("[data-invite-join]"), null, "the invite page never flashes");
  });

  it("a signed-in friend goes straight to the card", async () => {
    const { InviteLanding } = await import("@/components/invite/invite-landing");
    const cardPath = `/u/maya/cards/${CARD}`;
    const friend = { ...maya, id: "user-new", username: "newbie" } as Profile;
    cleanup = await render(createElement(InviteLanding, { handle: "maya", collector, cardPath }), social({ user: friend }));
    assert.ok(replaced.length > 0 && replaced.every((href) => href === cardPath));
  });

  it("the page only opens a card that is public and the inviter's own", async () => {
    const page = read("app/(app)/i/[username]/page.tsx");
    assert.match(page, /const invitedCard = await loadInviteCardPath\(collector, inviteCardId\(query\[INVITE_CARD_PARAM\]\)\);/);
    // A hit link only ever adds to that checked path, so a card that fails the check has no hit page.
    assert.match(page, /const cardPath = invitedCard && isHitLink\(query\[HIT_PARAM\]\) \? `\$\{invitedCard\}\/hit` : invitedCard;/);
    assert.match(page, /redirect\(cardPath \?\? userHref\(collector\.username\)\)/);

    const asked: string[] = [];
    const client = (row: unknown, error: { message: string } | null = null) =>
      ({
        from(table: string) {
          asked.push(table);
          const chain: Record<string, unknown> = {};
          chain.select = () => chain;
          chain.eq = () => chain;
          chain.maybeSingle = async () => ({ data: row, error });
          return chain;
        },
      }) as unknown as SupabaseClient;

    assert.equal(await readInviteCardPath(client({ id: CARD, user_id: maya.id }), collector, CARD), `/u/maya/cards/${CARD}`);
    assert.equal(await readInviteCardPath(client({ id: CARD, user_id: "someone-else" }), collector, CARD), null, "someone else's card");
    assert.equal(await readInviteCardPath(client(null), collector, CARD), null, "private or deleted: not in public_cards");
    assert.equal(await readInviteCardPath(client(null, { message: "down" }), collector, CARD), null);
    assert.equal(await readInviteCardPath(client({ id: CARD, user_id: maya.id }), null, CARD), null);
    assert.equal(await readInviteCardPath(client({ id: CARD, user_id: maya.id }), collector, null), null);
    assert.equal(await readInviteCardPath(null, collector, CARD), null);
    assert.ok(asked.every((table) => table === "public_cards"), "only the public view is read");
  });
});

describe("5. Invited by @name on the first-run screen", () => {
  it("names who invited you, for every outcome, and keeps the follow both ways", async () => {
    const { InviteWelcomeNote } = await import("@/components/invite/invite-welcome");
    const inviter = { id: maya.id, username: "maya", displayName: "Maya Chen", avatarUrl: null };
    for (const outcome of ["mutual", "following", "prompt"] as const) {
      cleanup = await render(createElement(InviteWelcomeNote, { outcome, inviter, onUndo() {}, onDismiss() {} }), social({ user: maya }));
      assert.equal(win.document.querySelector("[data-invited-by]")?.textContent, "Invited by @maya");
      cleanup();
      cleanup = null;
    }
    cleanup = await render(
      createElement(InviteWelcomeNote, { outcome: "mutual", inviter, onUndo() {}, onDismiss() {} }),
      social({ user: maya }),
    );
    assert.match(win.document.body.textContent ?? "", /You're following Maya Chen, and they follow you back\./);
    assert.match(read("components/onboarding/first-run-setup.tsx"), /<InviteWelcome \/>/);
    // accept_invite still does the follows; nothing here replaces it.
    assert.match(read("components/invite/invite-welcome.tsx"), /await acceptInvite\(supabase, handle, invite\.code\)/);
    assert.match(read("lib/invites/accept.ts"), /rpc\("accept_invite"/);
  });
});

describe("copy and color rules", () => {
  it("none of the new words are ones we don't say", () => {
    const copy = [
      INVITE_SHARE_TEXT,
      "Share this card",
      "Invite a collector",
      "Join Slabhold",
      "Invited by @maya",
      "Save for Stories",
      "Tall image for Instagram and TikTok",
      "Making your Story",
      "Couldn't make the Story image. Try again.",
      "Share link",
    ].join(" ");
    assert.doesNotMatch(copy, /\b(best|free|AI|number one|flip|mail)\b/i);
  });

  it("the new surfaces are purple, never teal", () => {
    for (const file of ["components/share-sheet-view.tsx", "components/invite/invite-welcome.tsx", "components/invite/invite-landing.tsx", "components/card-share.tsx"]) {
      assert.doesNotMatch(read(file), /teal|cyan/i, file);
    }
  });
});
