"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Camera, X } from "lucide-react";
import { checkScanNudge, endScanNudge } from "@/lib/onboarding/scan-nudge";

export const FIRST_SCAN_BANNER_COPY = {
  text: "Got your cards handy? Scan your first one.",
  scan: "Scan",
  dismiss: "Dismiss",
} as const;

function newId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }
}

/**
 * One small row at the top of Home for an account with no cards, from their
 * next visit on. At most twice, on two days. Scan or X hides it for good.
 * See lib/onboarding/scan-nudge.ts. Waits for the collection, so an account
 * with cards never sees it.
 */
export function FirstScanBanner({ userId, cardCount, ready }: { userId: string; cardCount: number; ready: boolean }) {
  const [show, setShow] = useState<{ userId: string; visible: boolean } | null>(null);

  useEffect(() => {
    if (!ready) return;
    let visible = false;
    try {
      visible = checkScanNudge({
        userId,
        cardCount,
        local: window.localStorage,
        session: window.sessionStorage,
        now: new Date(),
        makeId: newId,
      });
    } catch {
      visible = false;
    }
    // Storage is outside React: read once the collection is known, then kept.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setShow({ userId, visible });
  }, [userId, cardCount, ready]);

  if (!show || show.userId !== userId || !show.visible || cardCount > 0) return null;

  function end() {
    endScanNudge(userId, window.localStorage);
    setShow({ userId, visible: false });
  }

  return (
    <section
      data-slot="first-scan-banner"
      aria-label="Scan your first card"
      className="border-b border-zinc-200 px-4 py-3 dark:border-white/10 motion-safe:animate-[add-fade_200ms_ease-out_both]"
    >
      <div className="flex items-center gap-3 rounded-2xl border border-zinc-200 bg-white py-2 pr-1 pl-3 dark:border-white/10 dark:bg-white/[0.03]">
        <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#7C3AED] text-white">
          <Camera className="h-5 w-5" />
        </span>
        <p className="min-w-0 flex-1 text-15 leading-5 font-medium">{FIRST_SCAN_BANNER_COPY.text}</p>
        <Link
          href="/scan"
          onClick={end}
          className="inline-flex min-h-11 shrink-0 items-center rounded-full bg-violet-600 px-4 text-15 font-semibold text-white transition-colors duration-150 hover:bg-violet-500 motion-reduce:transition-none focus-visible:ring-2 focus-visible:ring-violet-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--background)] focus-visible:outline-none"
        >
          {FIRST_SCAN_BANNER_COPY.scan}
        </Link>
        <button
          type="button"
          onClick={end}
          aria-label={FIRST_SCAN_BANNER_COPY.dismiss}
          className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:outline-none dark:hover:bg-white/10 dark:hover:text-zinc-100"
        >
          <X aria-hidden className="h-5 w-5" />
        </button>
      </div>
    </section>
  );
}
