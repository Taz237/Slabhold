"use client";

import Image from "next/image";
import { useCallback, type CSSProperties } from "react";
import { PhotoPlaceholder, SlabFrame, showsWholeSlab, type ArtCard, type SlabFit, type SlabLabel } from "@/components/card-slab-frame";
import {
  TILE_IMAGE_SIZES,
  showPhotoPlaceholder,
  tileKind,
  tileLoading,
  type PhotoSource,
  type PhotoStatus,
} from "@/lib/collection/grid";
import { measureShape, useCardShape, type CardShape } from "@/lib/ui/card-shape";
import type { PhotoTurn } from "@/lib/ui/sideways-photos";

export type { ArtCard } from "@/components/card-slab-frame";
export { PhotoPlaceholder } from "@/components/card-slab-frame";

/**
 * The art for a collection tile: a clear slab with a grader label for graded
 * cards, a plain card for raw ones. Fills a 3:5 box so grid rows line up.
 * A landscape photo is measured once loaded and shown whole in a wide window.
 * So is a tall photo of a horizontal card saved on its side (`turn`), drawn
 * turned back. On a post, a photo of the whole real slab is shown whole.
 */
export function CardSlabArt({
  card,
  index,
  source,
  status,
  onStatus,
  sizes = TILE_IMAGE_SIZES,
  preload = false,
  fetchPriority,
  fit,
  label,
  turn = null,
}: {
  card: ArtCard;
  index: number;
  source: PhotoSource;
  status: PhotoStatus;
  onStatus: (event: "load" | "error") => void;
  sizes?: string;
  /** Above the fold: the photo is preloaded from the document head. */
  preload?: boolean;
  /** Overrides the index-based priority, e.g. "high" for the page's LCP photo only. */
  fetchPriority?: "high" | "auto";
  /** "hug" fits a raw card to its photo (posts). Grids keep the 3:5 tile. */
  fit?: SlabFit;
  /** "sample" for a made-up slab only (onboarding). Real cards keep their grader label. */
  label?: SlabLabel;
  /** The saved photo is a horizontal raw card on its side: draw it turned back, wide. */
  turn?: PhotoTurn | null;
}) {
  // Seeded from photos already measured in this tab, so a revisit doesn't flip.
  const [learned, onShape] = useCardShape(source.kind === "none" ? null : source.src);
  const placeholder = showPhotoPlaceholder(source, status);
  // Only a raw card's tall photo is turned: a photo that is already wide is
  // upright, and a horizontal card sits sideways in its slab on purpose.
  const turned = !placeholder && source.kind !== "none" && learned !== "landscape" && tileKind(card) === "card" ? turn : null;
  // The placeholder always fills the portrait frame.
  const shape: CardShape = placeholder ? "portrait" : turned ? "landscape" : learned;
  const whole = showsWholeSlab(card, shape, fit);

  const photo = (
    <CardFace
      card={card}
      index={index}
      source={source}
      status={status}
      onStatus={onStatus}
      onShape={onShape}
      shape={shape}
      whole={whole}
      turn={turned}
      sizes={sizes}
      preload={preload}
      fetchPriority={fetchPriority}
    />
  );

  return <SlabFrame card={card} shape={shape} fit={fit} label={label}>{photo}</SlabFrame>;
}

/**
 * First-screen photos (eager or preloaded) are visible from the server
 * render, so they paint as soon as their bytes arrive, before hydration.
 * Only photos that load later fade in, once loaded.
 */
export function photoClass({
  eager,
  status,
  shape = "portrait",
  whole = false,
}: {
  eager: boolean;
  status: PhotoStatus;
  /** Landscape shows the whole photo: never cropped to portrait. */
  shape?: CardShape;
  /** A whole-slab photo on a post: never cropped either. */
  whole?: boolean;
}): string {
  const base = `absolute inset-0 h-full w-full ${shape === "landscape" || whole ? "object-contain" : "object-cover"}`;
  if (eager) return base;
  return `${base} transition-opacity duration-300 motion-reduce:transition-none ${
    status === "loaded" ? "opacity-100" : "opacity-0"
  }`;
}

/**
 * A tall photo drawn a quarter turn in the wide 7:5 window: a box with the
 * window's height and width swapped, centered, then turned, with the photo
 * filling it. The file itself is untouched.
 */
export function turnedPhotoStyle(turn: PhotoTurn): CSSProperties {
  return {
    position: "absolute",
    top: "50%",
    left: "50%",
    width: `${(5 / 7) * 100}%`,
    height: "140%",
    transform: `translate(-50%, -50%) rotate(${turn === "right" ? 90 : -90}deg)`,
  };
}

function CardFace({
  card,
  index,
  source,
  status,
  onStatus,
  onShape,
  shape,
  whole,
  turn,
  sizes,
  preload,
  fetchPriority,
}: {
  card: ArtCard;
  index: number;
  source: PhotoSource;
  status: PhotoStatus;
  onStatus: (event: "load" | "error") => void;
  onShape: (shape: CardShape) => void;
  shape: CardShape;
  whole: boolean;
  turn: PhotoTurn | null;
  sizes: string;
  preload: boolean;
  fetchPriority?: "high" | "auto";
}) {
  // Its natural size tells a landscape card from a portrait one. Cached by the
  // stored URL, not the optimizer's, so every view of the card agrees.
  const photoSrc = source.kind === "none" ? "" : source.src;
  const measure = useCallback((img: HTMLImageElement) => measureShape(photoSrc, img, onShape), [onShape, photoSrc]);

  // A cached photo can finish before hydration, so check once on mount.
  const imgRef = useCallback(
    (img: HTMLImageElement | null) => {
      if (!img || !img.complete) return;
      measure(img);
      onStatus(img.naturalWidth > 0 ? "load" : "error");
    },
    [onStatus, measure],
  );

  const placeholder = <PhotoPlaceholder card={card} />;
  if (source.kind === "none" || showPhotoPlaceholder(source, status)) return placeholder;

  const eager = tileLoading(index) === "eager";
  const priority = fetchPriority ?? (eager ? "high" : "auto");
  const imgClass = photoClass({ eager: eager || preload, status, shape, whole });

  const img =
      source.kind === "optimized" ? (
        <Image
          ref={imgRef}
          src={source.src}
          alt=""
          fill
          sizes={sizes}
          quality={75}
          // next/image takes preload or loading, not both. A preload with
          // fetchPriority "high" also raises its <link> in the head.
          {...(preload
            ? { preload: true, ...(fetchPriority ? { fetchPriority } : {}) }
            : { loading: eager ? "eager" : "lazy", fetchPriority: priority } as const)}
          onLoad={(event) => {
            measure(event.currentTarget);
            onStatus("load");
          }}
          onError={() => onStatus("error")}
          className={imgClass}
        />
      ) : (
        // Local data: URLs and photos outside our storage skip the optimizer.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          ref={imgRef}
          src={source.src}
          alt=""
          decoding="async"
          loading={eager ? "eager" : "lazy"}
          fetchPriority={priority}
          onLoad={(event) => {
            measure(event.currentTarget);
            onStatus("load");
          }}
          onError={() => onStatus("error")}
          className={imgClass}
        />
      );

  return (
    <>
      {/* Nothing behind a whole slab: its 3:5 box may be a hair wider than the photo. */}
      {whole ? null : placeholder}
      {turn ? (
        <div data-turn={turn} style={turnedPhotoStyle(turn)}>
          {img}
        </div>
      ) : (
        img
      )}
    </>
  );
}

