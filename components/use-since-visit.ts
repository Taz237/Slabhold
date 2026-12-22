"use client";

import { useEffect, useMemo, useState } from "react";
import {
  VISIT_CARDS_MAX,
  cardStamp,
  openVisit,
  parseVisit,
  sinceVisit,
  trustedCents,
  visitKey,
  type LivePrice,
  type Look,
  type SeenPrice,
  type SinceVisit,
} from "@/lib/collection/since-visit";
import { snapshotDateInNewYork } from "@/lib/collection/totals-shared";
import { isSold } from "@/lib/format";
import type { SportsCard } from "@/lib/types";
import { shownCardValue } from "@/lib/value/format";
import type { CardValueResult } from "@/lib/value/types";

/** Saves what is on screen now on this device, and gives back the earlier look to compare with. */
function noteVisit(userId: string, today: string, live: ReadonlyMap<string, LivePrice>): Look | null {
  try {
    const prices: Record<string, SeenPrice> = {};
    for (const [id, price] of [...live].slice(0, VISIT_CARDS_MAX)) prices[id] = [price.cents, price.stamp];
    const key = visitKey(userId);
    const visit = openVisit(parseVisit(window.localStorage.getItem(key)), { day: today, at: Date.now(), prices });
    window.localStorage.setItem(key, JSON.stringify(visit));
    return visit.base;
  } catch {
    // Storage blocked or full: nothing to compare with.
    return null;
  }
}

/**
 * What moved since this collector last looked at Collection on this device. Null on a first visit,
 * until every value is in, when values failed, or with nothing to say. No reads: it is what this
 * phone showed then against what it shows now.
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
  /** The cards and today's values are in. */
  ready: boolean;
}): SinceVisit | null {
  const today = snapshotDateInNewYork();
  const [base, setBase] = useState<{ userId: string; look: Look | null } | null>(null);

  const live = useMemo(() => {
    const prices = new Map<string, LivePrice>();
    if (!ready) return prices;
    for (const card of cards) {
      if (isSold(card)) continue;
      const value = values.get(card.id);
      const cents = trustedCents(shownCardValue(card, value), value);
      if (cents != null) prices.set(card.id, { cents, stamp: cardStamp(card), checkedAt: value?.matchedAt ?? null });
    }
    return prices;
  }, [ready, cards, values]);

  useEffect(() => {
    if (!userId || !ready) return;
    const look = noteVisit(userId, today, live);
    // localStorage is outside React: read once the values are on screen, kept while it is the same look.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setBase((now) => (now?.userId === userId && now.look?.at === look?.at ? now : { userId, look }));
  }, [userId, ready, today, live]);

  return useMemo(() => (ready && base && base.userId === userId ? sinceVisit(base.look, live, today) : null), [ready, base, userId, live, today]);
}
