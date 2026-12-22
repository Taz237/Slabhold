"use client";

import { useEffect, useMemo, useState } from "react";
import { formatVisit, liveTrusted, openVisit, parseVisit, sinceVisit, visitKey, visitReadFrom, type SinceVisit } from "@/lib/collection/since-visit";
import { snapshotDateInNewYork } from "@/lib/collection/totals-shared";
import { readSavedDays } from "@/lib/collection/value-history-read";
import type { RecapDay } from "@/lib/collection/week-recap";
import { isSold } from "@/lib/format";
import { loadSupabaseBrowser } from "@/lib/supabase/browser-lazy";
import type { SportsCard } from "@/lib/types";
import { shownCardValue } from "@/lib/value/format";
import type { CardValueResult } from "@/lib/value/types";

/** Notes today's visit on this device and gives back the day to compare with. */
function noteVisit(userId: string, today: string): string | null {
  try {
    const key = visitKey(userId);
    const visit = openVisit(parseVisit(window.localStorage.getItem(key)), today);
    window.localStorage.setItem(key, formatVisit(visit));
    return visit.base;
  } catch {
    // Storage blocked: every visit is a first visit.
    return null;
  }
}

/**
 * What moved since this collector last opened Collection on this device. Null on a first visit, while
 * it loads, when values failed, or with nothing to compare. One small read of their own saved days.
 */
export function useSinceVisit({
  userId,
  cards,
  values,
  ready,
}: {
  userId: string | null;
  cards: readonly SportsCard[];
  values: ReadonlyMap<string, CardValueResult>;
  /** Today's values are in. */
  ready: boolean;
}): SinceVisit | null {
  const today = snapshotDateInNewYork();
  const [read, setRead] = useState<{ userId: string; base: string; days: RecapDay[] } | null>(null);

  useEffect(() => {
    if (!userId) return;
    const base = noteVisit(userId, today);
    if (!base) return;
    let cancelled = false;
    void loadSupabaseBrowser()
      .then((supabase) => (supabase ? readSavedDays(supabase, visitReadFrom(base), base) : null))
      .then((days) => {
        if (!cancelled && days) setRead({ userId, base, days });
      })
      // Nothing to compare: the section is not drawn.
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [userId, today]);

  return useMemo(() => {
    if (!ready || !read || read.userId !== userId) return null;
    const live = new Map<string, number>();
    for (const card of cards) {
      if (isSold(card)) continue;
      const value = values.get(card.id);
      const price = liveTrusted(shownCardValue(card, value), value);
      if (price != null) live.set(card.id, price);
    }
    return sinceVisit(read.days, live, { base: read.base, today });
  }, [ready, read, userId, cards, values, today]);
}
