import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { readDayParts } from "@/lib/face-off/server";
import type { FaceOffPushStore } from "./face-off-push";
import { prefsFromRow, type PrefsRow } from "./prefs";
import { valuePushStore } from "./value-push-store";

const ID_CHUNK = 100;

/** The service-role reads and the one write behind the Face-off push. Shares its log with the pushes about your cards. */
export function faceOffPushStore(admin: SupabaseClient): FaceOffPushStore {
  const { sentOn, claim } = valuePushStore(admin);
  return {
    sentOn,
    claim,
    dayParts: (day) => readDayParts(day, admin),
    async withDevice(userIds) {
      const found = new Set<string>();
      for (let index = 0; index < userIds.length; index += ID_CHUNK) {
        const group = userIds.slice(index, index + ID_CHUNK);
        const [web, iphone] = await Promise.all([
          admin.from("push_subscriptions").select("user_id").in("user_id", group),
          admin.from("push_apns_devices").select("user_id").in("user_id", group),
        ]);
        if (web.error) throw new Error(`push_subscriptions: ${web.error.message}`);
        // push_apns_devices may not exist on an older database: none.
        for (const row of [...(web.data ?? []), ...(iphone.error ? [] : (iphone.data ?? []))] as { user_id: string }[]) found.add(row.user_id);
      }
      return userIds.filter((userId) => found.has(userId));
    },
    async prefs(userId) {
      const { data, error } = await admin.from("notification_prefs").select("*").eq("user_id", userId).maybeSingle();
      if (error) throw new Error(`notification_prefs: ${error.message}`);
      const row = (data as PrefsRow | null) ?? null;
      return { ...prefsFromRow(row), zoneSaved: Boolean(row?.time_zone?.trim()) };
    },
  };
}
