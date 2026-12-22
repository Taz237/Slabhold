"use client";

import { tidyName } from "@/lib/cards/tidy-name";
import { useRef, useState } from "react";
import { CardSheen } from "@/components/card-sheen";
import { CardThumb } from "@/components/card-thumb";
import { useImageLightbox } from "@/components/image-lightbox";
import { cardPhotoLabelName, type CardExtraPhoto } from "@/lib/cards/card-photo-labels";
import type { SportsCard } from "@/lib/types";
import { cardTilt } from "@/lib/ui/card-tilt";
import { thumbnailsIn } from "@/lib/ui/thumbnail-origins";
import { CARD_ART, CardStageFrame, STAGE_HEIGHT, STAGE_WIDTH } from "@/components/card-page/card-stage-frame";

/**
 * The card page's hero: the card, big, on the soft purple glow the profile's
 * Spotlight carousel uses (see card-stage-frame). A portrait card fills the
 * stage; a sideways card sits whole in its middle at its true shape. Nothing
 * is cropped or stretched: the photo keeps its own ratio. Tap opens it full screen.
 * A sideways drag (or a mouse over it) tilts the card and a light crosses it.
 *
 * A card with extra photos (back, corners) keeps the front on the stage and
 * adds a small "1 / N" count with dots in the stage's bottom padding. A tap, or
 * a swipe to the left, opens the viewer on [front, ...extras]. With no extras
 * the stage is exactly as it was.
 */

/** A swipe to the left that is clearly sideways, not a scroll. */
export function swipedToNext(dx: number, dy: number): boolean {
  return dx <= -40 && Math.abs(dx) > Math.abs(dy) * 1.5;
}

const NO_EXTRAS: readonly CardExtraPhoto[] = [];

export function CardStage({
  card,
  extras = NO_EXTRAS,
}: {
  card: Pick<SportsCard, "playerName" | "photoDataUrl" | "accent">;
  extras?: readonly CardExtraPhoto[];
}) {
  const open = useImageLightbox();
  // A photo missing from storage shows the designed tile, never a broken image.
  const [failed, setFailed] = useState<string | null>(null);
  const src = card.photoDataUrl && failed !== card.photoDataUrl ? card.photoDataUrl : null;
  const touch = useRef<{ x: number; y: number } | null>(null);
  const swiped = useRef(false);
  const many = Boolean(src) && extras.length > 0;
  const total = extras.length + 1;

  function view(root: Element, start: number) {
    if (!src) return;
    const origins = thumbnailsIn(root);
    if (!many) {
      open(src, tidyName(card.playerName), undefined, { origins });
      return;
    }
    const gallery = [src, ...extras.map((extra) => extra.url)];
    const captions = [null, ...extras.map((extra) => cardPhotoLabelName(extra.label))];
    open(gallery[start] ?? src, tidyName(card.playerName), gallery, { origins, captions });
  }

  return (
    <CardStageFrame
      below={
        many ? (
          <div
            data-card-photo-count=""
            role="img"
            aria-label={`${total} photos`}
            className="pointer-events-none absolute inset-x-0 bottom-0 flex h-5 items-center justify-center gap-2"
          >
            <span className="font-mono text-11 leading-none text-zinc-600 tabular-nums dark:text-zinc-300">1 / {total}</span>
            <span data-card-photo-dots="" className="flex items-center gap-1">
              {Array.from({ length: total }, (_, i) => (
                <span
                  key={i}
                  className={`h-1 w-1 rounded-full bg-zinc-900 dark:bg-white ${i === 0 ? "opacity-100" : "opacity-30"}`}
                />
              ))}
            </span>
          </div>
        ) : undefined
      }
    >
      {src ? (
        <button
          ref={cardTilt}
          type="button"
          aria-label={many ? `View ${tidyName(card.playerName)} photos, 1 of ${total}` : `View ${tidyName(card.playerName)} full screen`}
          onClick={(event) => {
            // The swipe already opened the viewer.
            if (swiped.current) {
              swiped.current = false;
              return;
            }
            view(event.currentTarget, 0);
          }}
          onTouchStart={
            many
              ? (event) => {
                  const point = event.touches[0];
                  touch.current = point ? { x: point.clientX, y: point.clientY } : null;
                  swiped.current = false;
                }
              : undefined
          }
          onTouchEnd={
            many
              ? (event) => {
                  const from = touch.current;
                  const point = event.changedTouches[0];
                  touch.current = null;
                  if (!from || !point || !swipedToNext(point.clientX - from.x, point.clientY - from.y)) return;
                  swiped.current = true;
                  // A click that never comes must not swallow the next tap.
                  window.setTimeout(() => (swiped.current = false), 400);
                  view(event.currentTarget, 1);
                }
              : undefined
          }
          className={`tap relative block cursor-zoom-in rounded-xl border-0 bg-transparent p-0 outline-none focus-visible:ring-2 focus-visible:ring-violet-600 focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--background)]${many ? " touch-pan-y" : ""}`}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            ref={(img) => {
              // A server-rendered photo can fail before hydration adds onError.
              if (img?.complete && img.naturalWidth === 0) setFailed(src);
            }}
            src={src}
            alt={tidyName(card.playerName)}
            data-photo-index={0}
            decoding="async"
            loading="eager"
            fetchPriority="high"
            onError={() => setFailed(src)}
            className={`block h-auto w-auto ${CARD_ART}`}
            style={{ maxHeight: STAGE_HEIGHT, maxWidth: STAGE_WIDTH }}
          />
          <CardSheen className="rounded-xl" />
        </button>
      ) : (
        <CardThumb card={{ ...card, photoDataUrl: null }} className={`aspect-[5/7] h-full text-2xl ${CARD_ART}`} />
      )}
    </CardStageFrame>
  );
}
