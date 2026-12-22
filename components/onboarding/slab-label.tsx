"use client";

/**
 * The new collector's own slab label, the one object that runs through sign-up and setup. It starts
 * blank, their @handle prints on it as they type, and the sports they pick are added under it.
 */
export function SlabLabel({ handle, line = "", year = new Date().getFullYear(), className = "" }: { handle: string; line?: string; year?: number; className?: string }) {
  const name = handle.trim().replace(/^@/, "");
  // A long handle steps down a size and never runs into the year.
  const size = name.length > 15 ? "text-15" : name.length > 11 ? "text-17" : "text-[1.375rem]";
  return (
    <div data-slab-label="" className={`rounded-xl border border-zinc-300 bg-white p-1 shadow-[0_1px_2px_rgba(0,0,0,0.06)] dark:border-white/15 dark:bg-white/[0.06] ${className}`}>
      <div className="flex h-[72px] items-center gap-3 rounded-lg bg-[#7C3AED] px-3 text-white">
        <div className="min-w-0 flex-1">
          <p className="truncate font-mono text-11 leading-4 text-white/80">Slabhold collector</p>
          <p className={`truncate leading-7 font-semibold ${size} ${name ? "" : "text-white/50"}`}>@{name || "yourname"}</p>
          {line ? <p className="truncate font-mono text-11 leading-4 text-white/80 motion-safe:animate-[add-fade_200ms_ease-out_both]">{line}</p> : null}
        </div>
        <div className="shrink-0 border-l border-white/20 pl-3 text-right">
          <p className="font-mono text-11 leading-4 text-white/80">Since</p>
          <p className="text-[1.375rem] leading-7 font-semibold tabular-nums">{year}</p>
        </div>
      </div>
    </div>
  );
}
