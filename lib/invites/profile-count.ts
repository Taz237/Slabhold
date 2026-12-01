import "server-only";

import { isReviewAccount, isTestAccount } from "@/lib/test-accounts";
import { normalizeUsername } from "@/lib/social/usernames";
import { createSupabaseAdmin } from "@/lib/supabase/admin";

export type ServerInvitedCount = { username: string; count: number };

/**
 * How many collectors a profile has invited, for the "Invited 5 collectors"
 * line. Counts rows in public.invites for that inviter, the same number the
 * Recruiter badge uses.
 *
 * Read with the service role: clients can read only invites rows they are part
 * of, so a visitor could not count someone else's. Only the count leaves the
 * server, never who was invited. Null for a test or review account, an
 * unknown profile, or a failed read, and the profile then draws nothing.
 */
export async function loadInvitedCount(
  target: { username: string } | { userId: string | null },
): Promise<ServerInvitedCount | null> {
  const admin = createSupabaseAdmin();
  if (!admin) return null;
  try {
    let query = admin.from("profiles").select("id, username, is_test");
    if ("userId" in target) {
      if (!target.userId) return null;
      query = query.eq("id", target.userId);
    } else {
      const normalized = normalizeUsername(target.username);
      if (!normalized) return null;
      query = query.eq("username", normalized);
    }
    const { data: profile, error } = await query.maybeSingle();
    if (error || !profile?.id) return null;
    const username = String(profile.username ?? "");
    if (profile.is_test === true || isTestAccount(username) || isReviewAccount(username)) return null;
    const { count, error: countError } = await admin
      .from("invites")
      .select("id", { count: "exact", head: true })
      .eq("inviter_id", profile.id);
    if (countError || count == null) return null;
    return { username, count };
  } catch {
    return null;
  }
}
