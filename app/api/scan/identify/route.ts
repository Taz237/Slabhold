import { respondIdentify } from "@/lib/scan/picture-respond";
import { serverIdentifyDeps } from "@/lib/scan/picture-server";
import { getAuthUserId } from "@/lib/supabase/server";

export const runtime = "nodejs";
/** The picture match times out at 8 s; the rest is two short database calls. */
export const maxDuration = 15;

/**
 * The front photo in, the card it is out: a card collectors already confirmed for this photo,
 * else the picture match, else nothing (the phone reads the card's text as before). Signed-in
 * collectors only. The photo is passed on and never stored.
 */
export async function POST(request: Request) {
  return respondIdentify(request, serverIdentifyDeps(getAuthUserId));
}
