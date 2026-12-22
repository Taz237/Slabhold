"use client";

import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { Badge } from "@/components/badges/badge";
import { nextCollectorBadge } from "@/lib/collection/next-badge";
import type { SportsCard } from "@/lib/types";
import { TIER_LABELS } from "@/lib/badges/config";

/** The next Collector badge, only once it is close. The same count and art as Achievements. */
export function NextBadge({ userId, cards }: { userId: string; cards: readonly SportsCard[] }) {
  const next = nextCollectorBadge(cards, userId, new Date());
  if (!next) return null;
  const left = next.target - next.count;
  return (
    <Link
      href="/achievements"
      data-next-badge={next.tier}
      className="tap flex min-h-16 items-center gap-3 px-3 py-2 outline-none focus-visible:ring-2 focus-visible:ring-violet-600 focus-visible:ring-inset"
    >
      <Badge category="collector" tier={next.tier} size={44} locked progress={next.count / next.target} label="" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-15 leading-5 font-medium">
          {left} more {left === 1 ? "card" : "cards"} to {TIER_LABELS[next.tier]} Collector
        </span>
        <span className="block truncate text-13 leading-5 text-zinc-500 tabular-nums dark:text-zinc-400">
          {next.count} of {next.target} with your own photo
        </span>
      </span>
      <ChevronRight className="h-4 w-4 shrink-0 text-zinc-400" strokeWidth={1.5} aria-hidden />
    </Link>
  );
}
