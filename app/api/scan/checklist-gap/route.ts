import { consumeRateLimit } from "@/lib/comps/rate-limit";
import { scanPreviewAllowed } from "@/lib/scan/confirm";
import { respondChecklistGap } from "@/lib/scan/coverage-respond";
import { logChecklistGap, storeChecklistGap } from "@/lib/scan/coverage-server";
import { getAuthUserId } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const maxDuration = 10;

/** Gaps per user per 10 minutes: at most one per scan, and the phone sends each set once a session. */
const GAP_LIMIT = 30;
const GAP_WINDOW_MS = 10 * 60 * 1000;

export async function POST(request: Request) {
  return respondChecklistGap(request, {
    enabled: () => scanPreviewAllowed(),
    userId: getAuthUserId,
    allow: (userId) => consumeRateLimit(userId, "scan_checklist_gap", GAP_WINDOW_MS, GAP_LIMIT),
    store: storeChecklistGap,
    log: logChecklistGap,
  });
}
