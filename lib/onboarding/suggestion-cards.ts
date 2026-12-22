import type { SupabaseClient } from "@supabase/supabase-js";

/** How many of a suggested collector's cards sit under their name. */
export const SUGGESTION_CARDS_EACH = 4;
/** One read for the whole list, so a collector with a big collection can't push the rest out by much. */
export const SUGGESTION_CARDS_READ = 240;

export type SuggestionCard = { id: string; imageUrl: string };

type Row = { id?: unknown; user_id?: unknown; image_url?: unknown };

/** The newest photographed cards for each collector, up to 4. Rows are already newest first. */
export function groupSuggestionCards(rows: readonly Row[]): Map<string, SuggestionCard[]> {
  const byUser = new Map<string, SuggestionCard[]>();
  for (const row of rows) {
    if (typeof row.id !== "string" || typeof row.user_id !== "string") continue;
    const imageUrl = typeof row.image_url === "string" ? row.image_url.trim() : "";
    if (!imageUrl) continue;
    const cards = byUser.get(row.user_id) ?? [];
    if (cards.length >= SUGGESTION_CARDS_EACH) continue;
    cards.push({ id: row.id, imageUrl });
    byUser.set(row.user_id, cards);
  }
  return byUser;
}

/**
 * Cards to show under the collectors we suggest, from public_cards only: what anyone can already see
 * on their profile. A failed read shows the list without cards.
 */
export async function loadSuggestionCards(supabase: Pick<SupabaseClient, "from">, userIds: readonly string[]): Promise<Map<string, SuggestionCard[]>> {
  if (userIds.length === 0) return new Map();
  const { data, error } = await supabase
    .from("public_cards")
    .select("id, user_id, image_url")
    .in("user_id", [...userIds])
    .not("image_url", "is", null)
    .order("created_at", { ascending: false })
    .limit(SUGGESTION_CARDS_READ);
  if (error) return new Map();
  return groupSuggestionCards((data ?? []) as Row[]);
}

/** Collectors with cards to look at come first. Otherwise our order stands. */
export function withCardsFirst<T extends { userId: string }>(people: readonly T[], cards: ReadonlyMap<string, readonly SuggestionCard[]>): T[] {
  const has = (person: T) => (cards.get(person.userId)?.length ?? 0) > 0;
  return [...people.filter(has), ...people.filter((person) => !has(person))];
}
