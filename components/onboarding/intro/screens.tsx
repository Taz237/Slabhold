"use client";

import { useEffect, useRef, useState } from "react";
import { Heart, Mail, MessageCircle, UserPlus, type LucideIcon } from "lucide-react";
import { EASE, canAnimate } from "@/components/landing/showcase/motion";

/*
 * The intro's one visual. It plays its entrance on mount when `motion` is
 * true; with reduced motion it draws its final frame and nothing moves.
 */

/**
 * The alerts the app really sends, with no one's name or face on them: an
 * icon and what happened. Nobody here is made up.
 */
export const ALERT_BANNERS: readonly { id: string; Icon: LucideIcon; text: string }[] = [
  { id: "follow", Icon: UserPlus, text: "A collector followed you" },
  { id: "like", Icon: Heart, text: "Someone liked your pickup" },
  { id: "reply", Icon: MessageCircle, text: "New reply to your post" },
  { id: "dm", Icon: Mail, text: "New message" },
];

/** Alerts: banners drop in one by one and the red count pops each time. */
export function AlertsVisual({ motion }: { motion: boolean }) {
  const [shown, setShown] = useState(motion ? 0 : ALERT_BANNERS.length);
  const count = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!motion) return;
    const timers = ALERT_BANNERS.map((_, index) => window.setTimeout(() => setShown(index + 1), 400 + index * 700));
    return () => {
      for (const timer of timers) window.clearTimeout(timer);
    };
  }, [motion]);

  useEffect(() => {
    if (!motion || shown === 0 || !canAnimate(count.current)) return;
    count.current.animate([{ transform: "scale(0.6)" }, { transform: "scale(1.2)", offset: 0.6 }, { transform: "scale(1)" }], {
      duration: 320,
      easing: EASE,
    });
  }, [motion, shown]);

  const banners = ALERT_BANNERS.slice(0, shown).reverse();
  return (
    <div className="flex w-full min-w-0 flex-col items-center">
      <div className="relative">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo.svg" alt="" width={64} height={64} decoding="async" draggable={false} className="h-16 w-16 rounded-[16px]" />
        <span
          ref={count}
          aria-hidden={shown === 0 || undefined}
          className={`absolute -top-2 -right-2 grid h-6 min-w-6 place-items-center rounded-full bg-[#E5484D] px-1.5 text-13 font-semibold text-white tabular-nums ring-2 ring-[#09090B] ${
            shown === 0 ? "opacity-0" : ""
          }`}
        >
          {shown}
        </span>
      </div>
      <ul aria-label="Alerts you can get" className="mt-5 flex h-[264px] w-full flex-col gap-2">
        {banners.map((alert) => (
          <li
            key={alert.id}
            ref={(node) => {
              if (!node || !motion || !canAnimate(node) || node.dataset.in) return;
              node.dataset.in = "1";
              node.animate(
                [
                  { transform: "translateY(-32px)", opacity: 0 },
                  { transform: "translateY(4px)", opacity: 1, offset: 0.7 },
                  { transform: "translateY(0)", opacity: 1 },
                ],
                { duration: 420, easing: EASE },
              );
            }}
            className="flex items-center gap-3 rounded-2xl border border-white/10 bg-[#18181B] p-3"
          >
            <span aria-hidden className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white/[0.06] text-zinc-300">
              <alert.Icon size={18} strokeWidth={1.5} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="flex justify-between text-12 leading-4 text-zinc-500">
                <span>Slabhold</span>
                <span>now</span>
              </p>
              <p className="truncate text-14 leading-5 text-zinc-100">
                {alert.text}
              </p>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
