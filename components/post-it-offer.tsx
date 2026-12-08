"use client";

import { useEffect, useState, type ComponentProps } from "react";
import type { PostItGate, PostItSheet } from "@/components/post-it-sheet";
import { postOffers, type PostOffer } from "@/lib/social/post-offer";
import { lazyPart } from "@/lib/ui/lazy-part";
import type { SportsCard } from "@/lib/types";

/** The sheet's code, fetched only when an add left an offer to show. Failing to load just means no sheet. */
const LazyPostIt = lazyPart<ComponentProps<typeof PostItGate>>(
  () => import("@/components/post-it-sheet").then((mod) => mod.PostItGate),
  null,
  { name: "post-it-sheet" },
);

/** The sheet on its own, for a button that opens it (the Added scene's "Post it"). */
export const LazyPostItSheet = lazyPart<ComponentProps<typeof PostItSheet>>(
  () => import("@/components/post-it-sheet").then((mod) => mod.PostItSheet),
  null,
  { name: "post-it-sheet" },
);

/**
 * Takes the "Post it" offer a card add left behind and shows the sheet for it.
 * Mounted on Collection, where a scan's add lands. (Add card lands on the
 * Added scene, whose own "Post it" button opens the sheet.) `when` holds it
 * back while another scene is up.
 */
export function PostItOffer({ when }: { when: boolean }) {
  const [offer, setOffer] = useState<PostOffer<SportsCard> | null>(null);

  useEffect(() => {
    if (!when || offer) return;
    const next = postOffers.take(Date.now()) as PostOffer<SportsCard> | null;
    // The offer lives outside React: read once this screen is ready for it.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (next) setOffer(next);
  }, [when, offer]);

  if (!offer) return null;
  return <LazyPostIt offer={offer} onClose={() => setOffer(null)} />;
}
