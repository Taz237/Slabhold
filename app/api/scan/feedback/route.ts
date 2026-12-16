import { respondFeedback } from "@/lib/scan/picture-respond";
import { serverFeedbackDeps } from "@/lib/scan/picture-server";
import { getAuthUserId } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const maxDuration = 10;

/** The card a collector confirmed for a scan, with the photo's fingerprint (never the photo). */
export async function POST(request: Request) {
  return respondFeedback(request, serverFeedbackDeps(getAuthUserId));
}
