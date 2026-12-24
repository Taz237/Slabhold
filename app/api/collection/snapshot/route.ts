import { after } from "next/server";
import { upsertTodaysCollectionSnapshot } from "@/lib/collection/totals";
import { runOncePerUser } from "@/lib/leaderboard/snapshot-limit";
import { crossSiteRejection } from "@/lib/push/origin";
import { getAuthUserId } from "@/lib/supabase/server";

export const runtime = "nodejs";

/**
 * Collection was opened from inside the app: save the signed-in viewer's
 * total for today, after the response. The page used to do this as it
 * rendered; it is fetched before the tap now, so the open says so itself.
 * Cached card_values only, never Trawl.
 */
export async function POST(request: Request) {
  const rejected = crossSiteRejection(request);
  if (rejected) return rejected;
  const userId = await getAuthUserId();
  if (!userId) return new Response(null, { status: 401 });
  after(() =>
    // Its own window: the save made just before a delete or a sale never stands in for this one.
    runOncePerUser(`open:${userId}`, async () => {
      await upsertTodaysCollectionSnapshot(userId);
    }).catch((err) => {
      console.warn("[collection_snapshots]", err instanceof Error ? err.message : err);
    }),
  );
  return new Response(null, { status: 204 });
}
