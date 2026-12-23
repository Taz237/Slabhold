import { randomUUID } from "node:crypto";
import { readRunCards } from "@/lib/face-off/server";
import { getAuthUserId } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Eleven public cards for Winner stays. Nothing is saved. */
export async function GET() {
  try {
    return Response.json({ cards: await readRunCards(randomUUID(), await getAuthUserId().catch(() => null)) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.warn("[face-off] run", error instanceof Error ? error.message : "failed");
    return Response.json({ error: "Couldn't load cards" }, { status: 503, headers: { "Cache-Control": "private, no-store" } });
  }
}
