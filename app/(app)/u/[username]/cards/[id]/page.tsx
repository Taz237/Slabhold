import type { Metadata } from "next";
import { PublicCardView } from "@/components/public-card-view";
import { PriceMemory } from "@/components/rolling-price";
import { getPublicCardComps } from "@/lib/comps/public";
import { cardSeoMeta } from "@/lib/seo/card-meta";
import { cardOgImagePath, previewMetadata, withCardOgImage } from "@/lib/social/link-preview";
import { loadPublicCardPreview } from "@/lib/social/link-preview-load";
import { requirePublicCard } from "@/lib/social/require-record";

type Props = { params: Promise<{ username: string; id: string }> };

/**
 * ISR: rendered on first hit, then served from the CDN. Every read here is
 * cookie-free and public: the public_cards row and the owner's public
 * profile, so the card paints before the social snapshot. Signed-in parts
 * (own card, message owner, blocked/muted) come from the client social
 * store in PublicCardView.
 * A card made private 404s at once through proxy.ts, which checks
 * public_cards on every request, and this page refreshes within 5 minutes
 * or on a `card:${id}` or `card-visibility:${id}` revalidate.
 */
export const revalidate = 300;
export const dynamicParams = true;

export function generateStaticParams(): { username: string; id: string }[] {
  return [];
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { username, id } = await params;
  const preview = await loadPublicCardPreview(id);
  const meta = withCardOgImage(
    previewMetadata(preview),
    cardOgImagePath(id, preview.updatedAt, username),
  );
  // Search title and description. A private card has no seoName, so it
  // keeps the generic copy and its sales are never read.
  if (!preview.seoName) return meta;
  const comps = await getPublicCardComps(id);
  const seo = cardSeoMeta({ name: preview.seoName, latestSale: comps.sales[0] ?? null });
  return seo ? { ...meta, ...seo } : meta;
}

export default async function PublicCardPage({ params }: Props) {
  const { username, id } = await params;
  // The 404 check and the comps read run together. Comps gate on
  // public_cards on their own, and a 404 throws before anything renders.
  // Owners and hunters are off for now, so the page skips the people query.
  const [{ card, owner }, publicComps] = await Promise.all([
    requirePublicCard(username, id),
    getPublicCardComps(id),
  ]);
  return (
    <PriceMemory key={id}>
      <PublicCardView
        username={username}
        id={id}
        publicComps={publicComps}
        initialCard={card}
        initialOwner={owner}
      />
    </PriceMemory>
  );
}
