"use client";

import Link from "next/link";
import { useState } from "react";
import { Maximize2 } from "lucide-react";
import { useImageLightbox } from "@/components/image-lightbox";
import { shareOfA, sideFigure, tapeRows, type FaceCard, type Matchup, type Side, type Votes } from "@/lib/face-off/game";

export const FOCUS = "outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--background)]";
export const PRIMARY = `tap inline-flex min-h-12 items-center justify-center rounded-full bg-violet-600 px-6 text-15 font-semibold text-white ${FOCUS}`;
export const SECONDARY = `tap inline-flex min-h-12 items-center justify-center rounded-full px-6 text-15 font-semibold ring-1 ring-zinc-300 ring-inset dark:ring-white/20 ${FOCUS}`;

/** The seam never goes so far that a side's number has no room. */
export const SEAM_MIN = 0.32;

export function cardName(card: FaceCard): string {
  const plain = /^(?:base)?$/i.test(card.parallel.trim());
  return [card.player, card.yearLabel, card.setName, plain ? "" : card.parallel, card.serialRun ? `numbered to ${card.serialRun}` : "", card.grade].filter(Boolean).join(", ");
}

/** A card photo in a card's shape. A sideways photo keeps its whole width. */
export function CardPhoto({ card, className = "", eager = false }: { card: FaceCard; className?: string; eager?: boolean }) {
  const [wide, setWide] = useState(false);
  const [broken, setBroken] = useState(false);
  return (
    <span className={`relative block aspect-[5/7] overflow-hidden rounded-lg bg-zinc-900 ${className}`}>
      {broken ? (
        <span className="grid h-full place-items-center px-2 text-center text-13 font-medium text-zinc-300">{card.player}</span>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element -- collectors' photos are already hosted and sized
        <img
          src={card.imageUrl}
          alt=""
          draggable={false}
          decoding="async"
          loading={eager ? "eager" : "lazy"}
          ref={(img) => {
            if (img?.complete && img.naturalWidth > img.naturalHeight && !wide) setWide(true);
          }}
          onLoad={(event) => setWide(event.currentTarget.naturalWidth > event.currentTarget.naturalHeight)}
          onError={() => setBroken(true)}
          className={`h-full w-full select-none [-webkit-touch-callout:none] ${wide ? "object-contain" : "object-cover"}`}
        />
      )}
    </span>
  );
}

/**
 * Two cards on a split floor. The slanted seam is the chart: when the votes come in it slides
 * to where they fell, and the side you picked turns purple.
 */
export function Stage({
  a,
  b,
  picked,
  votes = null,
  question,
  prompt,
  onPick,
  enter = "both",
  busy = false,
  dim = true,
  figures = true,
}: {
  a: FaceCard;
  b: FaceCard;
  picked: Side | null;
  votes?: Votes | null;
  /** The question, on the floor under the cards until the votes land there. */
  question?: string;
  /** Read out before each card's name: "Pick". */
  prompt: string;
  onPick: (side: Side) => void;
  /** Which card slides in when this stage appears. */
  enter?: "both" | Side;
  /** No picks right now. */
  busy?: boolean;
  /** Fade the card that lost. Off while a Winner stays champion waits for the next pick. */
  dim?: boolean;
  /** The band of numbers under the cards. */
  figures?: boolean;
}) {
  const share = votes ? Math.min(1 - SEAM_MIN, Math.max(SEAM_MIN, shareOfA(votes))) : 0.5;
  const sides = [
    { side: "a" as const, card: a },
    { side: "b" as const, card: b },
  ];
  return (
    <div data-face-stage="" data-picked={picked ?? undefined} className="relative isolate overflow-hidden rounded-2xl bg-zinc-200 dark:bg-zinc-800">
      <span
        aria-hidden
        className={`absolute inset-0 -z-10 bg-violet-600 transition-opacity duration-300 ease-out ${picked === "b" ? "opacity-100" : "opacity-0"}`}
      />
      <span
        aria-hidden
        data-seam={share.toFixed(2)}
        style={{ transform: `translateX(${((share - 0.5) * 50).toFixed(2)}%) skewX(-7deg)` }}
        className="absolute -inset-y-px right-1/2 -z-10 w-[200%] bg-zinc-100 transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none dark:bg-zinc-900"
      >
        <span className={`absolute inset-0 bg-violet-600 transition-opacity duration-300 ease-out ${picked === "a" ? "opacity-100" : "opacity-0"}`} />
      </span>

      <div className="mx-auto grid max-w-2xl grid-cols-2 gap-4 px-4 pt-4">
        {sides.map(({ side, card }) => {
          const won = picked === side && dim;
          const lost = picked !== null && picked !== side && dim;
          const slides = enter === "both" || enter === side;
          return (
            <div
              key={card.id}
              className={`relative ${slides ? (side === "a" ? "face-in-a" : "face-in-b") : ""}`}
            >
              <button
                type="button"
                disabled={busy}
                aria-pressed={picked && dim ? won : undefined}
                aria-label={`${picked && dim ? "" : `${prompt} `}${cardName(card)}`}
                onClick={() => onPick(side)}
                className={`block w-full rounded-lg transition-[transform,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${FOCUS} ${
                  won ? "scale-[1.03]" : lost ? "scale-[0.93] opacity-55" : "active:scale-[0.97]"
                }`}
              >
                <CardPhoto card={card} eager className="shadow-[0_8px_18px_-8px_rgb(0_0_0/0.45)]" />
              </button>
              <LookCloser card={card} />
            </div>
          );
        })}
      </div>
      <span
        aria-hidden
        className={`pointer-events-none absolute left-1/2 -translate-x-1/2 ${figures ? "top-[calc(50%-3.5rem)]" : "top-[calc(50%-1.125rem)]"} grid h-9 w-9 place-items-center rounded-full bg-[var(--background)] text-13 font-medium transition-opacity duration-200 ${picked && dim ? "opacity-0" : ""}`}
      >
        or
      </span>

      {figures ? (
        <div className="relative mx-auto flex h-20 max-w-2xl items-center justify-between px-5" aria-hidden>
          <span className={`absolute inset-x-4 text-center text-[1.0625rem] font-semibold tracking-tight transition-opacity duration-150 ${picked ? "opacity-0" : ""}`}>{question}</span>
          {sides.map(({ side }) => (
            <span
              key={side}
              className={`font-mono text-[1.75rem] leading-none font-medium tabular-nums transition-colors duration-300 ${picked === side ? "text-white" : ""}`}
            >
              {votes ? <Figure votes={votes} side={side} /> : null}
            </span>
          ))}
        </div>
      ) : (
        <div className="h-4" />
      )}
    </div>
  );
}

/** The number rises into place as the seam lands. */
function Figure({ votes, side }: { votes: Votes; side: Side }) {
  return <span className="face-figure inline-block">{sideFigure(votes, side)}</span>;
}

function LookCloser({ card }: { card: FaceCard }) {
  const open = useImageLightbox();
  return (
    <button
      type="button"
      aria-label={`Look closer at ${card.player}`}
      onClick={(event) => open(card.imageUrl, cardName(card), undefined, { origins: [event.currentTarget.parentElement?.querySelector("img")] })}
      className={`absolute top-0 right-0 grid h-11 w-11 place-items-center rounded-full ${FOCUS}`}
    >
      <span className="grid h-7 w-7 place-items-center rounded-full bg-black/60 text-white">
        <Maximize2 aria-hidden className="h-3.5 w-3.5" />
      </span>
    </button>
  );
}

/** Names, then the tape: what each card has, line by line, mirrored around the middle. */
export function Tape({ a, b }: { a: FaceCard; b: FaceCard }) {
  const parallel = (card: FaceCard) => (/^(?:base)?$/i.test(card.parallel.trim()) ? card.setName : `${card.setName} ${card.parallel}`);
  return (
    <div className="mx-auto mt-3 max-w-2xl">
      <div className="grid grid-cols-2 gap-4">
        {[a, b].map((card, index) => (
          <div key={card.id} className={`min-w-0 ${index ? "text-right" : ""}`}>
            <p className="truncate text-15 leading-5 font-semibold tracking-tight">{card.player}</p>
            <p className="truncate text-13 leading-5 text-zinc-600 dark:text-zinc-400">{parallel(card)}</p>
          </div>
        ))}
      </div>
      <dl className="mt-2 divide-y divide-zinc-200 border-y border-zinc-200 dark:divide-white/10 dark:border-white/10">
        {tapeRows(a, b).map((row) => (
          <div key={row.label} className="grid h-8 grid-cols-[1fr_auto_1fr] items-center gap-3 text-13">
            <dd className="order-1 truncate font-medium tabular-nums">{row.a || <None />}</dd>
            <dt className="order-2 text-zinc-500 dark:text-zinc-400">{row.label}</dt>
            <dd className="order-3 truncate text-right font-medium tabular-nums">{row.b || <None />}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function None() {
  return (
    <span className="font-normal text-zinc-400 dark:text-zinc-500">
      <span aria-hidden>–</span>
      <span className="sr-only">None</span>
    </span>
  );
}

/**
 * One pair in a row: both cards, and the same slanted seam between them where the votes fell.
 * `lit` is the purple side: the viewer's pick, or on a finished day the winner.
 */
export function PairRow({ item, index, lit, votes, as: Tag = "li" }: { item: Pick<Matchup, "id" | "a" | "b" | "mine">; index: number; lit: Side | null; votes: Votes; as?: "li" | "div" }) {
  const share = Math.min(1 - SEAM_MIN, Math.max(SEAM_MIN, shareOfA(votes)));
  return (
    <Tag style={{ animationDelay: `${index * 50}ms` }} className="face-row relative isolate flex h-[4.5rem] items-center justify-between gap-3 overflow-hidden rounded-xl bg-zinc-200 px-2 dark:bg-zinc-800">
      <span aria-hidden className={`absolute inset-0 -z-10 ${lit === "b" ? "bg-violet-600" : ""}`} />
      <span
        aria-hidden
        style={{ transform: `translateX(${((share - 0.5) * 50).toFixed(2)}%) skewX(-7deg)` }}
        className={`absolute inset-y-0 right-1/2 -z-10 w-[200%] ${lit === "a" ? "bg-violet-600" : "bg-zinc-100 dark:bg-zinc-900"}`}
      />
      {(["a", "b"] as const).map((side) => (
        <Link
          key={side}
          href={item[side].href}
          aria-label={`${item[side].player}, ${votes[side]} ${votes[side] === 1 ? "pick" : "picks"}${item.mine === side ? ", your pick" : ""}`}
          className={`flex items-center gap-3 rounded-lg ${side === "b" ? "flex-row-reverse" : ""} ${lit === side ? "text-white" : ""} ${FOCUS}`}
        >
          <CardPhoto card={item[side]} className="h-14 w-10 rounded-md" />
          <span className="font-mono text-lg font-medium tabular-nums">{sideFigure(votes, side)}</span>
        </Link>
      ))}
    </Tag>
  );
}
