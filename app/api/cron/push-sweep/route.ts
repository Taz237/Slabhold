import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { faceOffPushStore } from "@/lib/push/face-off-push-store";
import { firstScanStore } from "@/lib/push/first-scan-store";
import { pushDispatcher } from "@/lib/push/server";
import { supabasePushStore } from "@/lib/push/supabase-store";
import { runPushSweep } from "@/lib/push/sweep";
import { valuePushStore } from "@/lib/push/value-push-store";

export const runtime = "nodejs";
export const maxDuration = 60;

function cronAuthorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;
  const header = request.headers.get("authorization")?.trim() ?? "";
  return header === `Bearer ${secret}`;
}

/**
 * Safety net for pushes no flush picked up: overdue rows, trailing summaries,
 * the 7-day prune, the first-scan reminder, the weekly recap and card
 * moved pushes (lib/push/value-pushes.ts), and yesterday's Face-off results
 * (lib/push/face-off-push.ts). Runs three times a day from
 * vercel.json, 11:00, 15:00 and 18:00 UTC, and on Sundays also at 14:00 and
 * 21:00 UTC for the weekly recap (Vercel sends the Bearer CRON_SECRET
 * itself); flushes sweep as they go. Running it again is safe: every step
 * claims its rows first. With only the service
 * role set (no VAPID keys) it still prunes the outbox and sends nothing.
 * Auth: Authorization: Bearer <CRON_SECRET>.
 */
export async function GET(request: Request) {
  if (!cronAuthorized(request)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const dispatcher = pushDispatcher();
  const admin = createSupabaseAdmin();
  const result = await runPushSweep({
    dispatcher,
    prune: !dispatcher && admin ? () => supabasePushStore(admin).prune() : null,
    firstScan: dispatcher && admin ? firstScanStore(admin) : null,
    valuePushes: dispatcher && admin ? valuePushStore(admin) : null,
    faceOff: dispatcher && admin ? faceOffPushStore(admin) : null,
  });
  return Response.json(result);
}
