"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { CardStage } from "@/components/card-page/card-stage";
import { useSocial } from "@/components/social-provider";
import { signupPath } from "@/lib/auth/safe-next";
import { saveScan, saveScanMatch } from "@/lib/capture";
import { canonicalParallelName } from "@/lib/cards/parallels";
import { HIT_COPY, hitHandoff, hitPath, type HitCard } from "@/lib/hits/claim";
import { newScanId, scanAddPath } from "@/lib/scan/handoff";
import { userHref } from "@/lib/social/user-href";

/** The new copy's photo is saved from this one, so a slow photo is let go after this long. */
const PHOTO_WAIT_MS = 8000;

/** The breaker's public photo, for the new owner's own copy. Null when it can't be read: they add one. */
async function hitPhoto(url: string | null): Promise<string | null> {
  if (!url) return null;
  try {
    const answer = await fetch(url, { signal: AbortSignal.timeout(PHOTO_WAIT_MS), credentials: "omit" });
    const blob = await answer.blob();
    if (!answer.ok || !blob.type.startsWith("image/")) return null;
    const { fileToDataUrl } = await import("@/lib/storage");
    return await fileToDataUrl(new File([blob], "hit", { type: blob.type }), 1400, { strict: true });
  } catch {
    return null;
  }
}

const primary =
  "tap inline-flex min-h-12 w-full items-center justify-center rounded-full bg-violet-600 px-5 text-15 font-semibold text-white hover:bg-violet-700 disabled:opacity-60";
const quiet = "inline-flex min-h-11 w-full items-center justify-center text-sm font-medium text-zinc-600 hover:text-zinc-950 dark:text-zinc-300 dark:hover:text-white";

/** The page a breaker's link opens: the card, who pulled it, and one button. */
export function ClaimHit({ card, owner }: { card: HitCard; owner: { username: string; displayName: string } }) {
  const router = useRouter();
  const { ready, user } = useSocial();
  const [opening, setOpening] = useState(false);
  const started = useRef(false);
  const mine = Boolean(user && user.id === card.ownerId);
  const cardHref = `${userHref(owner.username)}/cards/${encodeURIComponent(card.id)}`;
  const run = card.serialRun ? `/${card.serialRun}` : "";
  const parallel = card.parallel.trim() && card.parallel.trim().toLowerCase() !== "base" ? canonicalParallelName(card.setBrand, card.parallel) : "";
  const details = [`${card.yearLabel} ${card.setBrand}`.trim(), card.cardNumber ? `#${card.cardNumber}` : "", parallel, run, card.grade].filter(Boolean).join(" · ");

  async function claim() {
    if (started.current) return;
    started.current = true;
    setOpening(true);
    const photo = await hitPhoto(card.imageUrl);
    const id = newScanId();
    if (photo) saveScan(photo);
    saveScanMatch(hitHandoff(card, id));
    router.push(scanAddPath(id));
  }

  return (
    <div data-claim-hit="" className="mx-auto w-full max-w-lg space-y-6">
      <h1 className="pt-2 text-center text-[1.75rem] leading-9 font-semibold tracking-tight text-balance">
        {mine ? HIT_COPY.yours : HIT_COPY.pulledBy(owner.displayName)}
      </h1>
      <CardStage card={{ playerName: card.playerName, photoDataUrl: card.imageUrl, accent: "#7C3AED" }} />
      <div className="text-center">
        <p className="text-xl font-semibold tracking-tight text-balance">{card.playerName}</p>
        <p className="mt-1 text-sm leading-5 text-zinc-600 dark:text-zinc-300">{details}</p>
      </div>
      {mine ? (
        <div>
          <p className="mb-4 text-center text-sm text-zinc-500">{HIT_COPY.yoursBody}</p>
          <Link href={cardHref} className={primary}>
            {HIT_COPY.open}
          </Link>
        </div>
      ) : (
        <div>
          {ready && !user ? (
            <Link href={signupPath(hitPath(owner.username, card.id))} className={primary}>
              {HIT_COPY.claim}
            </Link>
          ) : (
            <button type="button" disabled={!ready || opening} aria-busy={opening} onClick={() => void claim()} className={primary}>
              {opening ? HIT_COPY.opening : HIT_COPY.claim}
            </button>
          )}
          <Link href={cardHref} className={`${quiet} mt-1`}>
            {HIT_COPY.look}
          </Link>
          <p className="mt-2 text-center text-13 leading-5 text-zinc-500">{ready && !user ? HIT_COPY.signedOut : HIT_COPY.next}</p>
        </div>
      )}
    </div>
  );
}
