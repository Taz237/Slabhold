import { PRIVATE_OG_CACHE_CONTROL, renderFaceOffOg } from "@/components/og-frame";
import { parseDay } from "@/lib/face-off/results";
import { readFaceOffResults } from "@/lib/face-off/server";
import { saveImageHeaders } from "@/lib/share/save-image";
import { getAuthUserId } from "@/lib/supabase/server";

export const runtime = "nodejs";

/** 1080x1920 for Stories. It says how many the person asking called, so it is never stored on a shared cache. */
export async function GET(_request: Request, { params }: { params: Promise<{ day: string }> }) {
  const day = parseDay((await params).day);
  const results = day && (await readFaceOffResults(await getAuthUserId().catch(() => null), day).catch(() => null));
  if (!results || results.matchups.length === 0) return new Response("Not found", { status: 404, headers: { "Cache-Control": PRIVATE_OG_CACHE_CONTROL } });
  const image = await renderFaceOffOg(results, "story", PRIVATE_OG_CACHE_CONTROL);
  return new Response(image.body, { status: 200, headers: saveImageHeaders(`slabhold-face-off-${day}.png`, PRIVATE_OG_CACHE_CONTROL) });
}
