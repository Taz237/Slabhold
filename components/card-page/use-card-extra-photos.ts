"use client";

import { useEffect, useState } from "react";
import { CARD_PHOTOS_CHANGED, type CardExtraPhoto } from "@/lib/cards/card-photo-labels";
import { loadSupabaseBrowser } from "@/lib/supabase/browser-lazy";

const NONE: readonly CardExtraPhoto[] = [];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A card's extra photos for the card page, loaded after the page has drawn.
 * Empty until they arrive, and empty for good when there are none, the table
 * is missing, or the app runs without Supabase. RLS decides what a visitor sees.
 */
export function useCardExtraPhotos(cardId: string | null | undefined): readonly CardExtraPhoto[] {
  const [loaded, setLoaded] = useState<{ cardId: string; photos: readonly CardExtraPhoto[] } | null>(null);

  useEffect(() => {
    if (!cardId || !UUID.test(cardId)) return;
    let live = true;
    const load = () =>
      // The loader is its own chunk: nothing here adds to the page's first load.
      void Promise.all([loadSupabaseBrowser(), import("@/lib/cards/card-photos")])
        .then(([supabase, { loadCardPhotos }]) => (supabase ? loadCardPhotos(supabase, cardId) : null))
        .then((result) => {
          if (live && result) setLoaded({ cardId, photos: result.photos });
        })
        .catch(() => {});
    load();
    const changed = (event: Event) => {
      if ((event as CustomEvent<{ cardId?: string }>).detail?.cardId === cardId) load();
    };
    window.addEventListener(CARD_PHOTOS_CHANGED, changed);
    return () => {
      live = false;
      window.removeEventListener(CARD_PHOTOS_CHANGED, changed);
    };
  }, [cardId]);

  return loaded && loaded.cardId === cardId ? loaded.photos : NONE;
}
