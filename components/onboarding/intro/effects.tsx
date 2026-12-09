"use client";

import { useEffect, useRef } from "react";
import { canAnimate } from "@/components/landing/showcase/motion";

/**
 * The intro's ambient layer and small payoffs. Every loop here pauses while
 * the tab is hidden, and none of it runs with reduced motion (the caller
 * leaves it out).
 */

/** Pauses `animations` while the tab is hidden. Returns a stop. */
export function pauseWhenHidden(animations: () => (Animation | null | undefined)[]): () => void {
  if (typeof document === "undefined") return () => {};
  const onChange = () => {
    for (const animation of animations()) {
      if (!animation) continue;
      if (document.visibilityState === "hidden") animation.pause();
      else if (animation.playState === "paused") animation.play();
    }
  };
  document.addEventListener("visibilitychange", onChange);
  return () => document.removeEventListener("visibilitychange", onChange);
}

const DUST_COUNT = 20;

/** Stable pseudo-random numbers, so the dust is the same every time. */
function seeded(index: number, salt: number): number {
  const value = Math.sin(index * 12.9898 + salt * 78.233) * 43758.5453;
  return value - Math.floor(value);
}

/** Soft dust drifting up the whole screen. Transform and opacity only. */
export function Dust() {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = root.current;
    if (!node) return;
    const animations = [...node.children].map((child, index) => {
      if (!canAnimate(child)) return null;
      const duration = 14000 + seeded(index, 1) * 10000;
      const drift = (seeded(index, 2) - 0.5) * 48;
      const animation = child.animate(
        [
          { transform: "translate3d(0, 0, 0)", opacity: 0 },
          { opacity: 0.55, offset: 0.2 },
          { opacity: 0.4, offset: 0.8 },
          { transform: `translate3d(${drift}px, -110vh, 0)`, opacity: 0 },
        ],
        { duration, iterations: Infinity, easing: "linear" },
      );
      animation.currentTime = seeded(index, 3) * duration;
      return animation;
    });
    const stop = pauseWhenHidden(() => animations);
    return () => {
      stop();
      for (const animation of animations) animation?.cancel();
    };
  }, []);
  return (
    <div ref={root} aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      {Array.from({ length: DUST_COUNT }, (_, index) => {
        const size = 2 + Math.round(seeded(index, 4) * 2);
        return (
          <span
            key={index}
            className="absolute rounded-full bg-[#A78BFA] opacity-0"
            style={{ left: `${Math.round(seeded(index, 5) * 100)}%`, top: "100%", width: size, height: size }}
          />
        );
      })}
    </div>
  );
}
