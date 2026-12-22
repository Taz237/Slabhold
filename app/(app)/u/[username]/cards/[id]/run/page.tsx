import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CardRunView } from "@/components/card-page/card-run-view";
import { loadRunForViewer } from "@/lib/cards/load-run";
import { runHeadline } from "@/lib/cards/print-run-copy";
import { runHref } from "@/lib/cards/run-link";
import { requirePublicCard } from "@/lib/social/require-record";
import { cardOgImagePath } from "@/lib/social/link-preview";

type Props = { params: Promise<{ username: string; id: string }> };

/** Read on every request, so a card made private leaves the run at once. */
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { username, id } = await params;
  const run = await loadRunForViewer(id);
  if (!run || run === "error") return { title: "Slabhold", robots: "noindex, nofollow" };
  const title = `${run.title} /${run.run}: ${runHeadline(run.found, run.run, run.copies.length)}`;
  const images = [cardOgImagePath(id, null, username)];
  return {
    title: `${title} · Slabhold`,
    description: run.detail,
    alternates: { canonical: runHref(run.username, id) },
    // One page per copy says the same thing, so search engines keep to the card pages.
    robots: "noindex, follow",
    openGraph: { title, description: run.detail, siteName: "Slabhold", images },
    twitter: { card: "summary_large_image", title, description: run.detail, images },
  };
}

export default async function CardRunPage({ params }: Props) {
  const { username, id } = await params;
  const [run] = await Promise.all([loadRunForViewer(id), requirePublicCard(username, id)]);
  if (run === "error") throw new Error("Couldn't load this run");
  if (!run) notFound();
  return <CardRunView run={run} />;
}
