import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { readDayParts } from "@/lib/face-off/server";
import type { FaceOffPushStore } from "./face-off-push";
import { valuePushStore } from "./value-push-store";

/** The service-role reads and the one write behind the Face-off push. Shares its log with the pushes about your cards. */
export function faceOffPushStore(admin: SupabaseClient): FaceOffPushStore {
  const { deviceAccounts, sentOn, prefs, claim } = valuePushStore(admin);
  return { deviceAccounts, sentOn, prefs, claim, dayParts: (day) => readDayParts(day, admin) };
}
