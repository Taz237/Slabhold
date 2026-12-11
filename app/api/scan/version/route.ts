import { respondAiCheck } from "@/lib/scan/ai-check-respond";
import { serverAiCheckDeps } from "@/lib/scan/ai-check-server";
import { getAuthUserId } from "@/lib/supabase/server";

export const runtime = "nodejs";
/** The model call times out at 12 s; the rest is two small reads and writes. */
export const maxDuration = 20;

/** The photo check (lib/scan/ai-check.ts). A 404 unless SCAN_AI_CHECK is "1" (or "test", for a listed test username) and a key is set. */
export async function POST(request: Request) {
  return respondAiCheck(request, serverAiCheckDeps(getAuthUserId));
}
