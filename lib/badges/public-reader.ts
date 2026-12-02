import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseAdmin } from "@/lib/supabase/admin";

/**
 * The client for reading someone's earned badges. Badges show to everyone, so
 * this reads on the server and a saved show_badges = false no longer hides
 * them. Without the server key it falls back to the viewer's own client.
 * Only ever select badge columns (category, tier, dates) with it.
 */
export function publicBadgeReader(viewer: SupabaseClient): SupabaseClient {
  return createSupabaseAdmin() ?? viewer;
}
