"use client";

import { CardTile } from "@/components/card-tile";
import { EbaySoldLink } from "@/components/ebay-sold-link";
import { OpenToOffersBadge } from "@/components/open-to-offers";
import { GRID_CLASS, slabRows, tileAccessibleName, tileKind } from "@/lib/collection/grid";
import type { PublicCard } from "@/lib/social/types";
import { userHref } from "@/lib/social/user-href";
import { ebaySoldSearchUrlForCard } from "@/lib/value/ebay-sold";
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
  return (
    <ul className={`${GRID_CLASS} art-grid`}>
      {cards.map((card, index) => {
        const stored = values.get(card.id);
        const ebayHref = ebaySoldSearchUrlForCard(card);
        const priceInput = {
          value: stored,
          createdAt: card.createdAt ?? null,
          ebayHref,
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
            ariaLabel={tileAccessibleName(card, tileNameWithSales(tilePriceName(priceRead, true), priceRead, salesLine))}
            priceLabel={priceText}
            salesLine={salesLine}
            badge={card.openToOffers === true ? <OpenToOffersBadge className="mb-1" /> : null}
          >
            {priceRead.showEbaySold && ebayHref ? (
              <p className="px-1.5 pt-0.5 text-xs text-zinc-500">
                <EbaySoldLink href={ebayHref} />
              </p>
            ) : null}
          </CardTile>
        );
      })}
    </ul>
  );
}
