import { consumeRateLimit } from "@/lib/comps/rate-limit";
import { scanPreviewAllowed } from "@/lib/scan/confirm";
import { respondCachedChecklists } from "@/lib/scan/coverage-respond";
import { readCachedChecklists } from "@/lib/scan/coverage-server";
import { getAuthUserId } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const maxDuration = 10;

/** Cache reads per user per 10 minutes: one per scan whose set the store has no file for. */
const READ_LIMIT = 60;
const READ_WINDOW_MS = 10 * 60 * 1000;

export async function GET(request: Request) {
  return respondCachedChecklists(request, {
    enabled: () => scanPreviewAllowed(),
    userId: getAuthUserId,
    allow: (userId) => consumeRateLimit(userId, "scan_checklists", READ_WINDOW_MS, READ_LIMIT),
    read: readCachedChecklists,
  });
}
