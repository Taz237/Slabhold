import { Suspense } from "react";
import { after } from "next/server";
import { Dashboard } from "@/components/dashboard";
import { SeededViewer } from "@/components/viewer-seed";
import { loadCollectionSeed } from "@/lib/collection/load-viewer-seed";
import { upsertTodaysCollectionSnapshot } from "@/lib/collection/totals";
import { leaderboardMinimums } from "@/lib/leaderboard/eligibility";
import { isRouterRequest } from "@/lib/supabase/router-request";
import { requestViewer } from "@/lib/supabase/request-viewer";
import { getAuthUser } from "@/lib/supabase/server";

function saveTodaysSnapshot(userId: string | null) {
  if (!userId) return;
  // Return the promise, so the write is kept alive after the response.
  after(() =>
    upsertTodaysCollectionSnapshot(userId).catch((err) => {
      console.warn(
        "[collection_snapshots]",
        err instanceof Error ? err.message : err,
      );
    }),
  );
}

/**
 * A full page load streams the viewer's collection and the chart's history,
 * read per request and never cached. Prices load in the browser right after,
 * so the screen never waits on them. A visit from inside the app already has
 * the collection in the browser: that page is the same for everyone and
 * writes nothing, because it is fetched before the tap (lib/ui/warm-tabs.ts).
 */
export default async function CollectionPage() {
  if (await isRouterRequest()) return <Dashboard minimums={leaderboardMinimums()} inApp />;
  return (
    <Suspense fallback={<Dashboard />}>
      <SeededCollection />
    </Suspense>
  );
}

async function SeededCollection() {
  const viewer = await requestViewer();
  const account = viewer ? { id: viewer.id, createdAt: viewer.createdAt ?? null } : await getAuthUser();
  saveTodaysSnapshot(account?.id ?? null);
  const seed = viewer ? await loadCollectionSeed(viewer) : null;
  return (
    <SeededViewer seed={seed}>
      <Dashboard
        seed={seed}
        minimums={leaderboardMinimums()}
        accountCreatedAt={account?.createdAt ?? null}
      />
    </SeededViewer>
  );
}
