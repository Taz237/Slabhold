import { readFaceOffDay } from "@/lib/face-off/server";
import { getAuthUserId } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PRIVATE = { "Cache-Control": "private, no-store" };

/** Today's five for whoever is looking: a page left open overnight asks for the new day. */
export async function GET() {
  try {
    return Response.json(await readFaceOffDay(await getAuthUserId().catch(() => null)), { headers: PRIVATE });
  } catch (error) {
    console.warn("[face-off]", error instanceof Error ? error.message : "read failed");
    return Response.json({ error: "Couldn't load Face-off" }, { status: 503, headers: PRIVATE });
  }
}
