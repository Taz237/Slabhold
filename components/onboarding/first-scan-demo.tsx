"use client";

import { Check } from "lucide-react";
import { SlabLabel } from "@/components/onboarding/slab-label";
import { SportObject, sportKind } from "@/components/onboarding/sport-object";

/** What a scan fills in. Said as what it finds, never a made-up price. */
export const SCAN_FINDS = ["Player", "Year and set", "Recent sold prices"] as const;

/**
 * The last step's picture: their own slab, with a sample card in the scanner's frame. A line crosses
 * it, then what a scan finds ticks off. With reduced motion it is the finished picture.
 */
export function FirstScanDemo({ handle, joined, sport, line }: { handle: string; joined: string; sport: string | null; line: string }) {
  return (
    <div aria-hidden="true" data-first-scan-demo="" className="mx-auto mt-6 w-full max-w-[280px]">
      <div className="rounded-2xl border border-zinc-300 bg-white p-1.5 shadow-[0_12px_32px_-12px_rgba(9,9,11,0.35)] dark:border-white/15 dark:bg-white/[0.06]">
        <SlabLabel handle={handle} joined={joined} line={line} className="border-0 bg-transparent p-0 shadow-none dark:bg-transparent" />
        <div className="relative mt-1.5 grid place-items-center overflow-hidden rounded-xl bg-[#18181B] py-4">
          <div className="relative w-[44%]">
            <div className="grid aspect-[5/7] w-full place-items-center rounded-lg border-4 border-[#F4F4F5] bg-[#2E1065]">
              <SportObject kind={sportKind(sport ?? "")} className="w-[78%]" />
              <span className="absolute inset-x-1 bottom-1 rounded-b bg-[#F4F4F5] pt-1 text-center font-mono text-11 leading-4 text-zinc-700">Sample</span>
            </div>
            {/* The scanner's four corners. */}
            <span className="absolute -top-2 -left-2 h-5 w-5 rounded-tl-lg border-t-[3px] border-l-[3px] border-[#A78BFA]" />
            <span className="absolute -top-2 -right-2 h-5 w-5 rounded-tr-lg border-t-[3px] border-r-[3px] border-[#A78BFA]" />
            <span className="absolute -bottom-2 -left-2 h-5 w-5 rounded-bl-lg border-b-[3px] border-l-[3px] border-[#A78BFA]" />
            <span className="absolute -right-2 -bottom-2 h-5 w-5 rounded-br-lg border-r-[3px] border-b-[3px] border-[#A78BFA]" />
            <span className="first-scan-line absolute -inset-x-2 top-0 h-0.5 bg-[#A78BFA] opacity-0" />
          </div>
        </div>
      </div>
      <ul className="mt-4 space-y-2">
        {SCAN_FINDS.map((find, index) => (
          <li key={find} className="first-scan-find flex items-center gap-2.5 text-15 font-medium" style={{ animationDelay: `${1300 + index * 260}ms` }}>
            <span className="grid h-5 w-5 place-items-center rounded-full bg-violet-600 text-white">
              <Check className="h-3 w-3" strokeWidth={3} />
            </span>
            {find}
          </li>
        ))}
      </ul>
    </div>
  );
}
