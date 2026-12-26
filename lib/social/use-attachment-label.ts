"use client";

import { useSocial } from "@/components/social-provider";
import { attachmentValueLabel } from "@/lib/social/post-card-value";
import type { PublicCard } from "@/lib/social/types";
import { usePublicCards } from "@/lib/social/use-public-cards";
import { ebaySoldSearchUrlForCard } from "@/lib/value/ebay-sold";
import {
  feedChipPrice,
  resolvePriceRead,
  tileNameWithSales,
  tilePriceName,
  tilePriceText,
  tileSalesText,
  type PriceRead,
} from "@/lib/value/price-fallback";
import { cardValueHasAmount } from "@/lib/value/format";
import { salesCountLabel } from "@/lib/value/sale-span";
import type { CardValueResult } from "@/lib/value/types";

/**
 * A just-added card with no value yet reads "Value updating", which needs the
 * card's created_at. Post snapshots don't carry it, so read that one public
 * card, and only when the value has no amount to show.
 */
function useCardAge(card: PublicCard | null | undefined, value: CardValueResult | null, known: boolean) {
  const wantsAge = Boolean(card && known && !card.createdAt && !cardValueHasAmount(value));
  usePublicCards(wantsAge && card ? { ids: [card.id] } : null);
}

export function useAttachmentLabel(
  card: PublicCard | null | undefined,
  extra?: {
    values?: Map<string, CardValueResult>;
    loading?: boolean;
  },
): string | null {
  const { postCardValues, postCardValuesLoading, publicCards } = useSocial();
  const value = card ? (extra?.values?.get(card.id) ?? postCardValues.get(card.id) ?? null) : null;
  const known = Boolean(card && (extra?.values?.has(card.id) || postCardValues.has(card.id)));
  useCardAge(card, value, known);
  if (!card) return null;

  const loading = !known && Boolean(extra?.loading || postCardValuesLoading);
  if (loading) return "…";

  const createdAt = card.createdAt ?? publicCards.find((item) => item.id === card.id)?.createdAt;
  return attachmentValueLabel(value, { createdAt });
}

/**
 * "5 sales" beside a pickup's value (fix 10): the stored count behind the
 * dollar useAttachmentLabel shows. Empty while loading or with no amount.
 */
export function useAttachmentSales(
  card: PublicCard | null | undefined,
  extra?: {
    values?: Map<string, CardValueResult>;
    loading?: boolean;
  },
): string {
  const { postCardValues } = useSocial();
  const value = card ? (extra?.values?.get(card.id) ?? postCardValues.get(card.id) ?? null) : null;
  return cardValueHasAmount(value) ? salesCountLabel(value.nSales) : "";
}

/**
 * Estimate or a labeled fallback for a feed card chip. Loading is "…".
 * `text` is the tile's short form ("$38 · Dec 2"); `name` is the full wording to read aloud.
 */
export function useAttachedChip(
  card: PublicCard | null | undefined,
  extra?: {
    values?: Map<string, CardValueResult>;
    loading?: boolean;
  },
): { text: string | null; name: string | null; soldHref: string | null; sales: string; none: boolean } {
  const { postCardValues, postCardValuesLoading, publicCards } = useSocial();
  const value = card ? (extra?.values?.get(card.id) ?? postCardValues.get(card.id) ?? null) : null;
  const known = Boolean(card && (extra?.values?.has(card.id) || postCardValues.has(card.id)));
  useCardAge(card, value, known);
  if (!card) return { text: null, name: null, soldHref: null, sales: "", none: false };

  const loading = !known && Boolean(extra?.loading || postCardValuesLoading);
  if (loading) return { text: "…", name: null, soldHref: null, sales: "", none: false };

  const createdAt = card.createdAt ?? publicCards.find((item) => item.id === card.id)?.createdAt;
  const ebayHref = ebaySoldSearchUrlForCard(card);
  const input = { value, createdAt, ebayHref, card };
  const read: PriceRead = resolvePriceRead(input);
  const chip = feedChipPrice(read);
  // "5 sales": how many sales the price stands on (fix 10).
  const sales = tileSalesText(input, read);
  return {
    text: tilePriceText(read),
    name: tileNameWithSales(tilePriceName(read), read, sales),
    soldHref: chip.showEbaySold ? ebayHref : null,
    sales,
    /** No sales of its own: a post leaves the price out. */
    none: read.kind === "none",
  };
}
