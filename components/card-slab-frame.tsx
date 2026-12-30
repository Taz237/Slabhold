import type { CSSProperties, ReactNode } from "react";
import { initials } from "@/lib/format";
import { tileKind, yearSetLine } from "@/lib/collection/grid";
import type { SportsCard } from "@/lib/types";
import type { CardShape } from "@/lib/ui/card-shape";

export type ArtCard = Pick<
  SportsCard,
  | "playerName"
  | "year"
  | "yearLabel"
  | "setBrand"
  | "grade"
  | "gradeQualifier"
  | "accent"
> & {
  /** Public cards may not say. The grade then decides. */
  conditionType?: SportsCard["conditionType"];
  /** public_cards.grader, when known. */
  grader?: string;
};

/** "tile" fills a 3:5 box so grid rows line up. "hug" is only the photo's own window. */
export type SlabFit = "tile" | "hug";

const FALLBACK_ACCENT = "#7C3AED";

function accentColor(accent: string | null | undefined): string {
  const value = (accent ?? "").trim();
  return /^#[0-9a-f]{3,8}$/i.test(value) ? value : FALLBACK_ACCENT;
}

/**
 * The window around a card's photo, with no state of its own, so the server can
 * draw it and so can the collection grid. Nothing is ever drawn on the photo:
 * no case, grader label or grade. The window is card-shaped (7:5 for a
 * landscape photo). A graded card's photo that is taller than a card, or holds
 * more than the card, gets a 3:5 one. A photo that is exactly the real slab
 * brings its own edge, so its window has none.
 *
 * fit "tile" stands the window at the bottom of a 3:5 box, right above the name
 * and price, so rows line up and nothing moves when a photo loads. fit "hug"
 * is the window alone, with no empty band above it.
 */
export function SlabFrame({
  card,
  shape = "portrait",
  fit = "tile",
  children,
}: {
  card: ArtCard;
  shape?: CardShape;
  fit?: SlabFit;
  children: ReactNode;
}) {
  const kind = tileKind(card);
  const wide = shape === "landscape";
  const tall = kind === "slab" && !wide && shape !== "portrait";
  const edge =
    kind === "slab" && shape === "slab"
      ? ""
      : " overflow-hidden rounded-lg border border-black/10 bg-zinc-900 shadow-[0_10px_24px_-10px_rgba(0,0,0,0.55)] dark:border-white/10";
  const box = `relative ${wide ? "aspect-[7/5]" : tall ? "aspect-[3/5]" : "aspect-[5/7]"} w-full${edge}`;
  const marks = { "data-kind": kind, "data-shape": wide ? "landscape" : undefined, "data-tall": tall ? "" : undefined };
  if (fit === "hug") {
    return (
      <div className={box} data-fit="hug" {...marks}>
        {children}
      </div>
    );
  }
  return (
    <div className="flex aspect-[3/5] w-full flex-col justify-end" {...marks}>
      <div className={box}>{children}</div>
    </div>
  );
}

/** Designed stand-in for a missing or broken photo. */
export function PhotoPlaceholder({ card }: { card: ArtCard }) {
  const accent = accentColor(card.accent);
  const style: CSSProperties = {
    backgroundImage: [
      "repeating-linear-gradient(135deg, rgba(255,255,255,0.07) 0 1px, transparent 1px 7px)",
      "linear-gradient(115deg, transparent 30%, rgba(255,255,255,0.12) 45%, transparent 60%)",
      `linear-gradient(160deg, ${accent} 0%, color-mix(in oklab, ${accent} 45%, #09090b) 55%, #09090b 100%)`,
    ].join(", "),
  };
  return (
    <div
      className="absolute inset-0 flex flex-col items-center justify-center px-2 text-center text-white"
      style={style}
      data-placeholder
      aria-hidden
    >
      <span className="text-3xl font-semibold tracking-tight drop-shadow-sm">
        {initials(card.playerName) || "?"}
      </span>
      <span className="mt-1 line-clamp-2 font-mono text-[9px] leading-3 tracking-wider text-white/75 uppercase">
        {yearSetLine(card)}
      </span>
    </div>
  );
}
