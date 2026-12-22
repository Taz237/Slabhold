import Link from "next/link";
import { Camera } from "lucide-react";
import { SlabLabel } from "@/components/onboarding/slab-label";

export const FIRST_CARD_WELCOME_COPY = {
  line: "Your collection starts with one card.",
  scan: "Scan a card",
} as const;

/**
 * Collection with no cards: their own slab from sign-up, still waiting for a card, one friendly line
 * and Scan. Nothing else to do here yet.
 */
export function FirstCardWelcome({ handle = "", joined }: { handle?: string; joined?: string }) {
  return (
    <div data-slot="first-card-welcome" className="flex flex-col items-center px-6 pt-6 pb-14 text-center">
      <div aria-hidden="true" className="w-full max-w-[280px] rounded-2xl border border-zinc-300 bg-white p-1.5 text-left shadow-[0_12px_32px_-12px_rgba(9,9,11,0.35)] dark:border-white/15 dark:bg-white/[0.06]">
        <SlabLabel handle={handle} joined={joined} className="border-0 bg-transparent p-0 shadow-none dark:bg-transparent" />
        <div className="mt-1.5 grid aspect-[6/5] place-items-center rounded-xl bg-zinc-100 dark:bg-black/40">
          <span className="grid aspect-[5/7] h-[84%] place-items-center rounded-lg border-2 border-dashed border-zinc-300 text-zinc-400 dark:border-white/20 dark:text-zinc-500">
            <Camera className="h-7 w-7" strokeWidth={1.5} />
          </span>
        </div>
      </div>
      <p className="mt-6 text-17 font-semibold tracking-tight">{FIRST_CARD_WELCOME_COPY.line}</p>
      <Link
        href="/scan"
        className="mt-4 inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-violet-600 px-6 text-15 font-semibold text-white transition-colors duration-150 hover:bg-violet-500 motion-safe:active:scale-[0.98] motion-reduce:transition-none focus-visible:ring-2 focus-visible:ring-violet-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--background)] focus-visible:outline-none"
      >
        <Camera aria-hidden className="h-5 w-5" />
        {FIRST_CARD_WELCOME_COPY.scan}
      </Link>
    </div>
  );
}
