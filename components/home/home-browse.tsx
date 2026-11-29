"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ChevronRight, Trophy } from "lucide-react";
import { FEED_API, type FeedCard, type FeedPage } from "@/lib/catalog-feed/feed";
import { CATALOG_PATH } from "@/lib/public-catalog/query";

export const HOME_BROWSE_COPY = {
  heading: "New in the Catalog",
  seeAll: "See all",
  leaderboard: "See what collectors are adding",
} as const;

/** Cards in the row. One public page of the Catalog, the same read the Catalog makes. */
export const HOME_BROWSE_LIMIT = 8;

type Load = { status: "loading" } | { status: "ready"; cards: FeedCard[] } | { status: "failed" };

/**
 * For an account with no cards yet: something to look at right away. A row
 * of public cards from the Catalog and a line to the leaderboard. No prompt.
 * The read is the Catalog's own edge-cached page: no prices are fetched.
 */
export function HomeBrowse() {
  const [load, setLoad] = useState<Load>({ status: "loading" });

  useEffect(() => {
    const controller = new AbortController();
    fetch(FEED_API, { signal: controller.signal, credentials: "omit" })
      .then((response) => (response.ok ? (response.json() as Promise<FeedPage>) : Promise.reject(new Error("feed"))))
      .then((page) => setLoad({ status: "ready", cards: (page.cards ?? []).slice(0, HOME_BROWSE_LIMIT) }))
      .catch(() => {
        if (!controller.signal.aborted) setLoad({ status: "failed" });
      });
    return () => controller.abort();
  }, []);

  const cards = load.status === "ready" ? load.cards : [];
  const showRow = load.status === "loading" || cards.length > 0;

  return (
    <section data-slot="home-browse" aria-label="Browse cards" className="border-b border-zinc-200 py-4 dark:border-white/10">
      {showRow ? (
        <>
          <div className="flex items-center justify-between px-4">
            <h2 className="text-15 font-semibold tracking-tight">{HOME_BROWSE_COPY.heading}</h2>
            <Link
              href={CATALOG_PATH}
              className="-mr-2 inline-flex min-h-11 items-center rounded-full px-2 text-sm font-medium text-violet-700 hover:bg-violet-600/10 focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:outline-none dark:text-[#A78BFA]"
            >
              {HOME_BROWSE_COPY.seeAll}
            </Link>
          </div>
          <ul
            aria-busy={load.status === "loading" || undefined}
            className="mt-2 flex snap-x snap-mandatory gap-3 overflow-x-auto overscroll-x-contain px-4 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {load.status === "loading"
              ? [0, 1, 2, 3].map((key) => (
                  <li key={key} aria-hidden className="w-28 shrink-0">
                    <span className="skeleton-shimmer block aspect-[5/7] w-full rounded-xl" />
                    <span className="skeleton-shimmer mt-2 block h-4 w-20 rounded" />
                  </li>
                ))
              : cards.map((card) => <BrowseTile key={card.id} card={card} />)}
          </ul>
        </>
      ) : null}
      <Link
        href="/leaderboard"
        className={`${showRow ? "mt-3" : ""} mx-4 flex min-h-11 items-center gap-3 rounded-2xl px-1 text-15 font-medium hover:bg-zinc-100 focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:outline-none dark:hover:bg-white/[0.06]`}
      >
        <span aria-hidden className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-violet-600/10 text-violet-700 dark:text-[#A78BFA]">
          <Trophy className="h-4 w-4" />
        </span>
        <span className="min-w-0 flex-1">{HOME_BROWSE_COPY.leaderboard}</span>
        <ChevronRight aria-hidden className="h-5 w-5 shrink-0 text-zinc-400" />
      </Link>
    </section>
  );
}

function BrowseTile({ card }: { card: FeedCard }) {
  const [failed, setFailed] = useState(false);
  const label = [card.yearLabel, card.player].filter(Boolean).join(" ");
  return (
    <li className="w-28 shrink-0 snap-start">
      <Link
        href={card.href}
        aria-label={label || card.player}
        className="block rounded-xl focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--background)] focus-visible:outline-none"
      >
        <span className="relative block aspect-[5/7] w-full overflow-hidden rounded-xl bg-zinc-100 ring-1 ring-zinc-900/5 dark:bg-[#18181B] dark:ring-white/10">
          {card.imageUrl && !failed ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={card.imageUrl}
              alt=""
              loading="lazy"
              decoding="async"
              width={112}
              height={157}
              onError={() => setFailed(true)}
              className="absolute inset-0 h-full w-full object-cover"
            />
          ) : (
            // No photo: ink and the player's name, never a broken image (and never a card accent, which can be teal).
            <span className="absolute inset-0 flex items-end bg-[#18181B] p-2">
              <span className="line-clamp-3 text-sm leading-4 font-semibold text-white">{card.player}</span>
            </span>
          )}
        </span>
        <span aria-hidden className="mt-2 block truncate text-sm font-medium">{card.player}</span>
        <span aria-hidden className="block truncate font-mono text-11 text-zinc-500">
          {card.grade || card.yearLabel || card.setName}
        </span>
      </Link>
    </li>
  );
}
