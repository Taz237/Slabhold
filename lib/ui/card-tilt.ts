/**
 * The card in your hand: the big card on a card page and on the scan result
 * turns a few degrees toward a dragging finger (or a hovering mouse) while one
 * soft band of light crosses it, then eases back flat when let go.
 *
 * One rAF loop, only while a card is held or settling, writing `transform` and
 * `opacity` straight to two elements. No React renders and nothing at rest.
 * An up-and-down swipe that starts on the card still scrolls the page
 * (`touch-action` in globals.css), and Reduce Motion turns all of it off.
 */

/** The most the card turns, in degrees: left/right, then up/down. */
export const TILT_MAX = { y: 11, x: 8 } as const;
/** A touch turns the card only after this much sideways travel, so a tap or a scroll never does. */
export const TILT_SLOP_PX = 6;
/** How quickly the card follows a finger, and how softly it settles (time constants, ms). */
const FOLLOW_MS = 65;
const SETTLE_MS = 150;
const RESTED = 0.004;

type Point = { x: number; y: number };

const clamp = (value: number) => Math.min(1, Math.max(-1, value));

/** Where a pointer sits on the card, from -1 (left, top) to 1 (right, bottom). */
export function tiltPoint(box: { left: number; top: number; width: number; height: number }, clientX: number, clientY: number): Point {
  if (!box.width || !box.height) return { x: 0, y: 0 };
  return {
    x: clamp(((clientX - box.left) / box.width) * 2 - 1),
    y: clamp(((clientY - box.top) / box.height) * 2 - 1),
  };
}

/** The held side goes back, like pressing on a real slab. */
export function tiltTransform({ x, y }: Point): string {
  return `perspective(900px) rotateX(${(-y * TILT_MAX.x).toFixed(2)}deg) rotateY(${(x * TILT_MAX.y).toFixed(2)}deg)`;
}

/** The light runs against the turn, and is brightest where the card is turned most. */
export function sheenAt({ x, y }: Point): { shift: number; opacity: number } {
  return { shift: -(x * 0.75 + y * 0.25) * 34, opacity: Math.min(1, Math.hypot(x, y) * 1.15) };
}

/** One frame toward the target. The same speed at 60 and 120 frames a second. */
export function tiltStep(from: Point, to: Point, elapsedMs: number, held: boolean): Point {
  const t = 1 - Math.exp(-elapsedMs / (held ? FOLLOW_MS : SETTLE_MS));
  return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
}

/** A ref for the card's own box. The light is its `[data-card-sheen]` (components/card-sheen.tsx), when it has one. */
export function cardTilt(node: HTMLElement | null): void | (() => void) {
  if (!node) return;
  let now: Point = { x: 0, y: 0 };
  let to: Point = { x: 0, y: 0 };
  let held = false;
  let start: Point | null = null;
  let frame = 0;
  let last = 0;

  const sheen = () => node.querySelector<HTMLElement>("[data-card-sheen]");

  function rest() {
    now = to = { x: 0, y: 0 };
    node!.style.transform = "";
    node!.style.willChange = "";
    const light = sheen();
    if (light) light.style.transform = light.style.opacity = "";
  }

  function draw(time: number) {
    frame = 0;
    now = tiltStep(now, to, last ? Math.min(48, time - last) : 16, held);
    last = time;
    if (!held && Math.hypot(now.x, now.y) < RESTED) {
      rest();
      return;
    }
    node!.style.transform = tiltTransform(now);
    const light = sheen();
    if (light) {
      const { shift, opacity } = sheenAt(now);
      light.style.transform = `translate3d(${shift.toFixed(2)}%, 0, 0)`;
      light.style.opacity = opacity.toFixed(3);
    }
    // Held still: the card has caught up, so there is nothing more to draw until the pointer moves.
    if (held && Math.hypot(to.x - now.x, to.y - now.y) < RESTED) return;
    frame = window.requestAnimationFrame(draw);
  }

  function run() {
    if (frame) return;
    last = 0;
    frame = window.requestAnimationFrame(draw);
  }

  function onDown(event: PointerEvent) {
    start = event.pointerType === "touch" ? { x: event.clientX, y: event.clientY } : null;
  }

  function onMove(event: PointerEvent) {
    if (!held) {
      if (event.pointerType === "touch") {
        if (!start) return;
        const dx = Math.abs(event.clientX - start.x);
        if (dx < TILT_SLOP_PX || dx < Math.abs(event.clientY - start.y)) return;
      }
      if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
      held = true;
      node!.style.willChange = "transform";
    }
    to = tiltPoint(node!.getBoundingClientRect(), event.clientX, event.clientY);
    run();
  }

  function onRelease() {
    start = null;
    if (!held) return;
    held = false;
    to = { x: 0, y: 0 };
    run();
  }

  /** A mouse still over the card after a click keeps it turned; a lifted finger lets it go. */
  function onUp(event: PointerEvent) {
    if (event.pointerType !== "mouse") onRelease();
  }

  const passive = { passive: true } as const;
  node.dataset.tilt = "";
  node.addEventListener("pointerdown", onDown, passive);
  node.addEventListener("pointermove", onMove, passive);
  node.addEventListener("pointerup", onUp, passive);
  node.addEventListener("pointercancel", onRelease, passive);
  node.addEventListener("pointerleave", onRelease, passive);
  return () => {
    if (frame) window.cancelAnimationFrame(frame);
    node.removeEventListener("pointerdown", onDown);
    node.removeEventListener("pointermove", onMove);
    node.removeEventListener("pointerup", onUp);
    node.removeEventListener("pointercancel", onRelease);
    node.removeEventListener("pointerleave", onRelease);
    rest();
  };
}
