import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, it } from "node:test";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { installDom } from "@/lib/test/dom";
import { categoryStatus } from "@/lib/badges/progress";
import { AchievementsView, type AchievementsState } from "./achievements-view";

installDom();

let root: Root | null = null;

beforeEach(() => {
  if (root) act(() => root!.unmount());
  document.body.innerHTML = "";
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

const earned = [
  { category: "founding-collector" as const, tier: "legendary" as const, earnedAt: "2026-12-01T15:00:00.000Z" },
  { category: "collector" as const, tier: "bronze" as const, earnedAt: "2026-11-02T15:00:00.000Z" },
  { category: "collector" as const, tier: "silver" as const, earnedAt: "2026-11-20T15:00:00.000Z" },
  { category: "streak" as const, tier: "bronze" as const, earnedAt: "2026-11-10T15:00:00.000Z" },
];

function stateWith(pinned: string[]): AchievementsState {
  return {
    username: "democollector",
    eligible: true,
    statuses: [categoryStatus("collector", 31, earned), categoryStatus("streak", 2, earned)],
    earned,
    pinned,
    earnedCount: earned.length,
    total: 46,
  };
}

function mount(pinned: string[] = []) {
  act(() => root!.render(createElement(AchievementsView, { state: stateWith(pinned) })));
}

function names(scope: ParentNode) {
  return [...scope.querySelectorAll("button, a")].map((node) => node.getAttribute("aria-label") ?? node.textContent);
}

describe("Achievements: your badges", () => {
  it("heads the top row Your badges and shows up to 3 badges, with no Auto chip or pin help", () => {
    mount();
    const section = document.querySelector("section[aria-labelledby='your-badges-heading']");
    assert.ok(section);
    assert.equal(section.querySelector("h2")?.textContent, "Your badges");
    assert.equal(section.querySelectorAll("li").length, 3);
    assert.equal(section.querySelectorAll("[data-badge]").length, 3);
    const text = section.textContent ?? "";
    assert.doesNotMatch(text, /Auto|Pinned|pin your own|Tap a category|top 3/);
    assert.equal(section.querySelectorAll("button, a, [role='switch']").length, 0);
  });

  it("still shows saved picks first in that row", () => {
    mount(["streak:bronze"]);
    const first = document.querySelector("section[aria-labelledby='your-badges-heading'] [data-badge]");
    assert.equal(first?.getAttribute("data-badge"), "streak:bronze");
  });

  it("has no Show badges switch anywhere on the page", () => {
    mount();
    assert.equal(document.querySelector("[role='switch']"), null);
    assert.doesNotMatch(document.body.textContent ?? "", /Show badges on my profile|Only you can see|Anyone can see/);
  });
});

describe("Achievements: category sheet", () => {
  it("offers Share on each earned tier and no Pin button", () => {
    mount();
    const open = [...document.querySelectorAll("button")].find((node) =>
      node.getAttribute("aria-label")?.startsWith("Collector."),
    );
    assert.ok(open);
    act(() => open.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    const dialog = document.querySelector("[role='dialog']");
    assert.ok(dialog);
    assert.deepEqual(names(dialog), ["Close", "Share Bronze Collector", "Share Silver Collector"]);
    assert.equal(dialog.querySelector("[aria-pressed]"), null);
    assert.doesNotMatch(dialog.textContent ?? "", /\bPin(ned)?\b/);
  });

  it("keeps pin and switch code out of the Achievements source", () => {
    const source = readFileSync(join(process.cwd(), "components/badges/achievements-view.tsx"), "utf8");
    assert.doesNotMatch(source, /togglePin|savePinnedBadges|saveShowBadges|showBadges|MAX_PINNED_BADGES|Unpin|role="switch"/);
  });
});
