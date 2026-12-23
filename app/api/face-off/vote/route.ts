import { castFaceOffVote } from "@/lib/face-off/server";
import { getAuthUserId } from "@/lib/supabase/server";
import { isUuid } from "@/lib/value/card-value-access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PRIVATE = { "Cache-Control": "private, no-store" };
const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: PRIVATE });

/** One pick: { matchupId, side }. Signed out, it answers with the votes and saves nothing. */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { matchupId?: unknown; side?: unknown } | null;
  const side = body?.side;
  if (typeof body?.matchupId !== "string" || !isUuid(body.matchupId) || (side !== "a" && side !== "b")) {
    return reply({ ok: false, error: "That pick didn't go through. Try again.", then: "retry" }, 400);
  }
  try {
    return reply(await castFaceOffVote(await getAuthUserId().catch(() => null), body.matchupId, side));
  } catch (error) {
    console.warn("[face-off] vote", error instanceof Error ? error.message : "failed");
    return reply({ ok: false, error: "Couldn't save that pick. Try again.", then: "retry" }, 503);
  }
}
