"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { EASE, canAnimate, prefersReducedMotion } from "@/components/landing/showcase/motion";
import { IntroLoading } from "@/components/onboarding/intro-loader";
import { INTRO_CHECK_MS, markIntroSeen } from "@/lib/onboarding/intro";
import { introCanAsk, introTurnOn } from "@/lib/onboarding/intro-alerts";
import { Dust } from "./effects";
import { AlertsVisual } from "./screens";

/** The one screen left of the old five: the only one with something to do. */
export const INTRO_COPY = {
  title: "Know when it matters",
  line: "Follows, likes, replies and messages as they happen",
  turnOn: "Turn on alerts",
  later: "Maybe later",
} as const;

/** What "Turn on alerts" does. The real thing by default; tests pass their own. */
export type IntroAlerts = {
  /** Whether the button can really ask on this device. Never prompts. */
  canAsk: (userId: string) => Promise<boolean>;
  /** Shows the iOS prompt. Resolves when the person has answered. */
  turnOn: (userId: string) => Promise<boolean>;
};

const REAL_ALERTS: IntroAlerts = { canAsk: introCanAsk, turnOn: introTurnOn };

const FOCUSABLE = 'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

/**
 * One screen a new account sees once in the iPhone app, in setup, after it
 * follows someone: turn on alerts. The button shows the real iOS prompt. It only
 * appears when that prompt can show: on a build without the push plugin, or
 * once iOS has an answer, the screen is skipped and setup goes on. Maybe later
 * and Escape end it in one tap. Every way out marks it seen right away.
 */
export default function OnboardingIntro({
  userId,
  onEnd,
  alerts = REAL_ALERTS,
}: {
  userId: string;
  onEnd: () => void;
  alerts?: IntroAlerts;
}) {
  const [phase, setPhase] = useState<"checking" | "ask">("checking");
  const [busy, setBusy] = useState(false);
  const [motion] = useState(() => !prefersReducedMotion());
  const titleId = useId();
  const lineId = useId();
  const root = useRef<HTMLDivElement>(null);
  const main = useRef<HTMLButtonElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const fit = useRef<HTMLDivElement>(null);
  const ended = useRef(false);

  function end(handOff: boolean) {
    if (ended.current) return;
    ended.current = true;
    markIntroSeen(userId);
    const node = root.current;
    // The hand-off: the intro settles back into the setup sheet behind it.
    if (!handOff || !motion || !canAnimate(node)) {
      onEnd();
      return;
    }
    const exit = node.animate(
      [
        { opacity: 1, transform: "scale(1)" },
        { opacity: 0, transform: "scale(0.98)" },
      ],
      { duration: 240, easing: EASE, fill: "forwards" },
    );
    exit.onfinish = () => onEnd();
    exit.oncancel = () => onEnd();
  }

  // Can this phone be asked? If not, or if the answer is slow, setup starts now.
  useEffect(() => {
    let live = true;
    const settle = (canAsk: boolean) => {
      if (!live) return;
      live = false;
      window.clearTimeout(timer);
      if (canAsk) setPhase("ask");
      else end(false);
    };
    const timer = window.setTimeout(() => settle(false), INTRO_CHECK_MS);
    alerts.canAsk(userId).then(settle, () => settle(false));
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
    // Mount only: end() reads refs and stable props.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function turnOn() {
    if (busy) return;
    setBusy(true);
    // The iOS prompt is up until they answer. Yes or no, setup comes next.
    alerts.turnOn(userId).then(
      () => end(true),
      () => end(true),
    );
  }

  // Focus starts on the main button and stays in the dialog.
  useEffect(() => {
    if (phase !== "ask") return;
    const node = root.current;
    if (!node) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const docEl = document.documentElement;
    const overflow = docEl.style.overflow;
    docEl.style.overflow = "hidden";
    main.current?.focus({ preventScroll: true });
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        end(false);
        return;
      }
      if (event.key !== "Tab" || !node) return;
      const items = [...node.querySelectorAll<HTMLElement>(FOCUSABLE)];
      if (items.length === 0) return;
      const index = items.indexOf(document.activeElement as HTMLElement);
      const next = event.shiftKey ? (index <= 0 ? items.length - 1 : index - 1) : index === items.length - 1 ? 0 : index + 1;
      event.preventDefault();
      items[next]?.focus();
    }
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      docEl.style.overflow = overflow;
      if (previous && document.contains(previous)) previous.focus({ preventScroll: true });
    };
    // end() reads refs and stable props.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  // Short phones: the visual scales down to fit its space, never scrolls.
  useLayoutEffect(() => {
    const box = stage.current;
    const inner = fit.current;
    if (!box || !inner || typeof ResizeObserver === "undefined") return;
    const apply = () => {
      const need = inner.offsetHeight;
      const room = box.clientHeight;
      const scale = need > 0 && room > 0 ? Math.min(1, room / need) : 1;
      inner.style.transform = scale < 1 ? `scale(${scale})` : "";
    };
    const observer = new ResizeObserver(apply);
    observer.observe(box);
    observer.observe(inner);
    apply();
    return () => observer.disconnect();
  }, [phase]);

  if (phase === "checking") return <IntroLoading />;

  return (
    <div
      ref={root}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={lineId}
      data-onboarding-intro=""
      data-always-dark=""
      className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-[linear-gradient(180deg,#09090B_0%,#09090B_30%,#1E1036_100%)] pt-[max(0.5rem,env(safe-area-inset-top))] text-zinc-100"
    >
      {motion ? <Dust /> : null}

      <div ref={stage} className="relative mx-auto flex min-h-0 w-full max-w-lg flex-1 items-center justify-center px-4 py-4">
        <div ref={fit} className="relative flex w-full origin-center flex-col items-center">
          <div className="relative flex w-full min-w-0 justify-center">
            <AlertsVisual motion={motion} />
          </div>
        </div>
      </div>

      <div className="relative mx-auto w-full max-w-lg px-6 text-center">
        <h2 id={titleId} className="text-[1.75rem] leading-9 font-semibold tracking-[-0.02em] text-balance text-white">
          {INTRO_COPY.title}
        </h2>
        <p id={lineId} className="mx-auto mt-2 min-h-12 max-w-xs text-16 leading-6 text-balance text-zinc-400">
          {INTRO_COPY.line}
        </p>
      </div>

      <footer className="relative mx-auto w-full max-w-lg px-6 pt-6 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <button
          ref={main}
          type="button"
          onClick={turnOn}
          aria-busy={busy || undefined}
          className="flex h-[52px] w-full items-center justify-center rounded-full bg-[#7C3AED] text-17 font-semibold text-white transition-transform duration-150 active:scale-[0.98] motion-reduce:transition-none focus-visible:ring-2 focus-visible:ring-[#A78BFA] focus-visible:ring-offset-2 focus-visible:ring-offset-[#09090B] focus-visible:outline-none"
        >
          {INTRO_COPY.turnOn}
        </button>
        <button
          type="button"
          onClick={() => end(true)}
          className="mt-1 flex min-h-11 w-full items-center justify-center rounded-full text-15 font-medium text-zinc-400 hover:text-white focus-visible:ring-2 focus-visible:ring-[#A78BFA] focus-visible:ring-offset-2 focus-visible:ring-offset-[#09090B] focus-visible:outline-none"
        >
          {INTRO_COPY.later}
        </button>
      </footer>
    </div>
  );
}
