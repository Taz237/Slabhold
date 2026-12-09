import type { Metadata } from "next";
import { CatalogFeed } from "@/components/catalog-feed";
import { focusFirst, parseCardFocus } from "@/lib/catalog-feed/card-link";
import { readFeedCard, readFeedPage } from "@/lib/catalog-feed/load";
import { mixFeed, EMPTY_TASTE, parseFeedFilters, type FeedPage } from "@/lib/catalog-feed/feed";
import { CATALOG_TITLE } from "@/lib/public-catalog/query";
import { getAuthUserId } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

type SearchValue = string | string[] | undefined;

export const metadata: Metadata = {
  title: CATALOG_TITLE,
  description: "Every public card on Slabhold, one at a time. Swipe through new pickups and popular cards.",
};

/**
 * The Slabhold Catalog: every public card, never a private one, one per
 * screen. ?tab= and ?sport= keep the view shareable. Following needs the
 * viewer, so only that tab reads who is looking. ?card= (from a card
 * notification) puts that card first when it is public, and ?comment= opens
 * its comments at that comment.
 */
export default async function CatalogPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: SearchValue; sport?: SearchValue; card?: SearchValue; comment?: SearchValue }>;
}) {
  const params = await searchParams;
  const filters = parseFeedFilters(params);
  const asked = parseCardFocus(params);
  const viewerId = filters.tab === "following" ? await getAuthUserId().catch(() => null) : null;
  const [page, focused] = await Promise.all([
    readFeedPage(filters, 0, viewerId).catch((): FeedPage => ({ cards: [], nextOffset: null })),
    asked ? readFeedCard(asked.cardId).catch(() => null) : null,
  ]);
  const mixed = filters.tab === "for-you" ? mixFeed(page.cards, EMPTY_TASTE, new Set()) : page.cards;
  const initial = { ...page, cards: focusFirst(mixed, focused) };
  const focus = asked ? { ...asked, found: Boolean(focused) } : undefined;
  return <CatalogFeed initial={initial} initialFilters={filters} focus={focus} />;
}
