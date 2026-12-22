import "@/lib/test/server-only-stub";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { afterEach, describe, it } from "node:test";
import { act, createElement, type ReactNode } from "react";
import { installDom } from "@/lib/test/dom";

const { win } = installDom();
const require = createRequire(process.cwd() + "/package.json");
const { AppRouterContext } = require("next/dist/shared/lib/app-router-context.shared-runtime") as {
  AppRouterContext: { Provider: (props: { value: unknown; children?: ReactNode }) => ReactNode };
};

const replaced: string[] = [];
const router = { back() {}, forward() {}, refresh() {}, push() {}, prefetch() {}, replace: (href: string) => void replaced.push(href) };
const user = {
  id: "user-g",
  username: "maya_c81",
  displayName: "maya_c81",
  bio: "",
  avatarDataUrl: null,
  coverDataUrl: null,
  accent: "#7C3AED",
  createdAt: "2026-12-22T12:00:00Z",
};
type Patch = { username: string; displayName: string };

let unmount: (() => void) | null = null;

async function mount(options: { patches?: Patch[]; error?: string; ready?: boolean; displayName?: string } = {}) {
  const { SocialContext } = await import("@/components/social-provider");
  const { HandleSetup } = await import("@/components/onboarding/handle-setup");
  const { createRoot } = await import("react-dom/client");
  const host = win.document.createElement("div");
  win.document.body.appendChild(host);
  const root = createRoot(host);
  const social = {
    ready: options.ready ?? true,
    mode: "local",
    user: { ...user, displayName: options.displayName ?? user.displayName },
    updateProfile: async (patch: Patch) => (options.patches?.push(patch), options.error ? { error: options.error } : {}),
  };
  await act(async () =>
    root.render(
      createElement(AppRouterContext.Provider, { value: router }, createElement(SocialContext.Provider, { value: social as never }, createElement(HandleSetup, { next: "/collection" }))),
    ),
  );
  unmount = () => {
    act(() => root.unmount());
    host.remove();
  };
  return host;
}

function setInput(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new win.Event("input", { bubbles: true }));
}

async function until(host: HTMLElement, text: RegExp) {
  for (let i = 0; i < 80 && !text.test(host.textContent ?? ""); i += 1) await act(async () => new Promise((r) => setTimeout(r, 25)));
  assert.match(host.textContent ?? "", text);
}

afterEach(() => {
  unmount?.();
  unmount = null;
  replaced.length = 0;
});

describe("Apple and Google: pick a username", () => {
  it("is one question on the same slab, with the name already on it", async () => {
    const host = await mount();
    assert.equal(host.querySelector("h1")?.textContent, "Pick a username");
    assert.match(host.querySelector("[data-slab-label]")?.textContent ?? "", /@maya_c81.*2026/);
    assert.equal(host.querySelectorAll("input").length, 1, "no display name box, same as the email sign-up");
  });

  it("keeps the one we made in one tap, saving nothing extra", async () => {
    const patches: Patch[] = [];
    const host = await mount({ patches });
    await act(async () => host.querySelector<HTMLButtonElement>("button[type=submit]")?.click());
    await act(async () => new Promise((r) => setTimeout(r, 20)));
    assert.deepEqual(patches, []);
    assert.deepEqual(replaced, ["/collection"]);
  });

  it("prints a new name on the slab as they type, and saves it as their handle and name", async () => {
    const patches: Patch[] = [];
    const host = await mount({ patches });
    await act(async () => setInput(host.querySelector("input")!, "Wax_Room9"));
    assert.match(host.querySelector("[data-slab-label]")?.textContent ?? "", /@wax_room9/);
    await until(host, /@wax_room9 is available/);
    await act(async () => host.querySelector<HTMLButtonElement>("button[type=submit]")?.click());
    assert.equal(patches[0]?.username, "wax_room9");
    assert.equal(patches[0]?.displayName, "wax_room9", "never the real name Apple or Google sent");
  });

  it("never replaces a name they already chose", async () => {
    const patches: Patch[] = [];
    const host = await mount({ patches, displayName: "Maya Cards" });
    await act(async () => setInput(host.querySelector("input")!, "wax_room9"));
    await until(host, /@wax_room9 is available/);
    await act(async () => host.querySelector<HTMLButtonElement>("button[type=submit]")?.click());
    assert.deepEqual([patches[0]?.username, patches[0]?.displayName], ["wax_room9", "Maya Cards"]);
  });

  it("clears a save error once they type again", async () => {
    const host = await mount({ error: "That username is taken." });
    await act(async () => setInput(host.querySelector("input")!, "wax_room9"));
    await until(host, /is available/);
    await act(async () => host.querySelector<HTMLButtonElement>("button[type=submit]")?.click());
    assert.ok(host.querySelector('[role="alert"]'));
    await act(async () => setInput(host.querySelector("input")!, "wax_room10"));
    assert.equal(host.querySelector('[role="alert"]'), null);
  });
});
