import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { installDom } from "@/lib/test/dom";
import { CardShareButton } from "./card-share";

installDom();

let root: Root | null = null;

beforeEach(() => {
  if (root) act(() => root!.unmount());
  document.body.innerHTML = "";
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

function mount(element: ReactNode) {
  act(() => root!.render(element));
}

const ID = "3f1c2b8e-1d2a-4f5b-9c8d-7e6f5a4b3c2d";
const card = { id: ID, playerName: "Puka Nacua", year: 2023, yearLabel: "2023", setBrand: "Prizm" };

async function tapShare() {
  const button = document.querySelector<HTMLButtonElement>("button[aria-label='Share card']");
  assert.ok(button, "share button");
  await act(async () => {
    button.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    // The sheet is its own chunk, fetched on the tap.
    await (await import("@/components/share-sheet")).ShareSheet.preload();
  });
}


/** A bottom sheet that sits centered and full width on a phone, with the narrower shape only from sm up. */
function assertCenteredSheet(panel: HTMLElement | null | undefined) {
  assert.ok(panel, "the sheet");
  const outer = (panel.parentElement?.className ?? "").split(/\s+/);
  const inner = panel.className.split(/\s+/);
  // "place-items-end" also sends the sheet to the right: on a phone wider than its max width it sat off center.
  assert.equal(outer.includes("place-items-end"), false, "not sent to the right edge");
  for (const name of ["flex", "items-end", "justify-center", "sm:items-center"]) assert.ok(outer.includes(name), name);
  assert.ok(inner.includes("w-full"));
  assert.equal(inner.includes("max-w-sm"), false, "no max width on a phone");
  assert.ok(inner.includes("sm:max-w-sm"));
  for (const name of inner) assert.doesNotMatch(name, /^-?(?:left|right|ml|mr|translate-x)-/, "no sideways nudge");
}

describe("card share", () => {
  it("the make-it-public sheet sits centered and full width on a phone of any size", async () => {
    mount(createElement(CardShareButton, { card: { ...card, isPublic: false }, username: "democollector", onTogglePublic() {} }));
    await tapShare();
    assertCenteredSheet(document.querySelector<HTMLElement>("[role='dialog']"));
  });

  it("the share sheet sits centered and full width on a phone of any size", async () => {
    mount(createElement(CardShareButton, { card: { ...card, isPublic: true }, username: "democollector", onTogglePublic() {} }));
    await tapShare();
    assert.ok(document.querySelector("a[href*='x.com']"), "the share sheet, not the make-it-public one");
    assertCenteredSheet(document.querySelector<HTMLElement>("[role='dialog']"));
  });

  it("private cards can't be shared: shows the public switch instead", async () => {
    const changes: boolean[] = [];
    mount(
      createElement(CardShareButton, {
        card: { ...card, isPublic: false },
        username: "democollector",
        onTogglePublic: (next: boolean) => void changes.push(next),
      }),
    );
    await tapShare();
    const text = document.body.textContent ?? "";
    assert.match(text, /Make this card public to share/);
    assert.equal(document.querySelector("a[href*='x.com']"), null);
    assert.equal(document.querySelector("a[download]"), null);
    assert.equal(text.includes(ID), false);
    const toggle = document.querySelector<HTMLButtonElement>("[role='switch']");
    assert.ok(toggle, "public switch");
    act(() => toggle.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    assert.deepEqual(changes, [true]);
  });

  it("public cards open the sheet with the owner's invite link that opens the card, and both images", async () => {
    mount(
      createElement(CardShareButton, {
        card: { ...card, isPublic: true },
        username: "democollector",
        onTogglePublic() {},
      }),
    );
    await tapShare();
    const x = document.querySelector<HTMLAnchorElement>("a[href*='x.com']");
    assert.ok(x, "Post on X");
    const intent = new URL(x.getAttribute("href")!);
    const shared = new URL(intent.searchParams.get("url") ?? "");
    assert.equal(shared.pathname, "/i/democollector");
    assert.equal(shared.searchParams.get("card"), ID);
    assert.equal(shared.searchParams.get("ref"), "share");
    assert.ok(document.querySelector("[data-share-story]"), "Save for Stories");
    assert.equal(intent.searchParams.get("text"), "2023 Prizm Puka Nacua on Slabhold");
    assert.equal(document.querySelector("a[download]")?.getAttribute("href"), `/api/share-image/card/${ID}`);
  });
});
