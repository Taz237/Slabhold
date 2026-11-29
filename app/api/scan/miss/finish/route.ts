import { consumeRateLimit } from "@/lib/comps/rate-limit";
import { scanPreviewAllowed } from "@/lib/scan/confirm";
import { respondScanMissFinish } from "@/lib/scan/coverage-respond";
import { logScanMissFinish, storeScanMissFinish } from "@/lib/scan/coverage-server";
import { getAuthUserId } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const maxDuration = 10;

/** Finishes logged per user per 10 minutes: at most one per scan, so the same bound as scanning. */
const FINISH_LIMIT = 60;
const FINISH_WINDOW_MS = 10 * 60 * 1000;

/** How a scan that missed still ended with the card added. Text only: no photo, and nothing about who scanned. */
export async function POST(request: Request) {
  return respondScanMissFinish(request, {
    enabled: () => scanPreviewAllowed(),
    userId: getAuthUserId,
    allow: (userId) => consumeRateLimit(userId, "scan_miss_finish", FINISH_WINDOW_MS, FINISH_LIMIT),
    store: storeScanMissFinish,
    log: logScanMissFinish,
  });
}
