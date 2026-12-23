import type { Metadata } from "next";
import { FaceOffView } from "@/components/face-off/face-off-view";
import { parseFaceOffTab } from "@/lib/face-off/game";
import { readFaceOffDay } from "@/lib/face-off/server";
import { getAuthUserId } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Face-off",
  description: "Five card match-ups a day. Pick the one you'd rather own, then see how other collectors voted.",
};

/** Two public cards, one pick. ?tab=leaderboard and ?tab=cards open the other two. */
export default async function FaceOffPage({ searchParams }: { searchParams: Promise<{ tab?: string | string[] }> }) {
  const [{ tab }, viewerId] = await Promise.all([searchParams, getAuthUserId().catch(() => null)]);
  const day = await readFaceOffDay(viewerId).catch((error: unknown) => {
    console.warn("[face-off]", error instanceof Error ? error.message : "read failed");
    return null;
  });
  return <FaceOffView initial={day} initialTab={parseFaceOffTab(tab)} />;
}
