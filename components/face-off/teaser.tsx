import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { CardPhoto, FOCUS } from "@/components/face-off/stage";
import { resultsPath, type ResultsTeaser } from "@/lib/face-off/results";

/** One row that opens the last finished day: the winner in front, the card it beat behind. */
export function TeaserLink({ teaser, className = "" }: { teaser: ResultsTeaser; className?: string }) {
  const [winner, other] = teaser.art;
  return (
    <Link href={resultsPath(teaser.day)} data-face-teaser="" className={`tap flex min-h-16 items-center gap-3 rounded-xl bg-white px-3 ring-1 ring-zinc-200 ring-inset dark:bg-zinc-900 dark:ring-white/10 ${FOCUS} ${className}`}>
      <span aria-hidden className="relative block h-12 w-14 shrink-0">
        {other ? (
          <span className="absolute top-1.5 right-0 rotate-[9deg] opacity-60">
            <CardPhoto card={other} className="w-7 rounded" />
          </span>
        ) : null}
        {winner ? (
          <span className="absolute top-0 left-0.5 -rotate-6">
            <CardPhoto card={winner} className="w-[2.125rem] rounded ring-2 ring-white dark:ring-zinc-900" />
          </span>
        ) : null}
      </span>
      <span className="min-w-0 flex-1 py-2">
        <span className="block truncate text-15 leading-5 font-semibold">{teaser.title}</span>
        <span className="block truncate text-13 leading-5 text-zinc-600 dark:text-zinc-400">{teaser.detail}</span>
      </span>
      <ChevronRight aria-hidden className="h-5 w-5 shrink-0 text-zinc-400" strokeWidth={1.5} />
    </Link>
  );
}
