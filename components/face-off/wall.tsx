"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { FOCUS, SECONDARY } from "@/components/face-off/stage";
import { useSocial } from "@/components/social-provider";
import { FEED_API, feedCardLabel, feedSearch, type FeedCard, type FeedFilters, type FeedPage } from "@/lib/catalog-feed/feed";
import { CATALOG_PATH, CATALOG_SPORTS } from "@/lib/public-catalog/query";

/** Everyone's public cards on one wall, newest first. A tap opens the swipe view at that card. */
export function Wall() {
  const { blockedIds } = useSocial();
  const [sport, setSport] = useState<FeedFilters["sport"]>(null);
  const [cards, setCards] = useState<FeedCard[]>([]);
  const [next, setNext] = useState<number | null>(0);
  const [status, setStatus] = useState<"idle" | "loading" | "error">("idle");
  const busy = useRef(false);
  const turn = useRef(0);
  const end = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    if (busy.current || next == null) return;
    busy.current = true;
    const mine = turn.current;
    setStatus("loading");
    try {
      const response = await fetch(`${FEED_API}${feedSearch({ tab: "for-you", sport }, next)}`, { credentials: "omit" });
      if (!response.ok) throw new Error("wall");
      const page = (await response.json()) as FeedPage;
      if (mine !== turn.current) return;
      setCards((list) => {
        const have = new Set(list.map((card) => card.id));
        return [...list, ...page.cards.filter((card) => card.imageUrl && !have.has(card.id))];
      });
      setNext(page.nextOffset);
      setStatus("idle");
    } catch {
      if (mine === turn.current) setStatus("error");
    } finally {
      if (mine === turn.current) busy.current = false;
    }
  }, [next, sport]);

  // The next page loads as the end of the wall comes near.
  useEffect(() => {
    const node = end.current;
    if (!node || next == null || status !== "idle") return;
    if (typeof IntersectionObserver === "undefined") {
      if (next === 0) queueMicrotask(() => void load());
      return;
    }
    const observer = new IntersectionObserver((entries) => entries.some((entry) => entry.isIntersecting) && void load(), { rootMargin: "800px" });
    observer.observe(node);
    return () => observer.disconnect();
  }, [load, next, status]);

  function show(value: FeedFilters["sport"]) {
    if (value === sport) return;
    turn.current += 1;
    busy.current = false;
    setSport(value);
    setCards([]);
    setNext(0);
    setStatus("idle");
  }

  const waiting = next != null && status !== "error";
  return (
    <div>
      <div role="group" aria-label="Sport" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {[{ value: null, label: "All" }, ...CATALOG_SPORTS.map((item) => ({ value: item.id, label: item.label }))].map((item) => (
          <button
            key={item.label}
            type="button"
            aria-pressed={sport === item.value}
            onClick={() => show(item.value)}
            className={`min-h-11 shrink-0 rounded-full px-4 text-sm font-medium ${FOCUS} ${
              sport === item.value ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950" : "bg-zinc-200/70 dark:bg-white/[0.08]"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>
      <ul aria-label="Public cards" aria-busy={status === "loading" || undefined} className="grid grid-cols-3 gap-1.5 sm:grid-cols-4 lg:grid-cols-6">
        {cards.filter((card) => !(blockedIds ?? []).includes(card.owner.id)).map((card) => (
          <li key={card.id}>
            <Link href={`${CATALOG_PATH}?card=${encodeURIComponent(card.id)}`} prefetch={false} aria-label={feedCardLabel(card)} className={`tap block overflow-hidden rounded-md bg-zinc-200 dark:bg-zinc-800 ${FOCUS}`}>
              {/* eslint-disable-next-line @next/next/no-img-element -- collectors' photos are already hosted and sized */}
              <img src={card.imageUrl!} alt="" loading="lazy" decoding="async" className="aspect-[5/7] w-full object-contain" onError={(event) => (event.currentTarget.style.visibility = "hidden")} />
            </Link>
          </li>
        ))}
        {waiting ? Array.from({ length: cards.length ? 3 : 12 }, (_, index) => <li key={`wait-${index}`} aria-hidden className="skeleton-shimmer aspect-[5/7] rounded-md" />) : null}
      </ul>
      <div ref={end} aria-hidden className="h-px" />
      {status === "error" ? (
        <div className="py-8 text-center">
          <p className="text-15 font-semibold">Couldn&apos;t load cards</p>
          <button type="button" onClick={() => void load()} className={`${SECONDARY} mt-4`}>
            Try again
          </button>
        </div>
      ) : null}
      {next == null ? (
        <p className="py-8 text-center text-13 text-zinc-600 dark:text-zinc-400">{cards.length ? "That's every public card" : "No public cards here yet"}</p>
      ) : null}
    </div>
  );
}
