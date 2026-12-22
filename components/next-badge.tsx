"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Badge } from "@/components/badges/badge";
import { TIER_LABELS, isBadgeTier, type BadgeTier } from "@/lib/badges/config";
import { nextCollectorBadge } from "@/lib/collection/next-badge";
import { loadSupabaseBrowser } from "@/lib/supabase/browser-lazy";
import type { SportsCard } from "@/lib/types";

/** The Collector badges this account already holds. Null until known, and when it can't be known. */
function useCollectorTiers(userId: string): BadgeTier[] | null {
  const [state, setState] = useState<{ userId: string; tiers: BadgeTier[] } | null>(null);
  useEffect(() => {
    let cancelled = false;
    void loadSupabaseBrowser()
      .then(async (supabase) => {
        if (!supabase) return;
        const { data, error } = await supabase.from("user_badges").select("tier").eq("user_id", userId).eq("category", "collector");
        if (cancelled || error || !data) return;
        setState({ userId, tiers: (data as { tier: unknown }[]).map((row) => row.tier).filter(isBadgeTier) });
      })
      // Not known: no chip.
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [userId]);
  return state?.userId === userId ? state.tiers : null;
}

/** The last chip in Collection's strip: the next Collector badge, only once it is close. */
export function NextBadge({ userId, cards }: { userId: string; cards: readonly SportsCard[] }) {
  const earned = useCollectorTiers(userId);
  const next = earned ? nextCollectorBadge(cards, userId, new Date(), earned) : null;
  if (!next) return null;
  const left = next.target - next.count;
  return (
    <Link
      href="/achievements"
      data-next-badge={next.tier}
      className="tap inline-flex h-11 shrink-0 items-center gap-2 rounded-full border border-zinc-950/[0.07] bg-white pr-3.5 pl-2 text-13 font-medium whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-violet-600 dark:border-white/[0.08] dark:bg-white/[0.04]"
    >
      <Badge category="collector" tier={next.tier} size={32} locked progress={next.count / next.target} label="" />
      {left} {left === 1 ? "card" : "cards"} to {TIER_LABELS[next.tier]}
      <span className="sr-only"> Collector badge</span>
    </Link>
  );
}
