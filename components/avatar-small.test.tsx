import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { JSDOM } from "jsdom";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { Avatar } from "@/components/avatar";
import { ImageLightboxContext } from "@/components/image-lightbox";

const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/" });
const win = dom.window;
const names = ["window", "document", "navigator", "HTMLElement", "HTMLImageElement", "Node", "Element", "MouseEvent", "Event", "IS_REACT_ACT_ENVIRONMENT"];
const previous = Object.fromEntries(names.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
const values: Record<string, unknown> = { ...Object.fromEntries(names.map((name) => [name, (win as unknown as Record<string, unknown>)[name]])), window: win, IS_REACT_ACT_ENVIRONMENT: true };
for (const name of names) Object.defineProperty(globalThis, name, { configurable: true, writable: true, value: values[name] });
after(() => {
  for (const [name, descriptor] of Object.entries(previous)) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else delete globalThis[name as keyof typeof globalThis];
  }
  win.close();
});

const ID = "3f2b1c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d";
const FULL = `https://store.test/storage/v1/object/public/avatars/user-1/${ID}-480.jpg`;
const SMALL = `https://store.test/storage/v1/object/public/avatars/user-1/${ID}-144.jpg`;
const OLD = `https://store.test/storage/v1/object/public/avatars/user-1/${ID}.jpg`;

const src = (markup: string) => /<img[^>]*\ssrc="([^"]*)"/.exec(markup)?.[1];
const markup = (props: Partial<Parameters<typeof Avatar>[0]>) => renderToStaticMarkup(createElement(Avatar, { name: "Sam", ...props }));

describe("avatar small copy", () => {
  it("a list-size avatar draws the small copy; a big one draws the full photo", () => {
    assert.equal(src(markup({ image: FULL })), SMALL);
    assert.equal(src(markup({ image: FULL, expandable: false, className: "h-8 w-8 text-11" })), SMALL);
    assert.equal(src(markup({ image: FULL, className: "-mt-14 h-24 w-24 shrink-0" })), FULL);
  });

  it("an older avatar, or one still on this device, is drawn as it always was", () => {
    assert.equal(src(markup({ image: OLD })), OLD);
    assert.equal(src(markup({ image: "data:image/jpeg;base64,AAAA" })), "data:image/jpeg;base64,AAAA");
  });

  it("tapping opens the full photo, and a missing small copy falls back to it before initials", async () => {
    const opened: string[] = [];
    const host = win.document.createElement("div");
    win.document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => {
      root.render(createElement(ImageLightboxContext.Provider, { value: (url: string) => void opened.push(url) }, createElement(Avatar, { name: "Sam", image: FULL })));
    });
    try {
      const img = () => host.querySelector("img");
      assert.equal(img()?.getAttribute("src"), SMALL);
      await act(async () => host.querySelector("button")?.dispatchEvent(new win.MouseEvent("click", { bubbles: true, cancelable: true })));
      assert.deepEqual(opened, [FULL]);

      await act(async () => img()?.dispatchEvent(new win.Event("error")));
      assert.equal(img()?.getAttribute("src"), FULL);
      await act(async () => img()?.dispatchEvent(new win.Event("error")));
      assert.equal(img(), null);
      assert.ok(host.querySelector("[data-avatar-initials]"));
    } finally {
      await act(async () => root.unmount());
      host.remove();
    }
  });
});

describe("small avatar spots outside the Avatar component", () => {
  it("draw the small copy, then the full photo, then nothing (the caller's initials)", async () => {
    const { useSmallAvatar } = await import("@/components/use-small-avatar");
    function Face({ url }: { url: string | null }) {
      const face = useSmallAvatar(url, 36);
      return face.src ? createElement("img", { src: face.src, onError: face.onError }) : createElement("span", { "data-initials": "" });
    }
    assert.equal(src(renderToStaticMarkup(createElement(Face, { url: OLD }))), OLD);
    assert.match(renderToStaticMarkup(createElement(Face, { url: null })), /data-initials/);

    const host = win.document.createElement("div");
    win.document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => root.render(createElement(Face, { url: FULL })));
    try {
      const img = () => host.querySelector("img");
      assert.equal(img()?.getAttribute("src"), SMALL);
      await act(async () => img()?.dispatchEvent(new win.Event("error")));
      assert.equal(img()?.getAttribute("src"), FULL);
      await act(async () => img()?.dispatchEvent(new win.Event("error")));
      assert.ok(host.querySelector("[data-initials]"));
    } finally {
      await act(async () => root.unmount());
      host.remove();
    }
  });
});
