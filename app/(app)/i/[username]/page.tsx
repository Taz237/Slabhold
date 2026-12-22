import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { InviteLanding } from "@/components/invite/invite-landing";
import { HIT_PARAM, isHitLink } from "@/lib/hits/claim";
import { inviteHandle } from "@/lib/invites/attribution";
import { INVITE_CODE_PARAM, inviteCode } from "@/lib/invites/code";
import { loadInviteCardPath, loadInviteCollector } from "@/lib/invites/load";
import { INVITE_CARD_PARAM, inviteCardId } from "@/lib/share/links";
import { cardOgImagePath, previewMetadata, withCardOgImage } from "@/lib/social/link-preview";
import { loadPublicCardPreview } from "@/lib/social/link-preview-load";
import { userHref } from "@/lib/social/user-href";
import { getAuthUserId } from "@/lib/supabase/server";

type Props = {
  params: Promise<{ username: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const DESCRIPTION = "Slabhold is the home for your card collection, and the collectors you follow.";

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { username } = await params;
  const handle = inviteHandle(username);
  const collector = handle ? await loadInviteCollector(handle) : null;
  // A shared card: the link previews as the card, like the card's own page.
  const cardId = inviteCardId((await searchParams)[INVITE_CARD_PARAM]);
  if (collector && cardId && (await loadInviteCardPath(collector, cardId))) {
    const preview = await loadPublicCardPreview(cardId);
    return withCardOgImage(previewMetadata(preview), cardOgImagePath(cardId, preview.updatedAt, collector.username));
  }
  return previewMetadata({
    title: collector ? `${collector.displayName} invited you to Slabhold` : "You're invited to Slabhold",
    description: DESCRIPTION,
    imageUrl: null,
    detail: "",
  });
}

/**
 * Personal invite link. Unknown, reserved or private handles get the generic invite, never a 404.
 * With ?card=<id> (a shared card) it opens that card: the invite is remembered
 * on the device first, so whoever joins from the card is invited by its owner.
 * A card that isn't public, or isn't the inviter's, is ignored.
 */
export default async function InvitePage({ params, searchParams }: Props) {
  const { username } = await params;
  const query = await searchParams;
  const handle = inviteHandle(username);
  const code = inviteCode(query[INVITE_CODE_PARAM]);
  const collector = handle ? await loadInviteCollector(handle) : null;
  const invitedCard = await loadInviteCardPath(collector, inviteCardId(query[INVITE_CARD_PARAM]));
  // A breaker's link (&hit=1) opens the same card as a hit to claim.
  const cardPath = invitedCard && isHitLink(query[HIT_PARAM]) ? `${invitedCard}/hit` : invitedCard;
  // Already signed in: go straight to the card, or their profile, where Follow is.
  if (collector && (await getAuthUserId())) redirect(cardPath ?? userHref(collector.username));
  return <InviteLanding handle={handle} code={code} collector={collector} cardPath={cardPath} />;
}
