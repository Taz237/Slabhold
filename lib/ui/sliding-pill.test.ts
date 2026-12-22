import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, it } from "node:test";
import { installDom } from "@/lib/test/dom";
import { slidePill } from "./sliding-pill";

const { win, state } = installDom();
const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");

let calls: Keyframe[][] = [];
(win.HTMLElement.prototype as unknown as { animate: (frames: Keyframe[]) => void }).animate = (frames) => void calls.push(frames);

function row(on: string) {
  document.body.innerHTML = `<div id="row">${[
    ["all", 0, 40],
    ["pc", 50, 80],
  ]
    .map(([id]) => `<button data-pill-tab="${id}">${id === on ? "<span data-pill></span>" : ""}</button>`)
    .join("")}</div>`;
  const place = (id: string, left: number, width: number) => {
    const tab = document.querySelector(`[data-pill-tab="${id}"]`)!;
    Object.defineProperty(tab, "offsetLeft", { value: left });
    Object.defineProperty(tab, "offsetTop", { value: 0 });
    Object.defineProperty(tab, "offsetWidth", { value: width });
  };
  place("all", 0, 40);
  place("pc", 50, 80);
  return document.getElementById("row");
}

beforeEach(() => {
  calls = [];
  state.reducedMotion = false;
});

describe("sliding pill", () => {
  it("starts where the last tab was and ends in its own place, by transform only", () => {
    slidePill(row("pc"), "all", "pc");
    assert.equal(calls[0][0].transform, "translate(-50px, 0px) scaleX(0.5)");
    assert.equal(calls[0][1].transform, "none");
    assert.deepEqual(Object.keys(calls[0][0]).sort(), ["transform", "transformOrigin"]);
  });

  it("the two words trade colors with the fill, so neither is lost against it", () => {
    const track = row("pc")!;
    track.querySelector<HTMLElement>('[data-pill-tab="all"]')!.style.color = "rgb(200, 200, 200)";
    track.querySelector<HTMLElement>('[data-pill-tab="pc"]')!.style.color = "rgb(10, 10, 10)";
    slidePill(track, "all", "pc");
    assert.deepEqual(calls.slice(1), [
      [{ color: "rgb(200, 200, 200)" }, { color: "rgb(10, 10, 10)" }],
      [{ color: "rgb(10, 10, 10)" }, { color: "rgb(200, 200, 200)" }],
    ]);
  });

  it("does nothing under Reduce Motion, off screen, or for a tab that is not there", () => {
    state.reducedMotion = true;
    slidePill(row("pc"), "all", "pc");
    state.reducedMotion = false;
    slidePill(row("pc"), "gone", "pc");
    slidePill(null, "all", "pc");
    assert.equal(calls.length, 0);
  });

  it("the Collection lanes, the leaderboard boards and the card page's switches share it", () => {
    for (const file of [
      "components/dashboard.tsx",
      "components/leaderboard-stage.tsx",
      "components/card-page/card-value.tsx",
      "components/card-page/category-switch.tsx",
    ]) {
      const source = read(file);
      assert.match(source, /useSlidingPill\(/, file);
      assert.match(source, /data-pill-tab=\{/, file);
      assert.match(source, /data-pill=""/, file);
    }
  });

  it("a switch ticks on the phone, and a share button gives under the thumb", () => {
    for (const file of ["components/dashboard.tsx", "components/timeline-ui.tsx", "components/profile-view.tsx", "components/app-shell.tsx"]) {
      assert.match(read(file), /haptic\("select"\)/, file);
    }
    const share = read("components/share-button.tsx");
    assert.match(share, /group-active:scale-90/);
    assert.match(share, /haptic\("tick"\)/);
    // The Added screen's own buttons are left as they were.
    assert.match(read("components/card-share.tsx"), /if \(variant !== "pill"\) haptic\("tick"\);/);
  });
});
