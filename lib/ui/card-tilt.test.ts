import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { installDom } from "@/lib/test/dom";
import { TILT_MAX, cardTilt, sheenAt, tiltPoint, tiltStep, tiltTransform } from "./card-tilt";

const { win, state } = installDom();
const BOX = { left: 100, top: 200, width: 200, height: 280 };
const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");
const frames = (count: number) => new Promise((resolve) => setTimeout(resolve, count * 17));

let card: HTMLElement;
let sheen: HTMLElement;
let stop: (() => void) | null = null;

beforeEach(() => {
  document.body.innerHTML = `<button id="card"><span data-card-sheen=""></span></button>`;
  card = document.getElementById("card")!;
  sheen = card.querySelector<HTMLElement>("[data-card-sheen]")!;
  card.getBoundingClientRect = () => ({ ...BOX }) as DOMRect;
  state.reducedMotion = false;
  stop = cardTilt(card) ?? null;
});

afterEach(() => {
  stop?.();
  stop = null;
});

function pointer(type: string, x: number, y: number, pointerType = "touch") {
  card.dispatchEvent(new win.PointerEvent(type, { bubbles: true, clientX: x, clientY: y, pointerType }));
}

describe("card tilt math", () => {
  it("reads the middle as flat and the edges as full, never past them", () => {
    assert.deepEqual(tiltPoint(BOX, 200, 340), { x: 0, y: 0 });
    assert.deepEqual(tiltPoint(BOX, 300, 200), { x: 1, y: -1 });
    assert.deepEqual(tiltPoint(BOX, 9999, -50), { x: 1, y: -1 });
    assert.deepEqual(tiltPoint({ left: 0, top: 0, width: 0, height: 0 }, 5, 5), { x: 0, y: 0 });
  });

  it("stays a small turn: no spin", () => {
    assert.ok(TILT_MAX.x <= 12 && TILT_MAX.y <= 12);
    assert.equal(tiltTransform({ x: 1, y: -1 }), "perspective(900px) rotateX(8.00deg) rotateY(11.00deg)");
  });

  it("the light is clear when flat and runs against the turn", () => {
    assert.equal(sheenAt({ x: 0, y: 0 }).opacity, 0);
    assert.ok(sheenAt({ x: 1, y: 0 }).shift < 0);
    assert.ok(sheenAt({ x: -1, y: 0 }).shift > 0);
    assert.ok(sheenAt({ x: 1, y: 1 }).opacity <= 1);
  });

  it("moves at one speed at 60 and 120 frames a second", () => {
    const to = { x: 1, y: 0 };
    const one = tiltStep({ x: 0, y: 0 }, to, 16, true);
    const two = tiltStep(tiltStep({ x: 0, y: 0 }, to, 8, true), to, 8, true);
    assert.ok(Math.abs(one.x - two.x) < 1e-9);
    assert.ok(one.x > 0 && one.x < 1);
  });
});

describe("card tilt", () => {
  it("a sideways drag tilts the card and lights it; letting go eases it back to nothing", async () => {
    pointer("pointerdown", 200, 340);
    pointer("pointermove", 280, 340);
    await frames(6);
    assert.match(card.style.transform, /rotateY\([1-9]/);
    assert.ok(Number(sheen.style.opacity) > 0.2);
    pointer("pointerup", 280, 340);
    await frames(3);
    assert.match(card.style.transform, /rotateY/, "eases, never snaps");
    await frames(90);
    assert.equal(card.style.transform, "");
    assert.equal(card.style.willChange, "");
    assert.equal(sheen.style.opacity, "");
  });

  it("a tap, a wobble and an up-and-down scroll leave it flat", async () => {
    pointer("pointerdown", 200, 340);
    pointer("pointermove", 203, 341);
    pointer("pointermove", 212, 390);
    pointer("pointercancel", 212, 390);
    await frames(3);
    assert.equal(card.style.transform, "");
  });

  it("a mouse over it tilts it, a click keeps it tilted, and leaving lets go", async () => {
    pointer("pointermove", 120, 340, "mouse");
    pointer("pointerdown", 120, 340, "mouse");
    pointer("pointerup", 120, 340, "mouse");
    await frames(6);
    assert.match(card.style.transform, /rotateY\(-[1-9]/);
    pointer("pointerleave", 90, 340, "mouse");
    await frames(90);
    assert.equal(card.style.transform, "");
  });

  it("Reduce Motion: nothing moves", async () => {
    state.reducedMotion = true;
    pointer("pointerdown", 200, 340);
    pointer("pointermove", 290, 340);
    await frames(3);
    assert.equal(card.style.transform, "");
  });

  it("a vertical swipe on the card still scrolls the page, and only the two big cards tilt", () => {
    assert.match(read("app/globals.css"), /\[data-tilt\] \{\s*touch-action: pan-y pinch-zoom;/);
    for (const file of ["components/card-page/card-stage.tsx", "components/scan/sheet-parts.tsx"]) assert.match(read(file), /cardTilt/, file);
    for (const file of ["components/tweet.tsx", "components/card-tile.tsx", "components/collection-grid.tsx", "components/feed-view.tsx"]) {
      assert.doesNotMatch(read(file), /cardTilt|CardSheen/, `${file}: nothing in a scrolling list tilts`);
    }
    const src = read("lib/ui/card-tilt.ts");
    assert.doesNotMatch(src, /preventDefault|touchmove|canvas|filter/);
  });
});
