import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, it } from "node:test";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { installDom } from "@/lib/test/dom";
import { BadgeRevealView, SPARK_COLORS, earnedDateLabel, nextStepLabel } from "./badge-reveal";
import type { BadgeReveal } from "@/lib/badges/reveal";

const { state } = installDom();

let root: Root | null = null;

beforeEach(() => {
  if (root) act(() => root!.unmount());
  document.body.innerHTML = "";
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  state.reducedMotion = false;
});

function mount(element: ReactNode) {
  act(() => root!.render(element));
}

const reveal: BadgeReveal = {
  headline: { id: "b1", category: "leaderboard", tier: "silver" },
  title: "Silver Leaderboard unlocked",
  next: "2 / 4 weeks to Gold",
  others: [],
  ids: ["b1"],
};

function button(name: string) {
  return [...document.querySelectorAll("button")].find(
    (node) => (node.getAttribute("aria-label") ?? node.textContent) === name,
  );
}

describe("reveal has no pin controls", () => {
  it("offers Close and Share only, with no pin button, link or status line", () => {
    mount(createElement(BadgeRevealView, { reveal, username: "democollector", onClose() {} }));
    const dialog = document.querySelector("[role='dialog']")!;
    const controls = [...dialog.querySelectorAll("button, a")].map(
      (node) => node.getAttribute("aria-label") ?? node.textContent,
    );
    assert.deepEqual(controls, ["Close", "Share"]);
    assert.equal(dialog.querySelector("[role='status']"), null);
    assert.doesNotMatch(dialog.textContent ?? "", /pin/i);
  });

  it("leaves no empty row at the bottom when Share is hidden", () => {
    mount(createElement(BadgeRevealView, { reveal, onClose() {} }));
    assert.equal(button("Share"), undefined);
    assert.equal(document.querySelector(".badge-reveal-cta"), null);
    const panel = document.querySelector("[role='dialog'] > div")!;
    assert.equal(panel.children.length, 2, "close row and the badge block, nothing under them");
  });

  it("keeps pin code out of the reveal source", () => {
    const source = readFileSync(join(process.cwd(), "components/badges/badge-reveal.tsx"), "utf8");
    assert.doesNotMatch(source, /savePinnedBadges|togglePin|Choose pins|Pin to profile|Unpin/);
  });
});

describe("reveal close and focus", () => {
  it("closes on Escape and on the X", () => {
    let closed = 0;
    mount(createElement(BadgeRevealView, { reveal, onClose: () => (closed += 1) }));
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    assert.equal(closed, 1);
    const close = button("Close");
    assert.ok(close);
    act(() => close.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    assert.equal(closed, 2);
  });

  it("focuses the dialog on open and keeps Tab inside it", () => {
    mount(createElement(BadgeRevealView, { reveal, username: "democollector", onClose() {} }));
    const dialog = document.querySelector<HTMLElement>("[role='dialog']");
    assert.ok(dialog);
    assert.equal(document.activeElement, dialog);
    assert.equal(dialog.getAttribute("tabindex"), "-1");
    const tab = (shiftKey = false) =>
      act(() => {
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", shiftKey, bubbles: true }));
      });
    const share = button("Share");
    share!.focus();
    tab();
    assert.equal(document.activeElement, button("Close"), "Tab on the last wraps to the first");
    tab(true);
    assert.equal(document.activeElement, share, "Shift+Tab on the first wraps to the last");
    dialog.focus();
    tab(true);
    assert.equal(document.activeElement, share, "Shift+Tab from the dialog goes to the last");
  });
});

describe("reveal motion", () => {
  it("draws no sparks with reduced motion", () => {
    state.reducedMotion = true;
    mount(createElement(BadgeRevealView, { reveal, onClose() {} }));
    assert.equal(document.querySelector(".badge-reveal-sparks"), null);
  });

  it("colours the sparks with the tier's metal, never purple", () => {
    mount(createElement(BadgeRevealView, { reveal, onClose() {} }));
    const sparks = document.querySelector<HTMLElement>(".badge-reveal-sparks");
    assert.ok(sparks);
    assert.equal(sparks.style.getPropertyValue("--spark"), SPARK_COLORS.silver);
    assert.equal(SPARK_COLORS.silver, "#8D96A3");
    assert.ok(sparks.children.length >= 10 && sparks.children.length <= 12);
    assert.doesNotMatch(sparks.outerHTML, /violet|purple/i);
    const css = readFileSync(join(process.cwd(), "app/globals.css"), "utf8");
    const rule = css.match(/\.badge-reveal-sparks > i \{([\s\S]*?)\}/)?.[1] ?? "";
    assert.match(rule, /background: var\(--spark\)/);
    assert.doesNotMatch(rule, /violet|purple|blur|shadow/);
  });

  it("keeps the Legendary loop off inside the reveal", () => {
    mount(
      createElement(BadgeRevealView, {
        reveal: { ...reveal, headline: { id: "l", category: "collector", tier: "legendary" }, next: null },
       
        onClose() {},
      }),
    );
    assert.equal(document.querySelector("[data-reveal-badge] .badge-aura"), null);
  });

  it("uses no tracked uppercase, bold, or radial washes", () => {
    const source = readFileSync(join(process.cwd(), "components/badges/badge-reveal.tsx"), "utf8");
    assert.doesNotMatch(source, /uppercase|tracking-\[|font-bold|font-extrabold|radial-gradient|infinite/);
  });
});

describe("reveal haptic", () => {
  it("ticks once at landing, only after the person has tapped the page", async () => {
    const calls: number[] = [];
    const nav = navigator as Navigator & { userActivation?: { hasBeenActive: boolean } };
    const activation = { hasBeenActive: false };
    Object.defineProperty(nav, "userActivation", { configurable: true, value: activation });
    Object.defineProperty(nav, "vibrate", { configurable: true, value: (ms: number) => (calls.push(ms), true) });
    try {
      mount(createElement(BadgeRevealView, { reveal, onClose() {} }));
      await new Promise((resolve) => setTimeout(resolve, 700));
      assert.deepEqual(calls, [], "no tap yet: Chrome would log a blocked call");
      act(() => root!.unmount());
      root = null;
      activation.hasBeenActive = true;
      const host = document.createElement("div");
      document.body.append(host);
      root = createRoot(host);
      mount(createElement(BadgeRevealView, { reveal, onClose() {} }));
      await new Promise((resolve) => setTimeout(resolve, 700));
      assert.deepEqual(calls, [8]);
    } finally {
      delete (nav as { userActivation?: unknown }).userActivation;
      delete (nav as { vibrate?: unknown }).vibrate;
    }
  });
});

describe("reveal copy", () => {
  it("leads with the badge name, the date, the rule and the next step", () => {
    mount(
      createElement(BadgeRevealView, {
        reveal: { ...reveal, headline: { ...reveal.headline, earnedAt: "2026-11-03T15:00:00.000Z" } },
       
        onClose() {},
      }),
    );
    const dialog = document.querySelector("[role='dialog']")!;
    assert.equal(dialog.querySelector("h2")?.textContent, "Silver Leaderboard");
    const text = dialog.textContent ?? "";
    assert.match(text, /Nov 3, 2026/);
    assert.match(text, /Weeks finished top 3 on any weekly board/);
    assert.match(text, /2 of 4 weeks to Gold/);
    assert.doesNotMatch(text, /Badge unlocked|Nice/);
  });

  it("formats the earned date and falls back to today", () => {
    const today = new Date(2026, 10, 3, 12);
    assert.equal(earnedDateLabel(undefined, today), "Nov 3, 2026");
    assert.equal(earnedDateLabel("not a date", today), "Nov 3, 2026");
    assert.equal(earnedDateLabel(new Date(2026, 0, 9, 12).toISOString(), today), "Jan 9, 2026");
  });

  it("reads the next step with of, and says top tier at Legendary only", () => {
    assert.equal(nextStepLabel("2 / 4 weeks to Gold", "silver"), "2 of 4 weeks to Gold");
    assert.equal(nextStepLabel(null, "legendary"), "Top tier. Nothing left to chase here.");
    assert.equal(nextStepLabel(null, "gold"), null);
  });
});
