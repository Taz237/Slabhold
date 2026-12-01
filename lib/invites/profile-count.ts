import "server-only";

import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { readInvitedCount, type ServerInvitedCount } from "./qualified";

export type { ServerInvitedCount };

/**
 * How many collectors a profile has invited, for the "Invited 5 collectors"
 * line: invites whose invited collector has added a card, the same number
 * the Recruiter badge uses.
 *
 * Opt-in: other people and signed-out visitors get a count only when that
 * collector turned on "Show me on leaderboards". The owner always gets their
 * own. `viewerId` must be the signed-in user from the session, never a value
 * the client sent.
 *
 * Read with the service role: clients can read only invites rows they are part
 * of, so a visitor could not count someone else's. Only the count leaves the
 * server. The rules and the reads are in lib/invites/qualified.ts.
 */
export async function loadInvitedCount(
  target: { username: string } | { userId: string | null },
  viewerId: string | null,
): Promise<ServerInvitedCount | null> {
  const admin = createSupabaseAdmin();
  if (!admin) return null;
  return readInvitedCount(admin, target, viewerId);
}
