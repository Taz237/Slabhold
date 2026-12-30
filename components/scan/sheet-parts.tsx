"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ChevronRight, ScanLine, X } from "lucide-react";
import { Chip, PrimaryButton, QuietButton, RunBadge, SectionLabel, SwatchDot, focusRing } from "@/components/add-card/flow-ui";
import { BACK_COPY, missingFields } from "@/lib/scan/back-step";
import { money } from "@/lib/format";
import { quickCompLimitMessage } from "@/lib/quick-comp/respond";
import { COMP_COPY, lastSale, soldCount, type SoldsState } from "@/lib/scan/comp";
import { CONFIRM_COPY, gradeLabel, maskCert, matchLine, setWithInsert, versionLabel, type ParallelPick } from "@/lib/scan/confirm";
import type { FieldSureness, ScanMatch } from "@/lib/scan/match";
import type { ProductParallel } from "@/lib/cards/product-data";
import { isUnnamedLabel } from "@/lib/scan/scan-sales";
import { ASK_COPY } from "@/lib/scan/version-ask";
import { VERSION_COPY, versionRowsShown, type VersionRow } from "@/lib/scan/version-list";
import { CardSheen } from "@/components/card-sheen";
import { ListingThumb } from "@/components/scan/listing-photo";
import { ScanSureLabel } from "@/components/scan/scan-sure";
import type { ScanSure } from "@/lib/scan/scan-sure";
import { cardTilt } from "@/lib/ui/card-tilt";

/** The scanner's bottom sheet: a labelled modal dialog with a grabber, a title and Close. */
export function SheetFrame({
  title,
  busy = false,
  variant = "sheet",
  onClose,
  children,
}: {
  title: string;
  busy?: boolean;
  /**
   * "scene": the scan reveal. Taller, over a blurred and dimmed screen, with a
   * small title so the card leads. "sheet": the plain bottom sheet.
   */
  variant?: "sheet" | "scene";
  onClose: () => void;
  children: ReactNode;
}) {
  const scene = variant === "scene";
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    dialogRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center md:items-center">
      <button
        type="button"
        aria-label={CONFIRM_COPY.close}
        tabIndex={-1}
        onClick={onClose}
        className={`absolute inset-0 motion-safe:animate-[lightbox-fade_180ms_cubic-bezier(0.22,1,0.36,1)_both] ${
          scene ? "glass-scrim bg-zinc-950/70 backdrop-blur-xl" : "bg-zinc-950/50"
        }`}
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-busy={busy}
        tabIndex={-1}
        className={`relative flex w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-zinc-200 bg-[var(--background)] pb-[env(safe-area-inset-bottom)] outline-none motion-safe:animate-[composer-in_320ms_cubic-bezier(0.22,1,0.36,1)_both] motion-reduce:animate-[add-fade_200ms_ease-out_both] md:rounded-3xl dark:border-white/10 ${
          scene ? "max-h-[94dvh] rounded-t-[28px] shadow-[0_-16px_48px_rgba(9,9,11,0.4)]" : "max-h-[88dvh]"
        }`}
      >
        <div aria-hidden className="mx-auto mt-2 h-1 w-9 rounded-full bg-zinc-300 dark:bg-white/20" />
        <div className="flex items-center justify-between gap-2 pr-2 pl-5 pt-2">
          <h2
            id={titleId}
            className={scene ? "text-13 font-medium text-zinc-500 dark:text-zinc-400" : "text-17 font-semibold tracking-tight"}
          >
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={CONFIRM_COPY.close}
            className={`inline-flex size-11 items-center justify-center rounded-full text-zinc-500 dark:text-zinc-400 hover:bg-zinc-900/5 dark:hover:bg-white/10 ${focusRing}`}
          >
            <X className="size-5" aria-hidden />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pt-2 pb-4">{children}</div>
      </div>
    </div>
  );
}

/** A value the scan wasn't sure of reads muted, and says so to screen readers. */
function Field({ sureness, children }: { sureness: FieldSureness; children: string }) {
  if (!children) return null;
  if (sureness !== "unsure") return <span>{children}</span>;
  return (
    <span className="text-zinc-500 dark:text-zinc-400">
      {children}
      <span className="sr-only"> ({CONFIRM_COPY.notSure.toLowerCase()})</span>
    </span>
  );
}

export function CardPhoto({ photo, name, onTap, tapLabel }: { photo: string | null; name: string; /** A hit: the photo replays its effect. */ onTap?: () => void; tapLabel?: string }) {
  if (photo) {
    const image = (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={photo}
        alt={`Your scan of ${name}`}
        width={80}
        height={112}
        className={`aspect-[5/7] w-20 rounded-lg bg-zinc-900 object-contain shadow-[0_6px_16px_rgba(9,9,11,0.18)] ring-1 ${onTap ? "ring-violet-500/70" : "ring-zinc-900/10 dark:ring-white/10"}`}
      />
    );
    if (!onTap) return image;
    return (
      <button type="button" onClick={onTap} aria-label={tapLabel} className={`block rounded-lg ${focusRing}`}>
        {image}
      </button>
    );
  }
  const initials = name
    .split(" ")
    .map((part) => part[0] ?? "")
    .join("")
    .slice(0, 2)
    .toUpperCase();
  return (
    <div
      role="img"
      aria-label="No photo"
      className="grid aspect-[5/7] w-20 place-items-center rounded-lg bg-gradient-to-b from-zinc-100 to-zinc-200 ring-1 ring-zinc-900/10 dark:from-white/[0.08] dark:to-white/[0.03] dark:ring-white/10"
    >
      <span aria-hidden className="font-mono text-sm text-zinc-500 dark:text-zinc-400">
        {initials}
      </span>
    </div>
  );
}

/** The quiet tags under the name: grade, cert, RC and the rest. */
const heroTag = "inline-flex h-7 items-center rounded-full px-3 font-mono text-xs font-medium tabular-nums";

/**
 * "Your card": the card lands big and centered, about 45% of the sheet wide, on a soft purple glow,
 * and one band of light crosses it as the sheet opens (none under reduced motion). Under it the
 * name: the player big, the year, set and card # smaller, and the serial as a purple pill.
 */
export function CardHero({
  photo,
  match,
  rise,
  onPhotoTap,
  photoTapLabel,
  sure = null,
}: {
  photo: string | null;
  match: ScanMatch;
  /** The name's entrance when the reveal's card has just landed in the hero's slot. */
  rise?: string;
  /** A hit: tapping the card replays its effect. */
  onPhotoTap?: () => void;
  photoTapLabel?: string;
  /** How sure this result is. Null on a sheet that doesn't say (a preview with no read behind it). */
  sure?: ScanSure | null;
}) {
  const grade = gradeLabel(match.grade);
  const cert = maskCert(match.grade?.certNumber ?? "");
  const name = match.playerName || "this card";
  const card = photo ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={photo}
      alt={`Your scan of ${name}`}
      width={208}
      height={291}
      decoding="async"
      className={`aspect-[5/7] w-full rounded-2xl bg-zinc-900 object-contain shadow-[0_24px_48px_-12px_rgba(9,9,11,0.6)] ring-1 ${onPhotoTap ? "ring-violet-500/70" : "ring-zinc-900/10 dark:ring-white/10"}`}
    />
  ) : (
    <div
      role="img"
      aria-label="No photo"
      className="grid aspect-[5/7] w-full place-items-center rounded-2xl bg-gradient-to-b from-zinc-100 to-zinc-200 shadow-[0_24px_48px_-12px_rgba(9,9,11,0.35)] ring-1 ring-zinc-900/10 dark:from-zinc-800 dark:to-zinc-900 dark:ring-white/10"
    >
      <span aria-hidden className="size-10 rounded-full bg-zinc-900/[0.06] dark:bg-white/10" />
    </div>
  );
  return (
    <div>
      <div data-slot="card-hero" className="relative flex justify-center pt-2 pb-2">
        <div
          data-hero-glow
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-1/2 aspect-square w-[80%] max-w-[22rem] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(closest-side,rgba(124,58,237,0.6),rgba(91,33,182,0.24)_55%,transparent)] blur-2xl"
        />
        <div ref={photo ? cardTilt : undefined} data-hero-card className="relative w-[45%] max-w-[13rem]">
          {onPhotoTap ? (
            <button type="button" onClick={onPhotoTap} aria-label={photoTapLabel} className={`block w-full rounded-2xl ${focusRing}`}>
              {card}
            </button>
          ) : (
            card
          )}
          <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden rounded-2xl">
            <div
              data-hero-shine
              className="absolute -inset-y-[10%] left-0 w-[42%] bg-gradient-to-r from-transparent via-white/40 to-transparent opacity-0 mix-blend-screen motion-safe:animate-[reveal-sweep-final_900ms_cubic-bezier(0.22,1,0.36,1)_380ms_both]"
            />
          </div>
          {photo ? <CardSheen className="rounded-2xl" /> : null}
        </div>
      </div>
      <div data-slot="card-name" className={`mt-4 flex flex-col items-center text-center ${rise ?? ""}`}>
        <p data-slot="player" className="text-[1.75rem] leading-8 font-semibold tracking-tight text-balance">
          <Field sureness={match.sureness.player}>{match.playerName || CONFIRM_COPY.playerOpen}</Field>
        </p>
        <p className="mt-2 text-15 leading-5 text-zinc-600 text-balance dark:text-zinc-400">
          <Field sureness={match.sureness.year}>{match.yearLabel}</Field>{" "}
          <Field sureness={match.sureness.set}>{setWithInsert(match)}</Field>
          {match.cardNumber ? (
            <>
              {" "}
              <span className="font-mono tabular-nums">
                <Field sureness={match.sureness.number}>{`#${match.cardNumber}`}</Field>
              </span>
            </>
          ) : null}
        </p>
        {match.subset ? <p className="mt-1 text-sm leading-5 text-zinc-600 dark:text-zinc-400">{match.subset}</p> : null}
        {match.playerNew ? <p className="mt-1 text-xs leading-5 text-zinc-500 dark:text-zinc-400">{CONFIRM_COPY.playerNew}</p> : null}
        {sure ? <ScanSureLabel sure={sure} /> : null}
        {grade || cert || match.isRookie || match.isAuto || match.isRelic || match.firstBowman || match.serialRun ? (
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            {match.serialRun ? (
              // The print run the card showed, even with the parallel still open.
              <span
                data-slot="serial"
                className={`${heroTag} bg-violet-600/15 text-13 text-violet-700 ring-1 ring-violet-500/30 ring-inset dark:text-[#A78BFA]`}
              >
                <span className="sr-only">Numbered </span>
                {match.serialNo ? `${match.serialNo}/${match.serialRun}` : `/${match.serialRun}`}
              </span>
            ) : null}
            {grade ? <span className={`${heroTag} ring-1 ring-zinc-900/15 ring-inset dark:ring-white/20`}>{grade}</span> : null}
            {cert ? (
              <span className="font-mono text-xs leading-5 text-zinc-500 tabular-nums dark:text-zinc-400">
                <span className="sr-only">Cert ending </span>
                <span aria-hidden>Cert </span>
                {cert}
              </span>
            ) : null}
            {match.isRookie ? <span className={`${heroTag} bg-zinc-900/[0.05] text-zinc-600 dark:bg-white/[0.06] dark:text-zinc-300`}>RC</span> : null}
            {match.firstBowman ? <span className={`${heroTag} bg-zinc-900/[0.05] text-zinc-600 dark:bg-white/[0.06] dark:text-zinc-300`}>1st Bowman</span> : null}
            {match.isAuto ? <span className={`${heroTag} bg-zinc-900/[0.05] text-zinc-600 dark:bg-white/[0.06] dark:text-zinc-300`}>Auto</span> : null}
            {match.isRelic ? <span className={`${heroTag} bg-zinc-900/[0.05] text-zinc-600 dark:bg-white/[0.06] dark:text-zinc-300`}>Patch</span> : null}
          </div>
        ) : null}
        {sure?.label === "Not sure" ? null : (
          <div className="mt-2 empty:hidden">
            <ListingThumb match={match} scan={photo} label />
          </div>
        )}
      </div>
    </div>
  );
}

/** The hero card's top inside the sheet (its pt-2), and its width cap: where the reveal's card lands. */
export const HERO_TOP_PX = 8;
export const HERO_MAX_PX = 208;

/**
 * A picked chip pops: filled purple (the chip's own), lifted 2px with a purple shadow. The others go
 * quiet: no fill, muted text. The lift rests under reduced motion.
 */
export const CHIP_PICK =
  "aria-pressed:[transform:translateY(-2px)] aria-pressed:shadow-[0_8px_18px_-8px_rgba(124,58,237,0.8)] motion-reduce:aria-pressed:[transform:none] aria-[pressed=false]:bg-transparent aria-[pressed=false]:text-zinc-600 dark:aria-[pressed=false]:bg-transparent dark:aria-[pressed=false]:text-zinc-300";

/**
 * A sideways row of chips, edge to edge on the sheet. It scrolls smoothly and snaps, and a fade at
 * its right edge says there is more. The row ends with room past the fade, so the last chip clears it.
 */
export function ChipRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="relative -mx-5">
      <div
        role="group"
        aria-label={label}
        className="flex snap-x scroll-px-5 scroll-smooth gap-2 overflow-x-auto overscroll-x-contain px-5 pt-1 pb-3 [scrollbar-width:none] after:shrink-0 after:basis-6 after:content-[''] [&::-webkit-scrollbar]:hidden"
      >
        {children}
      </div>
      <div
        data-edge-fade
        aria-hidden
        className="pointer-events-none absolute inset-y-0 right-0 w-12 bg-gradient-to-l from-[var(--background)] to-transparent"
      />
    </div>
  );
}

/** The order the scan reveal fills a card's name in: player, year and set, number, parallel, then tags. */
export const REVEAL_STAGES = ["player", "set", "number", "parallel", "tags"] as const;
export type RevealStage = (typeof REVEAL_STAGES)[number];
/** Time between one part of the name and the next. Quick: the whole name lands in under 700ms. */
export const REVEAL_STEP_MS = 130;

/** Each part slides in after the one before it; with reduced motion it simply fades in. */
function stageMotion(stage: RevealStage): { className: string; style: { animationDelay: string } } {
  return {
    className:
      "motion-safe:animate-[name-fill-in_320ms_cubic-bezier(0.22,1,0.36,1)_both] motion-reduce:animate-[add-fade_200ms_ease-out_both]",
    style: { animationDelay: `${REVEAL_STAGES.indexOf(stage) * REVEAL_STEP_MS}ms` },
  };
}

/**
 * The scan reveal's card: the photo, big and centered, flips in once. It stays
 * mounted while the name fills in under it, so it never flips twice. Reduced
 * motion fades it in instead.
 */
export function RevealCard({ photo }: { photo: string | null }) {
  return (
    <div className="flex justify-center pt-1 pb-5" data-reveal="scan-card">
      <div className="w-36 motion-safe:animate-[card-flip-in_620ms_cubic-bezier(0.2,0.7,0.2,1)_both] motion-reduce:animate-[add-fade_200ms_ease-out_both] [backface-visibility:hidden]">
        {photo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={photo}
            alt="Your scan"
            width={144}
            height={202}
            className="aspect-[5/7] w-36 rounded-xl bg-zinc-900 object-contain shadow-[0_18px_40px_rgba(9,9,11,0.35)] ring-1 ring-zinc-900/10 dark:ring-white/10"
          />
        ) : (
          <div
            role="img"
            aria-label="No photo"
            className="grid aspect-[5/7] w-36 place-items-center rounded-xl bg-gradient-to-b from-zinc-100 to-zinc-200 shadow-[0_18px_40px_rgba(9,9,11,0.25)] ring-1 ring-zinc-900/10 dark:from-white/[0.08] dark:to-white/[0.03] dark:ring-white/10"
          >
            <span aria-hidden className="size-8 rounded-full bg-zinc-900/[0.06] dark:bg-white/10" />
          </div>
        )}
      </div>
    </div>
  );
}

/** While the scan is matched: the name's lines as skeletons, never a spinner. */
export function RevealNameSkeleton({ label }: { label: string }) {
  return (
    <div className="flex flex-col items-center gap-2 pb-2" data-reveal="name-skeleton">
      <p className="sr-only" role="status">
        {label}
      </p>
      <div aria-hidden className="h-6 w-44 rounded-md skeleton-shimmer" />
      <div aria-hidden className="h-4 w-52 rounded-md skeleton-shimmer" />
      <div aria-hidden className="h-4 w-24 rounded-md skeleton-shimmer" />
    </div>
  );
}

/**
 * The card's name, filled in step by step under the flipped card: player,
 * then year and set, then the number, then the parallel picked so far, then
 * the grade, cert (last 4) and tags. A value the scan wasn't sure of reads muted.
 */
export function RevealName({ match, parallel, photo = null }: { match: ScanMatch; parallel: string | null; photo?: string | null }) {
  const grade = gradeLabel(match.grade);
  const cert = maskCert(match.grade?.certNumber ?? "");
  const player = stageMotion("player");
  const set = stageMotion("set");
  const number = stageMotion("number");
  const pick = stageMotion("parallel");
  const tags = stageMotion("tags");
  return (
    <div className="flex flex-col items-center text-center" data-reveal="name">
      <p data-stage="player" className={`text-[1.375rem] leading-7 font-semibold tracking-tight ${player.className}`} style={player.style}>
        <Field sureness={match.sureness.player}>{match.playerName || CONFIRM_COPY.playerOpen}</Field>
      </p>
      <p className="mt-1 text-15 leading-5 text-zinc-600 dark:text-zinc-300">
        <span data-stage="set" className={`inline-block ${set.className}`} style={set.style}>
          <Field sureness={match.sureness.year}>{match.yearLabel}</Field>{" "}
          <Field sureness={match.sureness.set}>{match.setBrand}</Field>
        </span>
        {match.cardNumber ? (
          <>
            {" "}
            <span data-stage="number" className={`inline-block font-mono tabular-nums ${number.className}`} style={number.style}>
              <Field sureness={match.sureness.number}>{`#${match.cardNumber}`}</Field>
            </span>
          </>
        ) : null}
      </p>
      {parallel ? (
        <p
          data-stage="parallel"
          className={`mt-2 inline-flex items-center gap-1.5 text-sm font-medium ${pick.className}`}
          style={pick.style}
        >
          <SwatchDot name={parallel} size="sm" />
          <Field sureness={match.sureness.parallel}>{parallel}</Field>
        </p>
      ) : null}
      {match.subset ? (
        <p className={`mt-1 text-sm leading-5 text-zinc-600 dark:text-zinc-400 ${pick.className}`} style={pick.style}>
          {match.subset}
        </p>
      ) : null}
      {match.playerNew ? (
        <p className={`mt-1 text-xs leading-5 text-zinc-500 dark:text-zinc-400 ${tags.className}`} style={tags.style}>
          {CONFIRM_COPY.playerNew}
        </p>
      ) : null}
      {grade || cert || match.isRookie || match.isAuto || match.isRelic || match.firstBowman || match.serialRun ? (
        <div data-stage="tags" className={`mt-3 flex flex-wrap items-center justify-center gap-2 ${tags.className}`} style={tags.style}>
          {grade ? (
            <span className="rounded-md border border-zinc-300 px-2 py-0.5 font-mono text-xs leading-5 font-medium tabular-nums dark:border-white/20">
              {grade}
            </span>
          ) : null}
          {cert ? (
            <span className="font-mono text-xs leading-5 text-zinc-500 dark:text-zinc-400 tabular-nums">
              <span className="sr-only">Cert ending </span>
              <span aria-hidden>Cert </span>
              {cert}
            </span>
          ) : null}
          {match.serialRun ? (
            <span className="font-mono text-xs leading-5 font-medium tabular-nums">
              <span className="sr-only">Numbered </span>
              {match.serialNo ? `${match.serialNo}/${match.serialRun}` : `/${match.serialRun}`}
            </span>
          ) : null}
          {match.isRookie ? <span className="font-mono text-xs leading-5 text-zinc-500 dark:text-zinc-400">RC</span> : null}
          {match.firstBowman ? <span className="font-mono text-xs leading-5 text-zinc-500 dark:text-zinc-400">1st Bowman</span> : null}
          {match.isAuto ? <span className="font-mono text-xs leading-5 text-zinc-500 dark:text-zinc-400">Auto</span> : null}
            {match.isRelic ? <span className="font-mono text-xs leading-5 text-zinc-500 dark:text-zinc-400">Patch</span> : null}
        </div>
      ) : null}
      <div className={`mt-2 empty:hidden ${tags.className}`} style={tags.style}>
        <ListingThumb match={match} scan={photo} label />
      </div>
    </div>
  );
}

/** The parallel options for this match: the matcher's list, or the one it read. */
export function parallelOptionsFor(match: ScanMatch): ProductParallel[] {
  if (match.parallelOptions.length > 0) return match.parallelOptions;
  return match.parallel ? [{ name: match.parallel, serialRun: match.serialRun }] : [];
}

/** One tap per parallel: a scrolling row of swatch chips. */
export function ParallelStrip({
  options,
  pick,
  deferred = false,
  hint,
  somethingElse = true,
  insertName,
  onChange,
  onChoose,
}: {
  /** "Change version", on a strip too long to look through: back to the questions. */
  onChange?: () => void;
  options: ProductParallel[];
  pick: ParallelPick;
  /** The card is this insert: its plain version reads as the insert, never "Base". */
  insertName?: string;
  /** "Something else" is selected. */
  deferred?: boolean;
  /** Shown beside the label, e.g. "Pick the parallel". */
  hint?: string | null;
  somethingElse?: boolean;
  onChoose: (next: ParallelPick) => void;
}) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <SectionLabel>{CONFIRM_COPY.parallel}</SectionLabel>
        {hint ? <p className="mb-2 text-right text-13 text-zinc-500 dark:text-zinc-400">{hint}</p> : null}
      </div>
      <ChipRow label={CONFIRM_COPY.parallel}>
        {options.map((option) => (
          <Chip
            key={option.name}
            selected={pick?.name === option.name}
            onClick={() => onChoose({ name: option.name, serialRun: option.serialRun })}
            aria-label={option.serialRun ? `${versionLabel(option.name, insertName)}, numbered to ${option.serialRun}` : versionLabel(option.name, insertName)}
            className={`shrink-0 snap-start pl-3 ${CHIP_PICK}`}
          >
            <SwatchDot name={option.name} size="sm" />
            {versionLabel(option.name, insertName)}
            {option.serialRun ? <RunBadge run={option.serialRun} /> : null}
          </Chip>
        ))}
        {somethingElse ? (
          <Chip selected={deferred} onClick={() => onChoose(null)} className={`shrink-0 snap-start ${CHIP_PICK}`}>
            {CONFIRM_COPY.somethingElse}
          </Chip>
        ) : null}
      </ChipRow>
      {onChange ? (
        <QuietButton onClick={onChange} className="-ml-3">
          {ASK_COPY.change}
        </QuietButton>
      ) : null}
    </div>
  );
}

/**
 * "Pick your version": every version the card can be, one row each, while its version is open. The
 * ones recent sales name lead with their newest price; the rest say "No recent sales". Nothing is
 * preselected. A long list opens on its closest rows, the rest one tap away.
 */
export function VersionList({
  rows,
  unnamed = [],
  looking = false,
  note = null,
  insertName,
  hidePrices = false,
  open = false,
  onBack,
  onChoose,
}: {
  /** The whole list was asked for ("See all"): every row shows. */
  open?: boolean;
  /** Back to the questions (version-ask.tsx). */
  onBack?: () => void;
  /** One quiet line under the title: "No recent Base sales". */
  note?: string | null;
  rows: readonly VersionRow[];
  /** Sales whose titles name no version: shown under the list, never a row to pick. */
  unnamed?: readonly GroupRow[];
  /** The sold search is still running: prices wait as skeletons, never "No recent sales". */
  looking?: boolean;
  /** The card is this insert: its plain version reads as the insert, never "Base". */
  insertName?: string;
  /** Not sure: keep the sale count, and don't put a dollar on the row as this card's value. */
  hidePrices?: boolean;
  onChoose: (next: ParallelPick) => void;
}) {
  const [all, setAll] = useState(open);
  const shown = all ? rows : versionRowsShown(rows);
  const id = useId();
  return (
    <section data-slot="pick-version" aria-labelledby={`${id}-title`} className="rounded-2xl border border-zinc-200 px-4 pt-4 pb-2 dark:border-white/10">
      <h3 id={`${id}-title`} className="text-15 font-semibold">
        {VERSION_COPY.title}
      </h3>
      {onBack ? (
        <QuietButton onClick={onBack} className="-ml-3">
          {ASK_COPY.back}
        </QuietButton>
      ) : null}
      {note ? <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">{note}</p> : null}
      {looking ? (
        <p className="sr-only" role="status">
          {COMP_COPY.looking}
        </p>
      ) : null}
      <ul className="mt-2 divide-y divide-zinc-200 dark:divide-white/10">
        {shown.map((row, index) => {
          const name = versionLabel(row.name, insertName);
          const salesId = `${id}-sales-${index}`;
          return (
            <li key={row.name}>
              {/* Named like its chip ("Green, numbered to 10"); its sales are its description. Never preselected. */}
              <button
                type="button"
                data-version={row.name}
                aria-pressed={false}
                onClick={() => onChoose({ name: row.name, serialRun: row.serialRun })}
                aria-label={row.serialRun ? `${name}, numbered to ${row.serialRun}` : name}
                aria-describedby={looking && row.nSales === 0 ? undefined : salesId}
                className={`-mx-2 flex min-h-12 w-[calc(100%+1rem)] items-center justify-between gap-3 rounded-lg px-2 text-left hover:bg-zinc-900/[0.03] dark:hover:bg-white/[0.04] ${focusRing}`}
              >
                <span className="flex min-w-0 items-center gap-2 text-sm font-medium">
                  <SwatchDot name={row.name} size="sm" />
                  <span className="truncate">{name}</span>
                  {row.serialRun ? <RunBadge run={row.serialRun} /> : null}
                </span>
                <span className="flex shrink-0 items-center gap-1 text-right">
                  {row.nSales > 0 ? (
                    <span id={salesId}>
                      {row.lastPriceCents != null && !hidePrices ? <span className="block font-mono text-sm font-medium tabular-nums">{money(row.lastPriceCents / 100)}</span> : null}
                      <span className="block font-mono text-xs text-zinc-500 tabular-nums dark:text-zinc-400">{soldCount(row.nSales)}</span>
                    </span>
                  ) : looking ? (
                    <span aria-hidden className={`h-4 w-12 ${skeletonBar}`} />
                  ) : (
                    <span id={salesId} className="text-xs text-zinc-500 dark:text-zinc-400">
                      {VERSION_COPY.noSales}
                    </span>
                  )}
                  <ChevronRight aria-hidden className="size-4 text-zinc-400" />
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {shown.length < rows.length ? (
        <QuietButton onClick={() => setAll(true)} className="-ml-3">
          Show all {rows.length} versions
        </QuietButton>
      ) : null}
      <SalesWithNoVersion groups={unnamed} />
      {rows.some((row) => row.nSales > 0) || unnamed.length > 0 ? <p className="pt-1 pb-2 text-xs text-zinc-500 dark:text-zinc-400">{COMP_COPY.credit}</p> : null}
    </section>
  );
}

/** Sales whose titles name no version: shown under the versions, never one to pick. */
export function SalesWithNoVersion({ groups }: { groups: readonly GroupRow[] }) {
  if (groups.length === 0) return null;
  return (
    <div className="mt-2 border-t border-zinc-200 pt-3 pb-2 dark:border-white/10">
      <p className="text-13 font-medium text-zinc-500 dark:text-zinc-400">{VERSION_COPY.unnamed}</p>
      <GroupRows groups={groups} />
    </div>
  );
}

/** "Or one of these": tapping a row makes it the top match. */
export function OtherMatches({
  rows,
  onPromote,
  photo = null,
}: {
  rows: ScanMatch[];
  onPromote: (index: number) => void;
  /** The scan, shown beside a listing's photo when one is enlarged. */
  photo?: string | null;
}) {
  if (rows.length <= 1) return null;
  return (
    <div>
      <SectionLabel>{CONFIRM_COPY.others}</SectionLabel>
      <ul className="divide-y divide-zinc-200 rounded-2xl border border-zinc-200 dark:divide-white/10 dark:border-white/10">
        {rows.slice(1).map((match, index) => (
          <li key={`${match.catalogId ?? "read"}-${index}`} className="flex items-center gap-2 py-1 pl-2 big:flex-col big:items-start">
            {/* That exact card's photo from a sold listing, or an empty card. Its own tap target: it enlarges. */}
            <ListingThumb match={match} scan={photo} />
            <button
              type="button"
              onClick={() => onPromote(index + 1)}
              className={`flex min-h-14 min-w-0 flex-1 items-center justify-between gap-3 rounded-r-2xl py-2 pr-4 text-left big:w-full hover:bg-zinc-900/[0.03] dark:hover:bg-white/[0.04] ${focusRing}`}
            >
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium">{match.playerName}</span>
                <span className="block truncate text-13 text-zinc-500 dark:text-zinc-400">{matchLine(match)}</span>
              </span>
              <ChevronRight className="size-4 shrink-0 text-zinc-400" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

const skeletonBar = "skeleton-shimmer rounded-md";

export { skeletonBar };

function saleDay(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

/**
 * Recent sales that name more than one parallel, with the card's still open:
 * each group's count and newest price, and nothing priced until it's picked.
 */
export type GroupRow = { label: string; nSales: number; lastPriceCents?: number | null };

/** A sold group the collector can tap to price their card as that parallel. A run-only group isn't a parallel. */
function tappable(label: string): boolean {
  return !isUnnamedLabel(label);
}

function GroupRows({ groups, onPick, insertName }: { groups: readonly GroupRow[]; onPick?: (label: string) => void; insertName?: string }) {
  return (
    <ul className="mt-2 divide-y divide-zinc-200 dark:divide-white/10">
      {groups.map((group) => {
        const body = (
          <>
            <span>
              {versionLabel(group.label, insertName)}
              <span className="text-zinc-500 dark:text-zinc-400">
                {" · "}
                <span className="font-mono tabular-nums">{group.nSales}</span> {group.nSales === 1 ? "sale" : "sales"}
              </span>
            </span>
            <span className="flex shrink-0 items-center gap-1">
              {group.lastPriceCents != null ? (
                <span className="font-mono font-medium tabular-nums">{money(group.lastPriceCents / 100)}</span>
              ) : null}
              {onPick && tappable(group.label) ? <ChevronRight aria-hidden className="size-4 text-zinc-400" /> : null}
            </span>
          </>
        );
        return (
          <li key={group.label}>
            {onPick && tappable(group.label) ? (
              <button
                type="button"
                onClick={() => onPick(group.label)}
                aria-label={`Show ${versionLabel(group.label, insertName)} sales, ${group.nSales} ${group.nSales === 1 ? "sale" : "sales"}`}
                className={`-mx-2 flex min-h-11 w-[calc(100%+1rem)] items-center justify-between gap-3 rounded-lg px-2 text-left text-sm hover:bg-zinc-900/[0.03] dark:hover:bg-white/[0.04] ${focusRing}`}
              >
                {body}
              </button>
            ) : (
              <div className="flex min-h-10 items-center justify-between gap-3 text-sm">{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function SplitGroups({
  groups,
  missing,
  onPick,
  insertName,
}: {
  groups: { label: string; nSales: number; lastPriceCents: number | null; lastSoldAt: string | null }[];
  /** "Base": an unnumbered card had no Base sales, only other parallels. */
  missing?: "Base";
  /** Tap a group to price the card as that parallel. */
  onPick?: (label: string) => void;
  /** The card is this insert: its plain sales read as the insert, never "Base". */
  insertName?: string;
}) {
  return (
    <div role="status">
      <p className="text-sm font-medium">{missing ? COMP_COPY.noBase : groups.length === 1 ? COMP_COPY.splitOne : COMP_COPY.split}</p>
      <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
        {missing ? COMP_COPY.noBaseBody : groups.length === 1 ? COMP_COPY.splitOneBody : COMP_COPY.splitBody}
      </p>
      <GroupRows groups={groups} onPick={onPick} insertName={insertName} />
    </div>
  );
}

/** Under a Base price on an unnumbered card: the other parallels recent sales name, one tap each. */
export function OtherGroups({ groups, onPick }: { groups: readonly { label: string; nSales: number }[]; onPick: (label: string) => void }) {
  if (groups.length === 0) return null;
  return (
    <div className="mt-4">
      <p className="text-13 font-medium text-zinc-500 dark:text-zinc-400">{COMP_COPY.otherGroups}</p>
      <GroupRows groups={groups} onPick={onPick} />
    </div>
  );
}

/** Under the price: the day it sold and how many sales the line stands on ("Nov 10 · 3 sold"). */
function SaleMeta({ day, nSales }: { day: string; nSales: number }) {
  const parts = [day, nSales > 0 ? soldCount(nSales) : ""].filter(Boolean);
  if (parts.length === 0) return null;
  return <span className="block font-mono text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">{parts.join(" · ")}</span>;
}

/**
 * The card's last eBay sold, one line under the match on the Add card sheet.
 * Looking while the live search runs, then the price and day, or plainly why
 * there isn't one. Never a made-up price.
 */
export function LastSold({
  solds,
  pick = null,
  onPick,
}: {
  solds: SoldsState;
  /** The parallel picked on the sheet: when the sales name it, its own last sale shows. */
  pick?: string | null;
  /** Tap a parallel the sales name to pick it. */
  onPick?: (label: string) => void;
}) {
  const box = "flex min-h-11 items-center justify-between gap-3 rounded-2xl border border-zinc-200 px-4 py-2.5 big:flex-wrap dark:border-white/10";
  if (solds.status === "looking") {
    return (
      <div className={box} aria-busy="true">
        <p className="text-sm text-zinc-500 dark:text-zinc-400" role="status">
          {COMP_COPY.looking}
        </p>
        <div aria-hidden className={`h-5 w-16 ${skeletonBar}`} />
      </div>
    );
  }
  const { comp } = solds;
  if (comp.status === "split") {
    // The picked parallel is one the sales name: its own last sale, the way a priced card shows.
    const picked = pick ? comp.groups.find((group) => group.label.toLowerCase() === pick.toLowerCase()) : undefined;
    if (picked && picked.lastPriceCents != null) {
      const day = saleDay(picked.lastSoldAt);
      return (
        <div className={box} data-slot="last-sold-picked">
          <div className="min-w-0">
            <p className="text-13 font-medium text-zinc-500 dark:text-zinc-400">
              {COMP_COPY.lastSold} · {picked.label}
            </p>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">{COMP_COPY.credit}</p>
          </div>
          <p className="shrink-0 text-right">
            <span className="font-mono text-17 font-semibold tabular-nums">{money(picked.lastPriceCents / 100)}</span>
            <SaleMeta day={day} nSales={picked.nSales} />
          </p>
        </div>
      );
    }
    return (
      <div className="rounded-2xl border border-zinc-200 px-4 py-3 dark:border-white/10">
        <SplitGroups groups={comp.groups} missing={comp.missing} onPick={onPick} />
      </div>
    );
  }
  const sale = lastSale(comp);
  if (sale) {
    const day = saleDay(sale.soldAt);
    return (
      <div className={box}>
        <div className="min-w-0">
          <p className="text-13 font-medium text-zinc-500 dark:text-zinc-400">
            {COMP_COPY.lastSold}
            {comp.status === "ok" && comp.parallel ? ` · ${comp.parallel}` : ""}
          </p>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">{COMP_COPY.credit}</p>
        </div>
        <p className="shrink-0 text-right">
          <span className="font-mono text-17 font-semibold tabular-nums">{money(sale.priceCents / 100)}</span>
          <SaleMeta day={day} nSales={comp.status === "ok" ? comp.nSales : 0} />
        </p>
      </div>
    );
  }
  const message =
    comp.status === "ok" && comp.unclean
      ? COMP_COPY.notClean
      : comp.status === "limited"
        ? quickCompLimitMessage(comp.reason)
        : comp.status === "unavailable"
          ? COMP_COPY.unavailable
          : comp.status === "grade"
            ? COMP_COPY.pickGrader
          : comp.status === "version"
            ? COMP_COPY.pickVersion
            : comp.status === "none" && comp.searched
            ? COMP_COPY.noneSearched
            : COMP_COPY.none;
  return (
    <div className={box} role="status">
      <p className="text-sm text-zinc-600 dark:text-zinc-400">{message}</p>
    </div>
  );
}

/** The parallels the scan's sales name join the chips, so one tapped from the sales list reads selected. */
export function withSoldGroups(
  options: ProductParallel[],
  solds: SoldsState | undefined,
  serialRun: number | null,
  assumedBase: boolean,
): ProductParallel[] {
  if (solds?.status !== "done") return options;
  const comp = solds.comp;
  const groups: { label: string }[] = comp.status === "ok" || comp.status === "split" ? [...(comp.groups ?? [])] : [];
  // A price named by its sales' parallel ("Last sold · Black") offers that parallel too.
  if (comp.status === "ok" && comp.parallel && !groups.some((group) => group.label === comp.parallel)) groups.push({ label: comp.parallel });
  const out = [...options];
  const has = (name: string) => out.some((option) => option.name.toLowerCase() === name.toLowerCase());
  // The Base the sheet is showing reads first and selected.
  if (assumedBase && groups.length > 0 && !has("Base")) out.unshift({ name: "Base", serialRun: null });
  for (const group of groups) {
    if (isUnnamedLabel(group.label) || has(group.label)) continue;
    out.push({ name: group.label, serialRun });
  }
  // No sales yet on a numbered card with no parallel named: last year's parallels at this print run, to tap.
  for (const name of solds.similar?.parallels ?? []) if (!has(name)) out.push({ name, serialRun });
  return out;
}

/**
 * Under the card's name: how the set was settled, or the one question left about it. Sapphire
 * Edition shares its checklist with the regular set and often prints nothing to tell them apart,
 * so it is asked, never guessed.
 */
export function SetNotes({ match, onSapphire, center = false }: { match: ScanMatch; onSapphire?: () => void; center?: boolean }) {
  const fromSales = match.setSource === "sales";
  const ask = !fromSales && Boolean(match.sapphireOption) && Boolean(onSapphire);
  if (!fromSales && !ask) return null;
  return (
    <div className={center ? "flex justify-center" : ""} data-slot="set-notes">
      {fromSales ? <p className="text-13 leading-5 text-zinc-500 dark:text-zinc-400">{CONFIRM_COPY.sapphireFromSales}</p> : null}
      {ask ? (
        <button
          type="button"
          onClick={onSapphire}
          aria-label={`${CONFIRM_COPY.sapphireAsk} Switch to ${match.sapphireOption} and look up its sales`}
          className={`inline-flex min-h-11 items-center rounded-full border border-zinc-300 px-4 text-sm font-medium hover:bg-zinc-900/[0.03] dark:border-white/20 dark:hover:bg-white/[0.04] ${focusRing}`}
        >
          {CONFIRM_COPY.sapphireAsk}
        </button>
      ) : null}
    </div>
  );
}

/** A card back drawn small: a few stat lines, and the card # slot the scan still needs in purple. */
function CardBackSketch() {
  return (
    <div
      aria-hidden
      className="flex aspect-[5/7] w-14 flex-col gap-1 rounded-md border border-zinc-900/10 bg-zinc-100 p-1.5 dark:border-white/10 dark:bg-white/[0.06]"
    >
      <div className="flex items-center justify-between gap-1">
        <span className="h-1 w-3 rounded-sm bg-zinc-900/20 dark:bg-white/20" />
        <span className="h-1.5 w-4 rounded-sm bg-violet-600/80" />
      </div>
      <span className="h-1 w-8 rounded-sm bg-zinc-900/15 dark:bg-white/15" />
      <span className="mt-1 h-px w-full bg-zinc-900/10 dark:bg-white/10" />
      <span className="h-1 w-full rounded-sm bg-zinc-900/10 dark:bg-white/10" />
      <span className="h-1 w-full rounded-sm bg-zinc-900/10 dark:bg-white/10" />
      <span className="h-1 w-3/4 rounded-sm bg-zinc-900/10 dark:bg-white/10" />
      <span className="mt-auto h-1 w-6 rounded-sm bg-zinc-900/15 dark:bg-white/15" />
    </div>
  );
}

const FIELD_LABEL = { year: BACK_COPY.year, set: BACK_COPY.set, number: BACK_COPY.number } as const;

/**
 * "Flip it over": the front alone couldn't pin the year, set or card #. One tap opens the camera
 * for the back; Skip goes on with the front as read. What's still missing reads as quiet tags.
 */
export function FlipStep({ match, onScanBack, onSkip }: { match: ScanMatch | undefined; onScanBack: () => void; onSkip: () => void }) {
  const missing = missingFields(match);
  return (
    <div className="space-y-6" data-step="flip">
      <div className="text-center">
        <h3 className="text-xl font-semibold tracking-tight">{BACK_COPY.title}</h3>
        {match?.playerName ? <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">{match.playerName}</p> : null}
      </div>
      <div className="grid grid-cols-[56px_1fr] items-center gap-4 rounded-2xl border border-zinc-900/10 p-4 dark:border-white/10">
        <CardBackSketch />
        <div className="min-w-0">
          <p className="text-sm leading-5 text-zinc-600 dark:text-zinc-300">{BACK_COPY.body}</p>
          {missing.length > 0 ? (
            <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="text-xs text-zinc-500 dark:text-zinc-400">{BACK_COPY.missing}</span>
              {missing.map((field) => (
                <span key={field} className="rounded-md border border-zinc-900/10 px-1.5 font-mono text-xs leading-5 text-zinc-600 dark:border-white/10 dark:text-zinc-300">
                  {FIELD_LABEL[field]}
                </span>
              ))}
            </p>
          ) : null}
        </div>
      </div>
      <div className="space-y-2">
        <PrimaryButton onClick={onScanBack} className="min-h-14 gap-2 text-15">
          <ScanLine className="size-5" strokeWidth={1.75} aria-hidden />
          {BACK_COPY.scan}
        </PrimaryButton>
        <div className="flex justify-center">
          <QuietButton onClick={onSkip} aria-label={BACK_COPY.skipLabel}>
            {BACK_COPY.skip}
          </QuietButton>
        </div>
      </div>
    </div>
  );
}
