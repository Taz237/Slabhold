"use client";

import { useEffect, useState } from "react";
import { useSocial } from "@/components/social-provider";
import { TrendingNowSkeleton, TrendingNowStrip } from "@/components/trending-now-strip";
import { rememberTrendingOutcome } from "@/lib/social/trending-hint";
import { loadSupabaseBrowser } from "@/lib/supabase/browser-lazy";
import {
  filterTrendingForViewer,
  loadTrendingPublic,
  rememberTrendingVisible,
  trendingPublicSession,
  trendingVisibleSession,
  type TrendingItem,
} from "@/lib/social/trending";

type VisiblePosts = { viewerId: string; ids: string[] };

/**
 * For You only. The ranking comes from the shared cached route.
 * A signed-in viewer then keeps the post ids their own client can read.
 * The last successful payload is reused for the session, including when
 * this unmounts on Following and mounts again on For You.
 */
export function TrendingNow() {
  const { ready, blockedIds, mutedIds, user } = useSocial();
  const viewerId = user?.id ?? null;
  const [items, setItems] = useState<TrendingItem[] | null>(() => trendingPublicSession());
  const [visible, setVisible] = useState<VisiblePosts | null>(null);
  // A request that failed is not an answer: it is drawn as empty but not remembered.
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (trendingPublicSession() !== null) return;
    let cancelled = false;
    // The same request Home started while the timeline was loading, if it did.
    loadTrendingPublic("/api/trending-now").then(
      (next) => {
        if (!cancelled) setItems(next);
      },
      () => {
        if (cancelled) return;
        setFailed(true);
        setItems([]);
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!viewerId || !items || items.length === 0) return;
    if (trendingVisibleSession(viewerId)) return;
    let cancelled = false;
    const postIds = items.map((item) => item.id);
    void (async () => {
      try {
        const supabase = await loadSupabaseBrowser();
        let ids = postIds;
        if (supabase) {
          const { data, error } = await supabase.from("posts").select("id").in("id", postIds);
          if (error) throw new Error(error.message);
          const allowed = new Set(postIds);
          ids = [];
          for (const row of data ?? []) {
            if (allowed.has(row.id)) ids.push(row.id);
          }
        } else {
          await Promise.resolve();
        }
        if (cancelled) return;
        rememberTrendingVisible(viewerId, ids);
        setVisible({ viewerId, ids });
      } catch {
        if (cancelled) return;
        setVisible({ viewerId, ids: [] });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [viewerId, items]);

  const sessionIds = viewerId ? trendingVisibleSession(viewerId) : null;
  const resolvedIds = !viewerId ? null : (sessionIds ?? (visible?.viewerId === viewerId ? visible.ids : null));
  const waiting = !ready || items === null || (viewerId != null && items.length > 0 && resolvedIds === null);
  const shown = waiting
    ? []
    : filterTrendingForViewer(items, {
        blockedIds,
        mutedIds,
        visibleIds: viewerId ? new Set(resolvedIds ?? []) : null,
      });
  const drawn = shown.length > 0;

  // This device remembers whether the rail drew, so the next load holds
  // space for it only when there was something to show.
  useEffect(() => {
    if (!waiting && !failed) rememberTrendingOutcome(drawn);
  }, [waiting, failed, drawn]);

  if (waiting) return <TrendingNowSkeleton />;
  if (!drawn) return null;
  return <TrendingNowStrip items={shown} />;
}
