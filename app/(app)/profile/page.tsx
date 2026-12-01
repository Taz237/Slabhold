import type { Metadata } from "next";
import { Suspense } from "react";
import { ProfileView } from "@/components/profile-view";
import { ProfileSkeleton } from "@/components/status";
import { previewMetadata } from "@/lib/social/link-preview";
import { loadOwnProfilePreview } from "@/lib/social/link-preview-load";
import { loadInvitedCount } from "@/lib/invites/profile-count";
import { loadProfileCardCount } from "@/lib/social/profile-card-count";
import { getAuthUserId } from "@/lib/supabase/server";

export async function generateMetadata(): Promise<Metadata> {
  return previewMetadata(await loadOwnProfilePreview());
}

export default async function ProfilePage() {
  const viewerId = await getAuthUserId();
  // Badges are still earned, but the profile no longer shows them, so it no longer reads them.
  // The invited count is one number, read on the server: clients can't count someone else's invites.
  const [cardCount, invited] = await Promise.all([
    loadProfileCardCount({ own: true }, viewerId),
    loadInvitedCount({ userId: viewerId }, viewerId),
  ]);
  return (
    <Suspense fallback={<ProfileSkeleton />}>
      <ProfileView cardCount={cardCount} invited={invited} />
    </Suspense>
  );
}
