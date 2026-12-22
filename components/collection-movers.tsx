"use client";

import Link from "next/link";
import { useState } from "react";
import { ShapedCardThumb } from "@/components/card-thumb";
import { ValueChart } from "@/components/charts/value-chart";
import { formatPct, pctTone, type ChangeTone } from "@/lib/chart/range";
import { MOVE_PILL, collectionMinSpan } from "@/lib/chart/theme";
import type { SinceVisit } from "@/lib/collection/since-visit";
import type { MoverCard, MoverRow } from "@/lib/collection/value-series";
import { cardTitle, money, signedMoney } from "@/lib/format";
import type { SportsCard } from "@/lib/types";
import { MoveArrow } from "@/components/move-arrow";

/** A held card as the collection block reads it. */
export type HeroCard = MoverCard & { card: SportsCard };

/** Muted text, shared with the hero. */
export const muted = "text-zinc-500 dark:text-zinc-400";

/** ▲ up, ▼ down, nothing when flat, plus the word for screen readers. */
export { MoveArrow };

export type MoverBasis = "visit" | "week" | "paid";

/** A card that moved since the last visit, with the price it moved from and to. */
export type VisitMover = MoverRow<HeroCard> & { from: number; to: number; delta: number };

/** The last visit's moves for the cards on screen, three at most. The total covers every one that moved. */
export type VisitMoves = { since: string; rows: VisitMover[]; moved: number; delta: number; held: number };

/** The visit's moves for these cards. Null with nothing to say about any of them. */
export function visitMoves(since: SinceVisit | null, cards: readonly HeroCard[], limit = 3): VisitMoves | null {
  if (!since) return null;
  const mine = new Map(cards.filter((card) => !card.sold).map((card) => [card.id, card]));
  const moves = since.moves.filter((move) => mine.has(move.cardId));
  const held = since.held.filter((id) => mine.has(id)).length;
  if (moves.length === 0 && held === 0) return null;
  return {
    since: since.since,
    moved: moves.length,
    held,
    delta: moves.reduce((sum, move) => sum + Math.round(move.delta * 100), 0) / 100,
    rows: moves
      .slice(0, limit)
      .map((move) => ({ card: mine.get(move.cardId) as HeroCard, pct: move.pct, fresh: false, points: [], from: move.from, to: move.to, delta: move.delta })),
  };
}

const HEADING: Record<Exclude<MoverBasis, "visit">, string> = {
  week: "Biggest movers this week",
  paid: "Since you paid",
};

/**
 * The collection's movers, between the hero and the grid: one swipe row of
 * small cards, each with its thumbnail, a brand spark and the real change.
 * Opens on what moved since the last visit; else on the market price change
 * this week; else on the change since the price paid. Two or more of them: a
 * toggle. None: nothing is drawn.
 */
export function TopMovers({
  visit = null,
  week,
  paid,
}: {
  visit?: VisitMoves | null;
  week: MoverRow<HeroCard>[];
  paid: MoverRow<HeroCard>[];
}) {
  const [picked, setPicked] = useState<MoverBasis | null>(null);
  // A week where every price held has no movers: a row of 0.0% is not one.
  const moved = week.some((row) => pctTone(row.pct) !== "flat");
  const sets: Record<MoverBasis, MoverRow<HeroCard>[]> = { visit: visit?.rows ?? [], week: moved ? week : [], paid };
  const shown = (["visit", "week", "paid"] as const).filter((id) => sets[id].length > 0);
  // Looked, and nothing moved: said in one line, so a quiet day is never a blank.
  const steady = visit && visit.moved === 0 && visit.held > 0 ? <SteadyLine visit={visit} /> : null;
  if (!shown.length) return steady;
  const basis = picked && shown.includes(picked) ? picked : shown[0];
  const rows = sets[basis];
  const tone: ChangeTone = !visit || visit.delta === 0 ? "flat" : visit.delta > 0 ? "up" : "down";
  return (
    <section aria-labelledby="top-movers-title" data-movers={basis}>
      {steady}
      <div className="flex h-7 items-center justify-between gap-2">
        <h2 id="top-movers-title" className={`flex min-w-0 items-center gap-2 text-13 font-medium ${basis === "visit" ? "" : muted}`}>
          {basis === "visit" && visit ? (
            <>
              <span className="truncate">Since {visit.since}</span>
              <span
                data-visit-total={tone}
                className={`inline-flex h-6 shrink-0 items-center gap-1 rounded-full px-2 font-mono text-xs font-semibold tabular-nums ${MOVE_PILL[tone]} ${
                  // The smallest phones have room for the day or the total beside three choices. The day wins.
                  shown.length > 2 ? "max-[359px]:hidden" : ""
                }`}
              >
                <MoveArrow tone={tone} />
                {visit.delta === 0 ? money(0) : signedMoney(visit.delta)}
              </span>
            </>
          ) : (
            <span className="truncate">{HEADING[basis === "paid" ? "paid" : "week"]}</span>
          )}
        </h2>
        {shown.length > 1 ? (
          <div role="group" aria-label="Movers basis" className="flex shrink-0 rounded-full bg-zinc-500/10 p-0.5 dark:bg-white/[0.06]">
            {shown.map((id) => (
              <button
                key={id}
                type="button"
                aria-pressed={basis === id}
                onClick={() => setPicked(id)}
                className={`hit-44 rounded-full px-2.5 py-1 text-xs leading-4 font-medium transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-violet-600 ${
                  basis === id
                    ? "bg-white text-zinc-900 shadow-sm dark:bg-white/[0.12] dark:text-zinc-50"
                    : muted
                }`}
              >
                {BASIS_LABEL[id].word}
                <span className="sr-only">: {BASIS_LABEL[id].spoken}</span>
              </button>
            ))}
          </div>
        ) : null}
      </div>
      {/* `relative`: the row holds its own screen-reader words (absolute, 1px). Without it
          the ones in cards scrolled off to the right widen the whole page, which then pans sideways. */}
      <ul
        data-no-pull
        className="relative -mx-4 mt-1 flex snap-x gap-2 overflow-x-auto overscroll-x-contain scroll-px-4 px-4 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {rows.map((row) => (
          <MoverItem key={row.card.id} row={row} basis={basis} />
        ))}
        {/* The total counts these too, so it never looks wrong beside the three shown. */}
        {basis === "visit" && visit && visit.moved > rows.length ? (
          <li className={`flex min-h-14 shrink-0 snap-start items-center px-3 text-13 whitespace-nowrap ${muted}`}>
            and {visit.moved - rows.length} more
          </li>
        ) : null}
      </ul>
    </section>
  );
}

const BASIS_LABEL: Record<MoverBasis, { word: string; spoken: string }> = {
  visit: { word: "Visit", spoken: "since your last visit" },
  week: { word: "Week", spoken: "biggest movers this week" },
  paid: { word: "Paid", spoken: "since you paid" },
};

function SteadyLine({ visit }: { visit: VisitMoves }) {
  return (
    <p data-visit-steady="" className={`mb-1 truncate text-13 leading-5 ${muted}`}>
      {visit.held === 1 ? "1 price" : `${visit.held} prices`} checked since {visit.since}, no change
    </p>
  );
}

/** "$44" or "$43.63": cents only when they carry the change. */
function shortMoney(value: number, whole: boolean): string {
  const text = money(value);
  return whole ? text.replace(/\.\d\d$/, "") : text;
}

/** From and to, in whole dollars when they still read as different. */
export function fromTo(from: number, to: number): string {
  const whole = Number.isInteger(from) && Number.isInteger(to);
  return `${shortMoney(from, whole)} → ${shortMoney(to, whole)}`;
}

function MoverItem({ row, basis }: { row: MoverRow<HeroCard>; basis: MoverBasis }) {
  const visit = basis === "visit" && "delta" in row ? (row as VisitMover) : null;
  // Since the last visit, a move is its dollars: a small % on a big card would read 0.0%.
  const rowTone: ChangeTone = visit ? (visit.delta > 0 ? "up" : "down") : row.fresh ? "flat" : pctTone(row.pct);
  const word = rowTone === "flat" ? "unchanged" : `${rowTone} ${formatPct(row.pct, false)}`;
  const last = row.points[row.points.length - 1]?.value ?? 0;
  const spark = row.points.length >= 2;
  // Since you paid: what was paid goes beside the change. Only cards with a paid value get here.
  const paidLine = basis === "paid" && row.card.paid != null && row.card.paid > 0;
  return (
    <li className="shrink-0 snap-start">
      <Link
        href={`/cards/${row.card.id}`}
        className="tap flex min-h-14 items-center gap-2.5 rounded-2xl border border-zinc-950/[0.07] bg-white py-2 pr-3 pl-2 outline-none focus-visible:ring-2 focus-visible:ring-violet-600 dark:border-white/[0.08] dark:bg-white/[0.04]"
      >
        <ShapedCardThumb card={row.card.card} className="h-10 w-[30px] shrink-0 rounded-md" landscapeClassName="h-[30px] w-10 shrink-0 rounded-md" />
        <span className="min-w-0">
          <span className="block max-w-36 truncate text-13 leading-5 font-medium" title={`${row.card.playerName} · ${cardTitle(row.card.card)}`}>
            {row.card.playerName}
          </span>
          <span className="mt-0.5 flex items-center gap-2">
            <span
              data-gain={rowTone}
              className={`inline-flex h-6 shrink-0 items-center justify-center gap-1 rounded-full px-2 font-mono text-xs font-semibold tabular-nums ${MOVE_PILL[rowTone]}`}
            >
              {row.fresh ? "New" : (
                <>
                  <MoveArrow tone={rowTone} />
                  {visit ? signedMoney(visit.delta) : formatPct(row.pct)}
                </>
              )}
            </span>
            {/* 64x24, reserved, so a card never shifts. Always brand purple, like the collection chart. */}
            {spark ? (
              <span data-spark-slot="" className="flex h-6 w-16 shrink-0 items-center">
                <ValueChart
                  variant="spark"
                  points={row.points}
                  tone="brand"
                  height={24}
                  minSpan={collectionMinSpan(last)}
                  ariaLabel={`${row.card.playerName}, ${word} this week`}
                />
              </span>
            ) : visit ? (
              <span className={`font-mono text-xs leading-4 whitespace-nowrap tabular-nums ${muted}`}>
                {fromTo(visit.from, visit.to)}
              </span>
            ) : paidLine ? (
              <span className={`font-mono text-xs leading-4 tabular-nums ${muted}`}>Paid {money(row.card.paid as number).replace(/\.00$/, "")}</span>
            ) : null}
          </span>
        </span>
      </Link>
    </li>
  );
}
