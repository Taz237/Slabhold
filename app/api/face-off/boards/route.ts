import { parseBoardSpan } from "@/lib/face-off/game";
import { getBoards } from "@/lib/face-off/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The Face-off leaderboards: ?span=week or all. The same for everyone, so it caches at the edge. */
export async function GET(request: Request) {
  try {
    const span = parseBoardSpan(new URL(request.url).searchParams.get("span"));
    return Response.json(await getBoards(span), { headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" } });
  } catch (error) {
    console.warn("[face-off] boards", error instanceof Error ? error.message : "failed");
    return Response.json({ error: "Couldn't load the leaderboard" }, { status: 503, headers: { "Cache-Control": "private, no-store" } });
  }
}
