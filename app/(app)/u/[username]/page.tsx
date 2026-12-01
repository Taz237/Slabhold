import type { Metadata } from "next";
import { Suspense } from "react";
import { ProfileView } from "@/components/profile-view";
import { ProfileSkeleton } from "@/components/status";
import { previewMetadata } from "@/lib/social/link-preview";
import { loadProfilePreview } from "@/lib/social/link-preview-load";
import { loadInvitedCount } from "@/lib/invites/profile-count";
import { loadProfileCardCount } from "@/lib/social/profile-card-count";
import { requireProfile } from "@/lib/social/require-record";
import { getAuthUserId } from "@/lib/supabase/server";

type Props = { params: Promise<{ username: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { username } = await params;
  return previewMetadata(await loadProfilePreview(username));
}

export default async function PublicProfilePage({ params }: Props) {
  const { username } = await params;
  // The profile check and the session check don't depend on each other.
  const [, viewerId] = await Promise.all([requireProfile(username), getAuthUserId()]);
  // Badges are still earned, but the profile no longer shows them, so it no longer reads them.
  // The invited count is one number, read on the server: clients can't count someone else's invites.
  // It is null unless that collector opted in to leaderboards, or the viewer is the owner.
  const [cardCount, invited] = await Promise.all([
    loadProfileCardCount({ username }, viewerId),
    loadInvitedCount({ username }, viewerId),
  ]);
  return (
    <Suspense fallback={<ProfileSkeleton />}>
      <ProfileView username={username} cardCount={cardCount} invited={invited} />
    </Suspense>
  );
}
