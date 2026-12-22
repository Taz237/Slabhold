import type { SupabaseClient } from "@supabase/supabase-js";

/** How many of a suggested collector's cards sit under their name. */
export const SUGGESTION_CARDS_EACH = 4;
/** One read for the whole list. When a big collection fills it, the people it pushed out get another. */
export const SUGGESTION_CARDS_READ = 240;

const READS_MAX = 4;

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
 * on their profile. A failed read shows the list without cards. `onFound` gets what each read adds,
 * so a slow second read never costs the first one's cards.
 */
export async function loadSuggestionCards(supabase: Pick<SupabaseClient, "from">, userIds: readonly string[], onFound?: (found: ReadonlyMap<string, SuggestionCard[]>) => void): Promise<Map<string, SuggestionCard[]>> {
  if (userIds.length === 0) return new Map();
  const found = new Map<string, SuggestionCard[]>();
  let left = [...userIds];
  for (let read = 0; read < READS_MAX && left.length > 0; read += 1) {
    const { data, error } = await supabase
      .from("public_cards")
      .select("id, user_id, image_url")
      .in("user_id", left)
      .not("image_url", "is", null)
      .order("created_at", { ascending: false })
      .limit(SUGGESTION_CARDS_READ);
    if (error) break;
    const rows = (data ?? []) as Row[];
    for (const [userId, cards] of groupSuggestionCards(rows)) found.set(userId, cards);
    onFound?.(new Map(found));
    // A read that wasn't full saw everyone's cards.
    if (rows.length < SUGGESTION_CARDS_READ) break;
    left = left.filter((userId) => (found.get(userId)?.length ?? 0) < SUGGESTION_CARDS_EACH);
  }
  return found;
}

/** Collectors with cards to look at come first. Otherwise our order stands. */
export function withCardsFirst<T extends { userId: string }>(people: readonly T[], cards: ReadonlyMap<string, readonly SuggestionCard[]>): T[] {
  const has = (person: T) => (cards.get(person.userId)?.length ?? 0) > 0;
  return [...people.filter(has), ...people.filter((person) => !has(person))];
}
