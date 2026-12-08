"use client";

import { useEffect, useState, type ComponentProps } from "react";
import type { PostItGate } from "@/components/post-it-sheet";
import { postOffers, type PostOffer } from "@/lib/social/post-offer";
import { lazyPart } from "@/lib/ui/lazy-part";
import type { SportsCard } from "@/lib/types";

/** The sheet's code, fetched only when an add left an offer to show. Failing to load just means no sheet. */
const LazyPostIt = lazyPart<ComponentProps<typeof PostItGate>>(
  () => import("@/components/post-it-sheet").then((mod) => mod.PostItGate),
  null,
  { name: "post-it-sheet" },
);

/**
 * Takes the "Post it" offer a card add left behind and shows the sheet for it.
 * Mounted where an add lands: Collection (after a scan) and the card page
 * (after Add card, once its Added scene is closed). `when` holds it back while
 * another scene is up. `cardId` limits it to that card's own offer.
 */
export function PostItOffer({ when, cardId, fromScan = false }: { when: boolean; cardId?: string; fromScan?: boolean }) {
  const [offer, setOffer] = useState<PostOffer<SportsCard> | null>(null);

  useEffect(() => {
    if (!when || offer) return;
    const next = postOffers.take(Date.now(), cardId) as PostOffer<SportsCard> | null;
    // The offer lives outside React: read once this screen is ready for it.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (next) setOffer(next);
  }, [when, cardId, offer]);

  if (!offer) return null;
  return <LazyPostIt offer={offer} fromScan={fromScan} onClose={() => setOffer(null)} />;
}
