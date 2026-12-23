import { parseBoardSpan } from "@/lib/face-off/game";
import { getBoards } from "@/lib/face-off/server";
import { getAuthUserId } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The Face-off leaderboards: ?span=week or all. Blocks are applied per viewer, so it never caches at the edge. */
export async function GET(request: Request) {
  try {
    const span = parseBoardSpan(new URL(request.url).searchParams.get("span"));
    return Response.json(await getBoards(span, await getAuthUserId().catch(() => null)), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.warn("[face-off] boards", error instanceof Error ? error.message : "failed");
    return Response.json({ error: "Couldn't load the leaderboard" }, { status: 503, headers: { "Cache-Control": "private, no-store" } });
  }
}
