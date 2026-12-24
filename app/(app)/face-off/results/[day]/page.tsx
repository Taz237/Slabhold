import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { FaceOffResults } from "@/components/face-off/results-view";
import { FACE_OFF_PATH } from "@/lib/face-off/game";
import { monthDay, parseDay, resultsImagePath, resultsPath } from "@/lib/face-off/results";
import { readFaceOffResults } from "@/lib/face-off/server";
import { getAuthUserId } from "@/lib/supabase/server";

type Props = { params: Promise<{ day: string }> };

/** Read on every request, so a card made private leaves the results at once. */
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const day = parseDay((await params).day);
  if (!day) return { title: "Slabhold", robots: "noindex, nofollow" };
  const title = `Face-off results, ${monthDay(day)}`;
  const description = "Which card would you rather own? See how collectors picked, then play today's five.";
  const images = [resultsImagePath(day)];
  return {
    title,
    description,
    alternates: { canonical: resultsPath(day) },
    robots: "noindex, follow",
    openGraph: { title, description, siteName: "Slabhold", images },
    twitter: { card: "summary_large_image", title, description, images },
  };
}

/** One finished day. A day still being played opens the game instead. */
export default async function FaceOffResultsPage({ params }: Props) {
  const day = parseDay((await params).day);
  if (!day) notFound();
  const viewerId = await getAuthUserId().catch(() => null);
  const results = await readFaceOffResults(viewerId, day);
  if (!results) redirect(FACE_OFF_PATH);
  return <FaceOffResults results={results} />;
}
