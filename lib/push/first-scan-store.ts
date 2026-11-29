import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { FirstScanCandidate, FirstScanStore } from "./first-scan";
import { prefsFromRow, type PrefsRow } from "./prefs";

const TABLE = "first_scan_reminders";

function check(error: { message: string } | null, label: string) {
  if (error) throw new Error(`${label}: ${error.message}`);
}

async function exists(admin: SupabaseClient, table: string, userId: string): Promise<boolean> {
  const { count, error } = await admin.from(table).select("id", { count: "exact", head: true }).eq("user_id", userId);
  // push_apns_devices may not exist on an older database: none.
  if (error) return false;
  return (count ?? 0) > 0;
}

/** The service-role reads and the one write behind the first-scan reminder. */
export function firstScanStore(admin: SupabaseClient): FirstScanStore {
  return {
    async newAccounts(from, to, limit): Promise<FirstScanCandidate[]> {
      // profiles.created_at can't be edited by its owner (protect_profile_created_at).
      const { data, error } = await admin
        .from("profiles")
        .select("id, created_at")
        .gte("created_at", from)
        .lte("created_at", to)
        .order("created_at", { ascending: true })
        .limit(limit);
      check(error, "profiles");
      return ((data ?? []) as { id: string; created_at: string }[]).map((row) => ({
        userId: row.id,
        createdAt: row.created_at,
      }));
    },
    async alreadySent(userIds) {
      if (userIds.length === 0) return new Set();
      const { data, error } = await admin.from(TABLE).select("user_id").in("user_id", [...userIds]);
      // No table yet: claim() fails too, so nothing sends.
      check(error, TABLE);
      return new Set(((data ?? []) as { user_id: string }[]).map((row) => row.user_id));
    },
    async cardCount(userId) {
      const { count, error } = await admin.from("cards").select("id", { count: "exact", head: true }).eq("user_id", userId);
      check(error, "cards");
      return count ?? 0;
    },
    async prefs(userId) {
      const { data, error } = await admin.from("notification_prefs").select("*").eq("user_id", userId).maybeSingle();
      check(error, "notification_prefs");
      return prefsFromRow((data as PrefsRow | null) ?? null);
    },
    async hasDevice(userId) {
      return (await exists(admin, "push_subscriptions", userId)) || (await exists(admin, "push_apns_devices", userId));
    },
    async claim(userId, at) {
      try {
        const { data, error } = await admin
          .from(TABLE)
          .upsert({ user_id: userId, sent_at: at }, { onConflict: "user_id", ignoreDuplicates: true })
          .select("user_id");
        if (error) return false;
        // ignoreDuplicates returns no row when one was already there.
        return Array.isArray(data) && data.length === 1;
      } catch {
        return false;
      }
    },
  };
}
