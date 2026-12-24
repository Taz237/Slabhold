import { CARD_OG_CACHE_CONTROL, renderFaceOffOg } from "@/components/og-frame";
import { parseDay } from "@/lib/face-off/results";
import { readFaceOffResults } from "@/lib/face-off/server";

export const runtime = "nodejs";

/** The link preview of a finished day, as a visitor sees it. An open day shows the words alone. */
export async function GET(_request: Request, { params }: { params: Promise<{ day: string }> }) {
  const day = parseDay((await params).day);
  if (!day) return new Response("Not found", { status: 404 });
  const results = await readFaceOffResults(null, day).catch(() => null);
  return renderFaceOffOg(results, "preview", CARD_OG_CACHE_CONTROL);
}
