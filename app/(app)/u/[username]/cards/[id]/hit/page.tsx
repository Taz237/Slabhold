import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ClaimHit } from "@/components/hits/claim-hit";
import { hitShareText } from "@/lib/hits/claim";
import { loadHitCard } from "@/lib/hits/load-hit";
import { cardOgImagePath } from "@/lib/social/link-preview";
import { requirePublicCard } from "@/lib/social/require-record";

type Props = { params: Promise<{ username: string; id: string }> };

/** Read on every request, so a card made private closes its link at once. */
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { username, id } = await params;
  const card = await loadHitCard(id).catch(() => null);
  if (!card) return { title: "Slabhold", robots: "noindex, nofollow" };
  const title = hitShareText(card);
  const images = [cardOgImagePath(id, null, username)];
  return {
    title: "Claim your hit · Slabhold",
    robots: "noindex, nofollow",
    openGraph: { title, siteName: "Slabhold", images },
    twitter: { card: "summary_large_image", title, images },
  };
}

export default async function HitPage({ params }: Props) {
  const { username, id } = await params;
  const [{ owner }, card] = await Promise.all([requirePublicCard(username, id), loadHitCard(id)]);
  if (!card || !owner || owner.id !== card.ownerId) notFound();
  return <ClaimHit card={card} owner={{ username: owner.username, displayName: owner.displayName }} />;
}
