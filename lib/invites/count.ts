import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * How many collectors this user has invited, from their own invites rows (RLS
 * shows a user only rows they're part of). Null when it can't be read, for
 * example before the invites migration runs. The profile's "Invited 5
 * collectors" line is read on the server instead (lib/invites/profile-count.ts),
 * because it shows other people's counts too, and counts only invited
 * collectors who added a card.
 */
export async function inviteCount(supabase: SupabaseClient | null, userId: string): Promise<number | null> {
  if (!supabase || !userId) return null;
  try {
    const { count, error } = await supabase
      .from("invites")
      .select("id", { count: "exact", head: true })
      .eq("inviter_id", userId);
    if (error || count == null) return null;
    return count;
  } catch {
    return null;
  }
}

/**
 * The profile line: "Invited 5 collectors", "Invited 1 collector". Null under
 * 1 or for a count that isn't a whole number, so the profile draws nothing.
 */
export function invitedLine(count: number | null | undefined): { count: number; noun: string; text: string } | null {
  if (typeof count !== "number" || !Number.isFinite(count)) return null;
  const whole = Math.floor(count);
  if (whole < 1) return null;
  const noun = whole === 1 ? "collector" : "collectors";
  return { count: whole, noun, text: `Invited ${whole} ${noun}` };
}
