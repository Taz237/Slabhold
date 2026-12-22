import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { RUN_COPY } from "@/lib/cards/print-run-copy";

/** One row on a numbered card's page: "/75" and the way to every copy collectors show here. */
export function RunLink({ href, run }: { href: string; run: number }) {
  return (
    <Link
      href={href}
      prefetch={false}
      className="flex min-h-12 items-center gap-3 rounded-2xl border border-zinc-200 px-4 text-15 hover:bg-zinc-50 dark:border-white/10 dark:hover:bg-white/[0.04]"
    >
      <span className="font-mono text-sm tabular-nums text-violet-700 dark:text-[#A78BFA]">/{run}</span>
      <span className="flex-1 font-medium">{RUN_COPY.link}</span>
      <ChevronRight aria-hidden="true" className="h-4 w-4 text-zinc-400" strokeWidth={1.75} />
    </Link>
  );
}
