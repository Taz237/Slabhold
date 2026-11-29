import { cardStoryResponse } from "@/lib/share/card-story";
import { loadCardStoryImage } from "@/lib/social/link-preview-load";

export const runtime = "nodejs";

/**
 * 1080×1920 card image for Instagram and TikTok Stories: the card in its slab
 * frame, the player and set, the latest sold price from the app's own Recent
 * sales, and slabhold.app. Private or missing cards are a 404, never a picture.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return cardStoryResponse(id, loadCardStoryImage);
}
