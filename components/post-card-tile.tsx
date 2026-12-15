"use client";

import { useState } from "react";
import { CardTile } from "@/components/card-tile";
import { EbaySoldLink } from "@/components/ebay-sold-link";
import { EAGER_TILES, tileAccessibleName } from "@/lib/collection/grid";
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

/** The sold link's line. One fixed height, link or not: 16px of text and 2px above. */
const SOLD_LINE = "min-h-[18px] px-1.5 pt-0.5 text-xs text-zinc-500";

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
      // A step up from the grid's text, on posts only.
      density="post"
      ariaLabel={tileAccessibleName(card, pending ? null : (priceName ?? label))}
      priceLabel={label}
      pricePending={pending}
      salesLine={salesLine}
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
