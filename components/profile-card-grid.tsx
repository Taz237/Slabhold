"use client";

import { useEffect, useRef } from "react";
import { CardTile } from "@/components/card-tile";
import { OpenToOffersBadge } from "@/components/open-to-offers";
import { GRID_CLASS, slabRows, tileAccessibleName, tileKind } from "@/lib/collection/grid";
import { heldHeight, watchTiles } from "@/lib/ui/tile-heights";
import type { PublicCard } from "@/lib/social/types";
import { userHref } from "@/lib/social/user-href";
import { resolvePriceRead, tileNameWithSales, tilePriceName, tilePriceText, tileSalesText } from "@/lib/value/price-fallback";
import type { CardValueResult } from "@/lib/value/types";

/** Profile Cards tab: the Collection slab tiles, linking to the profile card page. */
export function ProfileCardGrid({
  cards,
  username,
  values,
}: {
  cards: readonly PublicCard[];
  username: string;
  values: Map<string, CardValueResult>;
}) {
  const kinds = cards.map(tileKind);
  // Off screen, a tile skips its layout and paint and holds its height (globals.css).
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => (list.current ? watchTiles(list.current) : undefined), [cards]);
  return (
    <ul ref={list} className={`${GRID_CLASS} art-grid profile-cards`}>
      {cards.map((card, index) => {
        const stored = values.get(card.id);
        const priceInput = {
          value: stored,
          createdAt: card.createdAt ?? null,
          card,
        };
        const priceRead = resolvePriceRead(priceInput);
        const priceText = tilePriceText(priceRead, true);
        // "5 sales" under the price, from the same sales (fix 10).
        const salesLine = tileSalesText(priceInput, priceRead);
        return (
          <CardTile
            key={card.id}
            card={card}
            href={`${userHref(username)}/cards/${encodeURIComponent(card.id)}`}
            index={index}
            slabRow={slabRows(kinds, index)}
            style={heldHeight(card.id)}
            ariaLabel={tileAccessibleName(card, tileNameWithSales(tilePriceName(priceRead, true), priceRead, salesLine))}
            priceLabel={priceText}
            salesLine={salesLine}
            badge={card.openToOffers === true ? <OpenToOffersBadge className="mb-1" /> : null}
          />
        );
      })}
    </ul>
  );
}
