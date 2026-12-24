"use client";

import { useEffect, useState } from "react";
import { Dashboard } from "@/components/dashboard";
import { useSocial } from "@/components/social-provider";
import { SeededViewer } from "@/components/viewer-seed";
import type { CollectionSeed } from "@/lib/collection/viewer-seed";
import type { LeaderboardMinimums } from "@/lib/leaderboard/eligibility";

/** Full page loads whose server read is already on screen once. */
const drawnLoads = new Set<string>();

/**
 * Collection drawn from the server's read on a full page load, once. The
 * router can hand this same page back minutes later (Back, or a tab tap),
 * when someone else may be signed in. So a second open, or another account,
 * never draws the server's read: it opens like any visit from inside the app.
 */
export function SeededCollection({
  load,
  seed,
  minimums,
  accountCreatedAt,
}: {
  /** Names this one page load. */
  load: string;
  seed: CollectionSeed | null;
  minimums: LeaderboardMinimums;
  accountCreatedAt: string | null;
}) {
  const { ready, user } = useSocial();
  const [first] = useState(() => !drawnLoads.has(load) && (!ready || !seed || user?.id === seed.viewer.id));
  useEffect(() => void drawnLoads.add(load), [load]);
  const shown = first ? seed : null;
  return (
    <SeededViewer seed={shown}>
      <Dashboard seed={shown} minimums={minimums} accountCreatedAt={first ? accountCreatedAt : undefined} inApp={!first} />
    </SeededViewer>
  );
}
