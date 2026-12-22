"use client";

import { useInviteCode } from "@/components/invite/invite-button";
import { CopiedToast, useShare } from "@/components/share-button";
import { HIT_COPY, hitInvitePath, hitShareText } from "@/lib/hits/claim";

/** In a public card's ⋯ menu: send the claim link to whoever the card was pulled for. */
export function SendHit({ card, username }: { card: { id: string; playerName: string; yearLabel: string; setBrand: string }; username: string }) {
  const { code } = useInviteCode();
  const { copied, share } = useShare(hitInvitePath(username, card.id, code), HIT_COPY.send, hitShareText(card));
  return (
    <>
      <button
        type="button"
        data-slot="send-hit"
        onClick={(event) => void share(event)}
        className="flex min-h-11 items-center rounded-xl text-sm font-medium text-violet-700 underline decoration-violet-700/40 underline-offset-4 outline-none hover:text-violet-600 focus-visible:ring-2 focus-visible:ring-violet-600 dark:text-[#A78BFA] dark:decoration-[#A78BFA]/40"
      >
        {HIT_COPY.send}
      </button>
      {copied ? <CopiedToast /> : null}
    </>
  );
}
