import { CARD_OG_CACHE_CONTROL, PRIVATE_OG_CACHE_CONTROL, reachableShare, renderOg } from "@/components/og-frame";
import { STORY } from "@/components/og-share";
import type { ShareImage } from "@/lib/social/share-image";
import { cardStoryFilename } from "./links";
import { saveImageHeaders } from "./save-image";

/** Reads one card's Story model. The route passes loadCardStoryImage; tests pass fixtures. */
export type CardStoryLoad = (id: string) => Promise<ShareImage>;

function notFound(): Response {
  return new Response("Not found", { status: 404, headers: { "Cache-Control": PRIVATE_OG_CACHE_CONTROL } });
}

/**
 * 1080×1920 PNG of one card for Stories, saved as a file. Only a public card
 * gets one: a private, deleted or unknown card has no Story extras on its
 * model, and is a 404, never a picture and never a price.
 */
export async function cardStoryResponse(id: string, load: CardStoryLoad): Promise<Response> {
  const model = await load(id);
  if (model.kind !== "card" || !model.cardStory) return notFound();
  const image = await renderOg(await reachableShare(model), CARD_OG_CACHE_CONTROL, STORY);
  return new Response(image.body, {
    status: 200,
    headers: saveImageHeaders(cardStoryFilename(), CARD_OG_CACHE_CONTROL),
  });
}
