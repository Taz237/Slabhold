import type { CSSProperties, ReactNode } from "react";
import { initials } from "@/lib/format";
import { slabCompany, slabLabel, slabNumber, slabTone, tileKind, yearSetLine, type SlabTone } from "@/lib/collection/grid";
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
  | "certNumber"
  | "accent"
> & {
  /** Public cards may not say. The grade then decides. */
  conditionType?: SportsCard["conditionType"];
  /** public_cards.grader, when known. */
  grader?: string;
};

/** Flat label colors. Text only, no grader logos. */
const LABEL_TONES: Record<SlabTone, string> = {
  psa: "bg-[#C8102E] text-white",
  bgs: "bg-gradient-to-b from-[#E4E7EB] to-[#B9BEC6] text-zinc-950",
  sgc: "bg-[#111113] text-zinc-50 ring-1 ring-inset ring-white/15",
  cgc: "bg-[#1F5FBF] text-white",
  neutral: "bg-zinc-200 text-zinc-900",
};

/**
 * Made-up sample slabs (landing hero, onboarding) wear a generic label in the
 * brand purple: "Grade 10", no grader name, no barcode. They never imitate a
 * grading company.
 */
const SAMPLE_LABEL = "bg-gradient-to-br from-[#7C3AED] to-[#5B21B6] text-white ring-1 ring-inset ring-white/15";

/** "grader" draws a real card's grader label. "sample" is the generic label above. */
export type SlabLabel = "grader" | "sample";

/** "tile" fills a 3:5 box so grid rows line up. "hug" fits a raw card to its photo. */
export type SlabFit = "tile" | "hug";

/**
 * How a graded card's photo stands in for the drawn slab, so a real case never
 * sits inside a drawn one. "whole-slab": the photo is exactly the real slab and
 * is shown whole. "photo": an uncropped picture (a phone's 3:4, a screenshot)
 * takes the box, with the grade in the corner in case its label is small. Null:
 * the photo is cropped to the card (or sideways), so our case and label go
 * around it. Made-up sample slabs always keep their own label.
 */
export function slabPhoto(card: ArtCard, shape: CardShape, label: SlabLabel = "grader"): "whole-slab" | "photo" | null {
  if (label === "sample" || tileKind(card) !== "slab") return null;
  return shape === "slab" ? "whole-slab" : shape === "photo" || shape === "tall" ? "photo" : null;
}

const FALLBACK_ACCENT = "#7C3AED";

function accentColor(accent: string | null | undefined): string {
  const value = (accent ?? "").trim();
  return /^#[0-9a-f]{3,8}$/i.test(value) ? value : FALLBACK_ACCENT;
}

/**
 * The slab or card around a photo, with no state of its own, so the server can
 * draw it (the landing hero) and so can the collection grid. Fills a 3:5 box.
 * A landscape photo gets a 7:5 window in the same 3:5 tile, so grid rows keep
 * their height and nothing reflows: at the bottom for a raw card (sharing a
 * baseline with portrait cards, right above the name and price), centred
 * under the label for a slab.
 *
 * fit "hug" (posts) draws a raw card as only its photo box, so no empty band
 * sits above it. A slab draws the same either way. When its photo already shows
 * the real slab (slabPhoto), the photo takes the same 3:5 box and the drawn
 * case and label step aside. The box and the tree stay the same, so nothing
 * moves and the photo isn't loaded twice.
 */
export function SlabFrame({
  card,
  shape = "portrait",
  fit = "tile",
  label = "grader",
  children,
}: {
  card: ArtCard;
  shape?: CardShape;
  fit?: SlabFit;
  /** Only made-up sample slabs pass "sample". Real cards keep their grader label. */
  label?: SlabLabel;
  children: ReactNode;
}) {
  const wide = shape === "landscape";
  if (tileKind(card) === "card") {
    const box = `relative ${wide ? "aspect-[7/5]" : "aspect-[5/7]"} w-full overflow-hidden rounded-lg border border-black/10 bg-zinc-900 shadow-[0_10px_24px_-10px_rgba(0,0,0,0.55)] dark:border-white/10`;
    if (fit === "hug") {
      return (
        <div className={box} data-kind="card" data-fit="hug" data-shape={wide ? "landscape" : undefined}>
          {children}
        </div>
      );
    }
    return (
      <div
        className="flex aspect-[3/5] w-full flex-col justify-end"
        data-kind="card"
        data-shape={wide ? "landscape" : undefined}
      >
        <div className={box}>
          {children}
        </div>
      </div>
    );
  }

  if (label === "sample") return <SampleSlab card={card} wide={wide}>{children}</SampleSlab>;

  const tone = slabTone(card);
  const company = slabCompany(card) || "Graded";
  const number = slabNumber(card);
  const qualifier = card.gradeQualifier.trim();
  const cert = card.certNumber.trim();
  const real = slabPhoto(card, shape);
  const grade = real === "photo" ? slabLabel(card) : "";

  return (
    <div
      className={real === "photo" ? PHOTO_SHELL : real ? "relative flex aspect-[3/5] w-full flex-col" : SLAB_SHELL}
      data-kind="slab"
      data-tone={tone}
      data-shape={wide ? "landscape" : undefined}
      data-photo={real ?? undefined}
    >
      {real ? null : (
      <div className={`shrink-0 rounded-[5px] px-1.5 py-1 ${LABEL_TONES[tone]}`}>
        <div className="flex items-start justify-between gap-1.5">
          <div className="min-w-0 flex-1">
            <p className="truncate font-mono text-[7.5px] leading-[10px] font-medium tracking-wider uppercase opacity-80">
              {yearSetLine(card) || "Graded card"}
            </p>
            <p className="truncate text-[9.5px] leading-3 font-extrabold tracking-tight uppercase">
              {card.playerName}
            </p>
          </div>
          <div className="shrink-0 text-right">
            <p className="font-mono text-[7.5px] leading-[10px] font-semibold tracking-wider uppercase opacity-90">
              {company}
            </p>
            <p className="text-[15px] leading-4 font-extrabold tracking-tight tabular-nums">
              {number || "—"}
            </p>
          </div>
        </div>
        <div className="mt-0.5 flex items-center gap-1.5">
          <span
            className="h-1.5 w-8 shrink-0 opacity-60 [background:repeating-linear-gradient(90deg,currentColor_0_1px,transparent_1px_2px,currentColor_2px_4px,transparent_4px_5px)]"
            aria-hidden
          />
          <span className="truncate font-mono text-[7px] leading-[9px] tracking-wider uppercase opacity-75">
            {[qualifier, cert ? `#${cert}` : ""].filter(Boolean).join(" · ")}
          </span>
        </div>
      </div>
      )}
      <div className={real === "photo" ? "h-full w-full" : "flex min-h-0 flex-1 items-center justify-center"}>
        <div
          className={
            real
              ? "relative h-full w-full"
              : `relative ${wide ? "aspect-[7/5] max-h-full w-full" : "aspect-[5/7] h-full max-w-full"} overflow-hidden rounded-[3px] bg-zinc-900 shadow-[0_0_0_1px_rgba(0,0,0,0.25)]`
          }
        >
          {children}
        </div>
      </div>
      {grade ? (
        <span
          data-grade=""
          aria-hidden="true"
          className="pointer-events-none absolute top-1.5 left-1.5 rounded-md bg-zinc-950/70 px-1.5 font-mono text-11 leading-5 font-medium text-white tabular-nums"
        >
          {grade}
        </span>
      ) : null}
      {/* Acrylic glare, top-left. The real slab brings its own. */}
      {real ? null : (
        <span
          className="pointer-events-none absolute inset-0 rounded-[10px] bg-[linear-gradient(135deg,rgba(255,255,255,0.35)_0%,rgba(255,255,255,0.08)_22%,transparent_42%)] mix-blend-screen"
          aria-hidden
        />
      )}
    </div>
  );
}

/** An uncropped photo of a real slab: the same box, edge and shadow a raw card's photo has. */
const PHOTO_SHELL =
  "relative aspect-[3/5] w-full overflow-hidden rounded-[10px] border border-black/10 bg-zinc-900 shadow-[0_10px_24px_-10px_rgba(0,0,0,0.55)] dark:border-white/10";

const SLAB_SHELL =
  "relative flex aspect-[3/5] w-full flex-col gap-1.5 overflow-hidden rounded-[10px] border border-white/25 bg-gradient-to-b from-zinc-100/90 to-zinc-300/70 p-1.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.7),inset_0_0_0_1px_rgba(255,255,255,0.25),inset_0_-8px_18px_rgba(0,0,0,0.12),0_12px_28px_-12px_rgba(0,0,0,0.6)] dark:border-white/15 dark:from-white/[0.14] dark:to-white/[0.04] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.22),inset_0_0_0_1px_rgba(255,255,255,0.05),inset_0_-10px_20px_rgba(0,0,0,0.35),0_14px_30px_-12px_rgba(0,0,0,0.8)]";

/**
 * A made-up slab: the same clear case and photo window as a real one, with a
 * generic purple label. The label keeps the real label's height (a quiet
 * spacer where the barcode row sits), so the photo lands in the same place.
 */
function SampleSlab({ card, wide, children }: { card: ArtCard; wide: boolean; children: ReactNode }) {
  const number = slabNumber(card) || card.grade.trim();
  return (
    <div className={SLAB_SHELL} data-kind="slab" data-label="sample" data-shape={wide ? "landscape" : undefined}>
      <div className={`shrink-0 rounded-[5px] px-1.5 py-1 ${SAMPLE_LABEL}`}>
        <div className="flex items-start justify-between gap-1.5">
          <div className="min-w-0 flex-1">
            <p className="truncate font-mono text-[7.5px] leading-[10px] font-medium tracking-wider text-[#DDD6FE] uppercase">
              {yearSetLine(card) || "Sample card"}
            </p>
            <p className="truncate text-[9.5px] leading-3 font-semibold tracking-tight uppercase">{card.playerName}</p>
          </div>
          <div className="shrink-0 text-right">
            <p className="font-mono text-[7.5px] leading-[10px] font-medium tracking-wider text-[#DDD6FE] uppercase">
              Grade
            </p>
            <p className="text-[15px] leading-4 font-semibold tracking-tight tabular-nums">{number || "—"}</p>
          </div>
        </div>
        <div className="mt-0.5 h-[9px]" aria-hidden />
      </div>
      <div className="flex min-h-0 flex-1 items-center justify-center">
        <div
          className={`relative ${wide ? "aspect-[7/5] max-h-full w-full" : "aspect-[5/7] h-full max-w-full"} overflow-hidden rounded-[3px] bg-zinc-900 shadow-[0_0_0_1px_rgba(0,0,0,0.25)]`}
        >
          {children}
        </div>
      </div>
      <span
        className="pointer-events-none absolute inset-0 rounded-[10px] bg-[linear-gradient(135deg,rgba(255,255,255,0.35)_0%,rgba(255,255,255,0.08)_22%,transparent_42%)] mix-blend-screen"
        aria-hidden
      />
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
