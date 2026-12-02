import { loadSupabaseBrowser } from "@/lib/supabase/browser-lazy";

async function ownId() {
  const supabase = await loadSupabaseBrowser();
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  const id = data.session?.user.id;
  return id ? { supabase, id } : null;
}

/** The owner can update only seen_at. */
export async function markBadgesSeen(ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return;
  const own = await ownId();
  if (!own) return;
  await own.supabase
    .from("user_badges")
    .update({ seen_at: new Date().toISOString() })
    .eq("user_id", own.id)
    .in("id", [...ids]);
}
