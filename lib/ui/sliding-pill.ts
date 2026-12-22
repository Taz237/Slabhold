import { useLayoutEffect, useRef, type RefObject } from "react";

const SLIDE_MS = 220;
const EASE = "cubic-bezier(0.22, 1, 0.36, 1)";

/**
 * The picked tab's fill slides over from the tab picked before. The fill is a
 * `[data-pill]` inside the picked `[data-pill-tab]`, so the first paint, a
 * resize and a scrolled row are right with nothing measured. On a change it is
 * placed where the last one was and let go, by transform only. The two words
 * trade colors along with it, so neither is lost against the fill.
 */
export function slidePill(track: HTMLElement | null, from: string, to: string): void {
  const tabs = [...(track?.querySelectorAll<HTMLElement>("[data-pill-tab]") ?? [])];
  const left = tabs.find((tab) => tab.dataset.pillTab === from);
  const next = tabs.find((tab) => tab.dataset.pillTab === to);
  const pill = next?.querySelector<HTMLElement>("[data-pill]");
  if (!left || !next || !pill || !next.offsetWidth || typeof pill.animate !== "function") return;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  // offset*, not rects: a tab still springing back from the press must not skew them.
  const x = left.offsetLeft - next.offsetLeft;
  const y = left.offsetTop - next.offsetTop;
  const timing = { duration: SLIDE_MS, easing: EASE };
  const on = window.getComputedStyle(next).color;
  const off = window.getComputedStyle(left).color;
  pill.animate(
    [
      { transformOrigin: "0 0", transform: `translate(${x}px, ${y}px) scaleX(${left.offsetWidth / next.offsetWidth})` },
      { transformOrigin: "0 0", transform: "none" },
    ],
    timing,
  );
  next.animate([{ color: off }, { color: on }], timing);
  left.animate([{ color: on }, { color: off }], timing);
}

/** A ref for the row of tabs. The fill slides each time `active` changes. */
export function useSlidingPill<T extends HTMLElement = HTMLDivElement>(active: string): RefObject<T | null> {
  const track = useRef<T>(null);
  const last = useRef(active);
  useLayoutEffect(() => {
    const from = last.current;
    last.current = active;
    if (from !== active) slidePill(track.current, from, active);
  }, [active]);
  return track;
}
