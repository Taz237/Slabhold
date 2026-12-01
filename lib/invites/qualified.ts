import type { SupabaseClient } from "@supabase/supabase-js";
import { pageRows, type PageAdmin } from "@/lib/leaderboard/pages";
import { normalizeUsername } from "@/lib/social/usernames";
import { isReviewAccount, isTestAccount } from "@/lib/test-accounts";

/**
 * Which invites count. An invite counts once the invited collector has added
 * at least one card, so a throwaway signup that never adds one counts for
 * nothing. The Recruiter badge, the Invites board and the profile's "Invited 5
 * collectors" line all use this rule.
 *
 * These reads take the client as an argument and are called with the service
 * role on the server: clients can read only the invites rows they are part of.
 */

type Row = Record<string, unknown>;

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** The ids, of those given, that own at least one card. One small probe per id. Throws when a read fails. */
export async function inviteesWithACard(client: SupabaseClient, ids: readonly string[]): Promise<Set<string>> {
  const unique = [...new Set(ids.filter(Boolean))];
  const found = new Set<string>();
  for (let index = 0; index < unique.length; index += 40) {
    const hits = await Promise.all(
      unique.slice(index, index + 40).map(async (userId) => {
        const { data, error } = await client.from("cards").select("user_id").eq("user_id", userId).limit(1);
        if (error) throw new Error(error.message);
        return Array.isArray(data) && data.length > 0 ? userId : "";
      }),
    );
    for (const id of hits) if (id) found.add(id);
  }
  return found;
}

/** Accepted invites for one inviter whose invited collector has added a card. Throws when a read fails. */
export async function qualifiedInviteCount(client: SupabaseClient, inviterId: string): Promise<number> {
  if (!inviterId) return 0;
  const rows: Row[] = await pageRows(client as unknown as PageAdmin, "invites", "id, invitee_id", ["id"], (query) =>
    query.eq("inviter_id", inviterId),
  );
  const invitees = rows.map((row) => text(row.invitee_id)).filter((id) => id && id !== inviterId);
  return (await inviteesWithACard(client, invitees)).size;
}

/**
 * Who may see a profile's invited count. Other people and signed-out visitors
 * see it only when that collector turned on "Show me on leaderboards"
 * (profiles.leaderboard_opt_in, off by default). The owner always sees their own.
 */
export function invitedCountVisible(input: {
  optedIn: boolean;
  ownerId: string;
  viewerId: string | null | undefined;
}): boolean {
  if (!input.ownerId) return false;
  if (input.viewerId && input.viewerId === input.ownerId) return true;
  return input.optedIn === true;
}

export type ServerInvitedCount = { username: string; count: number };

/**
 * The count for a profile's "Invited 5 collectors" line, or null when this
 * viewer may not see it. Null too for a test or review account, an unknown
 * profile, or a failed read, and the profile then draws nothing.
 *
 * The visibility check runs before the invites are read, so a hidden count is
 * never loaded. Only the count is returned, never who was invited.
 */
export async function readInvitedCount(
  client: SupabaseClient,
  target: { username: string } | { userId: string | null },
  viewerId: string | null,
): Promise<ServerInvitedCount | null> {
  try {
    let query = client.from("profiles").select("id, username, is_test, leaderboard_opt_in");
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
    const ownerId = String(profile.id);
    const username = text(profile.username);
    if (profile.is_test === true || isTestAccount(username) || isReviewAccount(username)) return null;
    if (!invitedCountVisible({ optedIn: profile.leaderboard_opt_in === true, ownerId, viewerId })) return null;
    return { username, count: await qualifiedInviteCount(client, ownerId) };
  } catch {
    return null;
  }
}
