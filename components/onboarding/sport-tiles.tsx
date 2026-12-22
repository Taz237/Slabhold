"use client";

import { Check } from "lucide-react";
import { SportObject, sportKind } from "@/components/onboarding/sport-object";

/** What do you collect? as big tiles, two across. Any number can be on. */
export function SportTiles({ sports, selected, onToggle }: { sports: readonly string[]; selected: readonly string[]; onToggle: (sport: string) => void }) {
  const picked = new Set(selected.map((sport) => sport.toLowerCase()));
  return (
    <div role="group" aria-label="Sports" className="grid grid-cols-2 gap-3">
      {sports.map((sport) => {
        const on = picked.has(sport.toLowerCase());
        return (
          <button
            key={sport}
            type="button"
            aria-pressed={on}
            onClick={() => onToggle(sport)}
            className={`relative h-24 overflow-hidden rounded-2xl border text-left transition-[transform,border-color,background-color] duration-150 active:scale-[0.98] motion-reduce:transform-none motion-reduce:transition-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--background)] focus-visible:outline-none ${
              on
                ? "border-violet-600 bg-violet-600/[0.08] ring-1 ring-violet-600 dark:border-[#A78BFA] dark:bg-violet-500/20 dark:ring-[#A78BFA]"
                : "border-zinc-300 bg-white dark:border-white/15 dark:bg-white/[0.04]"
            }`}
          >
            <SportObject
              kind={sportKind(sport)}
              className={`absolute -right-4 -bottom-4 h-[76px] w-[76px] transition-transform duration-300 ease-out motion-reduce:transition-none ${on ? "-translate-x-1.5 -translate-y-1.5 -rotate-12" : ""}`}
            />
            <span className="absolute top-3 left-4 text-17 font-semibold">{sport}</span>
            <span
              aria-hidden
              className={`absolute bottom-3 left-4 grid h-6 w-6 place-items-center rounded-full ${on ? "bg-violet-600 text-white" : "border border-zinc-300 dark:border-white/20"}`}
            >
              {on ? <Check className="h-3.5 w-3.5 motion-safe:animate-[add-fade_150ms_ease-out_both]" strokeWidth={3} /> : null}
            </span>
          </button>
        );
      })}
    </div>
  );
}
