import { consumeRateLimit } from "@/lib/comps/rate-limit";
import { scanPreviewAllowed } from "@/lib/scan/confirm";
import { lookupScanComp } from "@/lib/scan/comp-lookup";
import { serverScanCompDeps } from "@/lib/scan/comp-lookup-server";
import { respondScanComp } from "@/lib/scan/comp-respond";
import { pickSearch } from "@/lib/scan/pick-search-server";
import { getAuthUserId } from "@/lib/supabase/server";

export const runtime = "nodejs";
/** Trawl times out at 8 s; the rest is cache reads. */
export const maxDuration = 15;

/** Scan to comp lookups per user per 10 minutes. Cache reads, plus one capped search for a raw card's picked parallel. */
const SCAN_COMP_LIMIT = 60;
const SCAN_COMP_WINDOW_MS = 10 * 60 * 1000;

export async function GET(request: Request) {
  return respondScanComp(request, {
    enabled: () => scanPreviewAllowed(),
    userId: getAuthUserId,
    allow: (userId) => consumeRateLimit(userId, "scan_comp", SCAN_COMP_WINDOW_MS, SCAN_COMP_LIMIT),
    lookup: (identity, userId, options) => lookupScanComp(identity, userId, { ...serverScanCompDeps, pickSearch }, options),
  });
}
