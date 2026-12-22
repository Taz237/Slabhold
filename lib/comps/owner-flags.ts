import "server-only";

import type { createSupabaseAdmin } from "@/lib/supabase/admin";

/** The sales a card's owner marked as wrong. Empty when that can't be read. */
export async function loadOwnerFlaggedItemIds(
  client: NonNullable<ReturnType<typeof createSupabaseAdmin>>,
  cardId: string,
): Promise<Set<string>> {
  const { data: ownerRow, error: ownerError } = await client
    .from("cards")
    .select("user_id")
    .eq("id", cardId)
    .maybeSingle();
  if (ownerError) {
    console.warn("[comp_flags] owner read failed:", ownerError.message);
    return new Set();
  }
  const ownerId = ownerRow?.user_id ? String(ownerRow.user_id) : "";
  if (!ownerId) return new Set();

  const { data, error } = await client
    .from("comp_flags")
    .select("item_id")
    .eq("card_id", cardId)
    .eq("user_id", ownerId);
  if (error) {
    console.warn("[comp_flags] read failed:", error.message);
    return new Set();
  }
  return new Set(
    (data ?? [])
      .map((row) => String((row as { item_id?: string }).item_id ?? ""))
      .filter(Boolean),
  );
}
