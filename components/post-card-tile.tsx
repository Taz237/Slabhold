"use client";

import { useState } from "react";
import { CardTile } from "@/components/card-tile";
import { EbaySoldLink } from "@/components/ebay-sold-link";
import { tidyName } from "@/lib/cards/tidy-name";
import { EAGER_TILES, tileAccessibleName, tilePriceSlot, yearSetLine } from "@/lib/collection/grid";
import type { PublicCard } from "@/lib/social/types";
import { userHref } from "@/lib/social/user-href";

/** Your own card opens its card page. Anyone else's opens their profile card. */
export function postCardHref({
  cardId,
  username,
  owned,
}: {
  cardId: string;
  username: string;
  owned: boolean;
}): string {
  return owned ? `/cards/${cardId}` : `${userHref(username)}/cards/${encodeURIComponent(cardId)}`;
}

/** Centered at 68% with a cap, so the card reads without taking over the feed. */
const POST_TILE_FRAME = "isolate mx-auto mt-3 w-[68%] max-w-[300px] big:w-full";

/** "$874 · Oct 31" is a price and the day it sold. Everything else is one piece. */
export function splitTilePrice(text: string): { price: string; day: string | null } {
  const dated = /^(\$[\d,.]+) · (.+)$/.exec(text);
  return dated ? { price: dated[1], day: dated[2] } : { price: text, day: null };
}

/**
 * The card's label on a post: name, year and set, then the price in its own
 * strip. Purple marks a real price and nothing else on the plate. The strip
 * is as tall while the price loads, so the post never jumps.
 */
function PostCaption({
  card,
  priceLabel,
  pending,
  salesLine,
}: {
  card: PublicCard;
  priceLabel: string | null;
  pending: boolean;
  salesLine?: string | null;
}) {
  const slot = tilePriceSlot(priceLabel);
  const priced = !pending && !slot.muted && slot.text.includes("$");
  const { price, day } = splitTilePrice(slot.text);
  const sales = [salesLine, day].filter(Boolean).join(" · ");
  return (
    <div
      data-post-caption=""
      className="relative mt-2 overflow-hidden rounded-xl border border-zinc-200 bg-white dark:border-white/10 dark:bg-zinc-900"
    >
      <div className="px-2.5 pt-2.5 pb-3">
        <div className="flex min-w-0 items-start gap-2">
          <p className="line-clamp-2 min-w-0 flex-1 text-17 leading-[1.375rem] font-semibold break-words">
            {tidyName(card.playerName)}
          </p>
          {card.isRookie ? (
            <span className="mt-0.5 shrink-0 rounded bg-zinc-100 px-1 text-12 leading-[1.125rem] font-medium text-zinc-600 dark:bg-white/10 dark:text-zinc-300">
              RC
            </span>
          ) : null}
        </div>
        <p className="mt-0.5 line-clamp-2 text-13 leading-[1.125rem] break-words text-zinc-500 dark:text-zinc-400">
          {yearSetLine(card)}
        </p>
      </div>
      <div
        data-price-strip={priced ? "price" : "none"}
        className={`flex min-h-11 flex-wrap items-center justify-between gap-x-2 border-t px-2.5 py-2 ${
          priced
            ? "border-violet-600/15 bg-violet-600/[0.08] dark:border-violet-400/20 dark:bg-violet-600/20"
            : "border-zinc-200 dark:border-white/10"
        }`}
      >
        {pending ? (
          <span className="skeleton-shimmer h-5 w-20 rounded" aria-hidden />
        ) : priced ? (
          <p
            data-price=""
            className="text-xl leading-7 font-semibold text-violet-700 tabular-nums dark:text-violet-300"
          >
            {price}
          </p>
        ) : (
          <p data-no-value="" className="text-13 leading-5 text-zinc-500 dark:text-zinc-400">
            {slot.text}
          </p>
        )}
        {priced && sales ? (
          <p data-tile-sales="" className="text-12 leading-4 text-zinc-600 tabular-nums dark:text-zinc-300">
            {sales}
          </p>
        ) : null}
      </div>
    </div>
  );
}

/** The sold link's line. One fixed height, link or not: 16px of text and 2px above. */
const SOLD_LINE = "min-h-[18px] px-3.5 pt-0.5 text-xs text-zinc-500";

/** The card on a post: a Collection slab tile, centered, so it doesn't take over the feed. */
export function PostCardTile({
  card,
  href,
  priceText,
  priceName,
  salesLine,
  soldHref,
  eager = false,
}: {
  card: PublicCard;
  href: string;
  /** "…" while the value loads. */
  priceText: string | null;
  /** The price in full, for the accessible name, when the tile shows a short form. */
  priceName?: string | null;
  /** "5 sales" under the price (fix 10). Left out, no line. */
  salesLine?: string | null;
  soldHref: string | null;
  /** On the first screen: drawn from the server HTML and fetched at once. */
  eager?: boolean;
}) {
  const pending = priceText === "…";
  const label = pending ? null : priceText;
  // A tile that had to wait for its price keeps the sold link's line from then
  // on, link or not, so the answer never moves the post under it. A tile whose
  // price was there from the start has no such line.
  const [waited, setWaited] = useState(pending);
  if (pending && !waited) setWaited(true);
  return (
    <CardTile
      as="div"
      card={card}
      href={href}
      // Feed tiles load lazily, except a first-screen one.
      index={eager ? 0 : EAGER_TILES}
      prefetch={false}
      sizes="300px"
      // A raw card fits its photo, with no empty band above it. A slab photo
      // that holds the real case and label is shown whole.
      artFit="hug"
      caption={<PostCaption card={card} priceLabel={label} pending={pending} salesLine={salesLine} />}
      ariaLabel={tileAccessibleName(card, pending ? null : (priceName ?? label))}
      priceLabel={null}
      className={POST_TILE_FRAME}
    >
      {soldHref ? (
        <p data-sold-line="link" className={SOLD_LINE}>
          <EbaySoldLink href={soldHref} />
        </p>
      ) : waited ? (
        <p data-sold-line="held" className={SOLD_LINE} aria-hidden="true" />
      ) : null}
    </CardTile>
  );
}
