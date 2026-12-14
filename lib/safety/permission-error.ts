import { BLOCKED_INTERACTION } from "./block";
import type { SafetyRpc } from "./can-notify";

/** Shown when a write was refused and no block explains it. */
export const TRY_AGAIN = "That didn't go through. Try again.";

/** True when the database refused a write on a row-level-security policy. */
export function isPermissionError(error: { message?: string | null } | null | undefined): boolean {
  return /row-level security|violates row-level/i.test(error?.message ?? "");
}

/**
 * True only when the database confirms a block between the two people.
 * A failed or missing check is not a block: the write's own policy still
 * guards the row, and the reader is never told they are blocked on a guess.
 */
export async function confirmedBlock(
  supabase: SafetyRpc,
  actorId: string,
  otherId: string | null | undefined,
): Promise<boolean> {
  if (!otherId || actorId === otherId) return false;
  try {
    const { data, error } = await supabase.rpc("can_interact", { other: otherId });
    return !error && data === false;
  } catch {
    return false;
  }
}

/**
 * Words for a refused write: the block message when a real block exists
 * between the two people, a calm try-again line for anything else.
 */
export async function permissionErrorMessage(
  supabase: SafetyRpc,
  actorId: string,
  otherId: string | null | undefined,
): Promise<string> {
  return (await confirmedBlock(supabase, actorId, otherId)) ? BLOCKED_INTERACTION : TRY_AGAIN;
}
