"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { ChevronDown, X } from "lucide-react";
import { CardSlabArt } from "@/components/card-slab-art";
import { SetAndGrade, tileArtCard, tileFocusRing } from "@/components/card-tile";
import { MoveArrow } from "@/components/move-arrow";
import { formatPct, type ChangeTone } from "@/lib/chart/range";
import { gradeText, photoSource, photoStatusAfter, tileKind, yearSetLine, type PhotoStatus } from "@/lib/collection/grid";
import { snapshotDateInNewYork } from "@/lib/collection/totals-shared";
import { readRecapDays } from "@/lib/collection/value-history-read";
import { recapCutoff, recapWeekKey, weekRecap, type CardMove, type RecapDay, type WeekRecap } from "@/lib/collection/week-recap";
import { MOVE_PILL } from "@/lib/chart/theme";
import { isSold, money, signedMoney } from "@/lib/format";
import { loadSupabaseBrowser } from "@/lib/supabase/browser-lazy";
import type { SportsCard } from "@/lib/types";

/**
 * Collection's "This week" strip, the screen the weekly recap push opens: the
 * week's change in big type, then the biggest gain and the biggest drop as
 * the cards themselves. It reads the same answer as the push
 * (lib/collection/week-recap.ts), so the two always agree.
 *
 * The total is green up and red down. Everywhere else a move is purple or
 * gray (MOVE_PILL); this strip is the one place a week is scored, so it gets
 * the two colors a collector reads without thinking. The arrow, the sign and
 * a screen-reader word still carry the direction, never the color alone.
 */

const TOTAL_TONE: Record<ChangeTone, string> = {
  up: "text-emerald-600 dark:text-emerald-400",
  down: "text-rose-600 dark:text-rose-400",
  flat: "text-zinc-900 dark:text-zinc-100",
};

const PCT_PILL: Record<ChangeTone, string> = {
  up: "bg-emerald-500/12 text-emerald-700 dark:bg-emerald-400/12 dark:text-emerald-300",
  down: "bg-rose-500/12 text-rose-700 dark:bg-rose-400/12 dark:text-rose-300",
  flat: "bg-zinc-500/12 text-zinc-600 dark:bg-white/[0.07] dark:text-zinc-400",
};

const shell =
  "week-strip relative overflow-hidden rounded-2xl border border-zinc-950/[0.07] bg-white p-4 dark:border-white/[0.08] dark:bg-white/[0.04]";
const muted = "text-zinc-500 dark:text-zinc-400";
const eyebrow = "text-13 leading-5 font-medium text-violet-700 dark:text-[#A78BFA]";

const shortDay = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

function dayLabel(ymd: string): string {
  const [year, month, day] = ymd.split("-").map(Number);
  if (!year || !month || !day) return "";
  return shortDay.format(new Date(Date.UTC(year, month - 1, day)));
}

function toneOf(value: number): ChangeTone {
  return value > 0 ? "up" : value < 0 ? "down" : "flat";
}

export type StripMover = { move: CardMove; card: SportsCard };

/**
 * The biggest gain and the biggest drop among cards still held in this
 * collection. A mover that was deleted or sold since gives way to the next.
 */
export function weekStripMovers(
  recap: Pick<WeekRecap, "moves">,
  cards: readonly SportsCard[],
): { up: StripMover | null; down: StripMover | null } {
  const held = new Map(cards.filter((card) => !isSold(card)).map((card) => [card.id, card]));
  let up: StripMover | null = null;
  let down: StripMover | null = null;
  // Biggest gain first, so the first rise is the top one and the last fall is the bottom one.
  for (const move of recap.moves) {
    const card = held.get(move.cardId);
    if (!card) continue;
    if (move.delta > 0 && !up) up = { move, card };
    if (move.delta < 0) down = { move, card };
  }
  return { up, down };
}

function MoverArt({ card, index }: { card: SportsCard; index: number }) {
  const source = photoSource(card.photoDataUrl);
  const [photo, setPhoto] = useState<{ src: string | null; status: PhotoStatus }>({
    src: card.photoDataUrl,
    status: "loading",
  });
  const status = photo.src === card.photoDataUrl ? photo.status : "loading";
  const onStatus = useCallback(
    (event: "load" | "error") =>
      setPhoto((current) => ({
        src: card.photoDataUrl,
        status: photoStatusAfter(current.src === card.photoDataUrl ? current.status : "loading", event),
      })),
    [card.photoDataUrl],
  );
  return (
    <CardSlabArt
      card={tileArtCard(card)}
      index={index}
      source={source}
      status={status}
      onStatus={onStatus}
      sizes="(min-width: 640px) 160px, 40vw"
      // A raw card hugs its photo, so no empty band sits above it in the strip. A graded
      // card's photo can be slab-tall, so its height is held and the words never move.
      fit={tileKind(card) === "slab" ? "tile" : "hug"}
    />
  );
}

function Mover({
  mover,
  label,
  index,
  wide,
}: {
  mover: StripMover;
  label: string;
  index: number;
  /** The only mover: art beside the words, across the whole strip. */
  wide: boolean;
}) {
  const { move, card } = mover;
  const tone = toneOf(move.delta);
  const grade = gradeText(card);
  const word = `${tone === "down" ? "down" : "up"} ${formatPct(move.pct, false)} this week`;
  return (
    <Link
      href={`/cards/${card.id}`}
      data-mover={tone}
      aria-label={`${label}: ${card.playerName}, ${word}. Open card`}
      className={`week-mover tap group rounded-xl [-webkit-tap-highlight-color:transparent] ${tileFocusRing} ${
        wide ? "flex items-center gap-4" : "block"
      }`}
      style={{ animationDelay: `${120 + index * 70}ms` }}
    >
      <span
        aria-hidden
        className={`block shrink-0 transition-transform duration-200 ease-[cubic-bezier(0.2,0.7,0.2,1)] motion-safe:group-hover:-translate-y-0.5 motion-reduce:transition-none ${
          wide ? "w-[132px]" : "mx-auto w-full max-w-[160px]"
        }`}
      >
        <MoverArt card={card} index={index} />
      </span>
      <span aria-hidden className={`block min-w-0 ${wide ? "flex-1" : "mt-3"}`}>
        <span className={`block text-13 leading-5 ${muted}`}>{label}</span>
        <span className="mt-0.5 block truncate text-15 leading-5 font-semibold tracking-tight">{card.playerName}</span>
        {/* One line for a raw card. A graded one wraps, so neither the set nor the grade is cut. */}
        <span className={`text-13 leading-5 ${muted} ${grade ? "line-clamp-3 break-words" : "block truncate"}`}>
          <SetAndGrade line={yearSetLine(card)} grade={grade} />
        </span>
        <span className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1">
          <span
            className={`inline-flex h-6 shrink-0 items-center gap-1 rounded-full px-2 font-mono text-xs font-semibold tabular-nums ${PCT_PILL[tone]}`}
          >
            <MoveArrow tone={tone} />
            {formatPct(move.pct)}
          </span>
          <span className={`font-mono text-xs leading-4 tabular-nums ${muted}`}>
            {money(move.from)} → {money(move.to)}
          </span>
        </span>
      </span>
    </Link>
  );
}

function HideButton({ onHide }: { onHide: () => void }) {
  return (
    <button
      type="button"
      aria-label="Hide this week"
      onClick={onHide}
      className="tap -mt-2 -mr-2 grid h-11 w-11 shrink-0 place-items-center rounded-full text-zinc-600 outline-none hover:text-zinc-950 focus-visible:ring-2 focus-visible:ring-violet-600 dark:text-zinc-200 dark:hover:text-white"
    >
      <X className="h-[18px] w-[18px]" aria-hidden />
    </button>
  );
}

/** The thin states, only when the push opened the page: never a blank where the strip was promised. */
function QuietWeek({ title, detail, onHide }: { title: string; detail: string; onHide?: () => void }) {
  return (
    <section aria-labelledby="week-strip-title" data-week-strip="quiet" className={shell}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="week-strip-title" className={eyebrow}>
            This week
          </h2>
          <p className="mt-1 text-17 leading-6 font-semibold tracking-tight text-balance">{title}</p>
          <p className={`mt-1 text-13 leading-5 text-pretty ${muted}`}>{detail}</p>
        </div>
        {onHide ? <HideButton onHide={onHide} /> : null}
      </div>
    </section>
  );
}

export function WeekStripView({
  recap,
  cards,
  opened = false,
  onHide,
}: {
  recap: WeekRecap | null;
  cards: readonly SportsCard[];
  /** The recap push opened this page: a quiet week still gets a line. */
  opened?: boolean;
  onHide?: () => void;
}) {
  const movers = useMemo(() => (recap ? weekStripMovers(recap, cards) : { up: null, down: null }), [recap, cards]);
  if (!recap || recap.priced === 0) {
    return opened ? (
      <QuietWeek
        title="Your first week is still coming in"
        detail="Once your cards have a week of recent sold prices, the change shows up here."
        onHide={onHide}
      />
    ) : null;
  }
  const shown = [movers.up, movers.down].filter((mover): mover is StripMover => mover !== null);
  if (recap.delta === 0 && shown.length === 0) {
    return opened ? (
      <QuietWeek title="No movement this week" detail="Recent sold prices on your cards held steady." onHide={onHide} />
    ) : null;
  }

  const tone = toneOf(recap.delta);
  const total = recap.delta === 0 ? money(0) : signedMoney(recap.delta);
  const steady = recap.priced - recap.up - recap.down;
  const counts = [
    recap.up ? `${recap.up} up` : null,
    recap.down ? `${recap.down} down` : null,
    steady ? `${steady} steady` : null,
  ].filter(Boolean);
  const spoken =
    tone === "flat"
      ? "No change this week"
      : `${tone === "up" ? "Up" : "Down"} ${money(Math.abs(recap.delta))} this week`;
  const pair = shown.length === 2;

  return (
    <section aria-labelledby="week-strip-title" data-week-strip={tone} className={shell}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
          <h2 id="week-strip-title" className={eyebrow}>
            This week
          </h2>
          <span className={`font-mono text-xs leading-5 tabular-nums ${muted}`}>
            {dayLabel(recap.startDate)} – {dayLabel(recap.endDate)}
          </span>
        </div>
        {onHide ? <HideButton onHide={onHide} /> : null}
      </div>

      <p className="mt-1">
        <span className="sr-only">{spoken}</span>
        <span
          aria-hidden
          className={`block font-semibold tracking-tight tabular-nums ${
            total.length > 11 ? "text-[2.25rem] leading-[2.75rem]" : "text-[2.75rem] leading-[3.25rem]"
          } ${TOTAL_TONE[tone]}`}
        >
          {total}
        </span>
      </p>
      <p className={`mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-xs leading-5 tabular-nums ${muted}`}>
        {recap.pct != null && tone !== "flat" ? (
          <span className={`inline-flex h-6 items-center gap-1 rounded-full px-2 font-semibold ${PCT_PILL[tone]}`}>
            <MoveArrow tone={tone} />
            {formatPct(recap.pct)}
          </span>
        ) : null}
        <span>{counts.join(" · ")}</span>
      </p>

      {shown.length ? (
        <div
          data-layout={pair ? "pair" : "one"}
          className={`mt-4 border-t border-zinc-950/[0.06] pt-4 dark:border-white/[0.07] ${
            pair ? "grid grid-cols-2 items-start gap-4 big:grid-cols-1" : ""
          }`}
        >
          {movers.up ? <Mover mover={movers.up} label="Biggest gain" index={0} wide={!pair} /> : null}
          {movers.down ? <Mover mover={movers.down} label="Biggest drop" index={movers.up ? 1 : 0} wide={!pair} /> : null}
        </div>
      ) : null}

      <p className={`mt-4 text-13 leading-5 text-pretty ${muted}`}>
        {`Sold prices via Trawl · ${recap.priced} of ${recap.cards} ${recap.cards === 1 ? "card" : "cards"} with 2+ sales`}
      </p>
    </section>
  );
}

/** The slot while the days load, only when the push opened the page. Sized like a two-mover week. */
function WeekStripSkeleton() {
  return (
    <div className={shell} aria-busy="true">
      <span className="sr-only">Loading this week</span>
      <div className="h-3 w-32 skeleton-shimmer rounded-full" />
      <div className="mt-3 h-11 w-44 skeleton-shimmer rounded-lg" />
      <div className="mt-2 h-5 w-40 skeleton-shimmer rounded-full" />
      <div className="mt-4 grid grid-cols-2 gap-4 border-t border-zinc-950/[0.06] pt-4 dark:border-white/[0.07]">
        {[0, 1].map((index) => (
          <div key={index}>
            <div className="mx-auto aspect-[3/5] w-full max-w-[160px] skeleton-shimmer rounded-[10px]" />
            <div className="mt-3 h-3.5 w-3/4 skeleton-shimmer rounded-full" />
            <div className="mt-1.5 h-3 w-1/2 skeleton-shimmer rounded-full" />
          </div>
        ))}
      </div>
    </div>
  );
}

const HIDE_PREFIX = "slabhold.week-recap.hidden.";
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function readHidden(key: string): boolean {
  try {
    return window.localStorage.getItem(HIDE_PREFIX + key) === "1";
  } catch {
    return false;
  }
}

function hide(key: string) {
  try {
    window.localStorage.setItem(HIDE_PREFIX + key, "1");
  } catch {
    // Private mode or blocked storage: hidden for this visit only.
  }
  sessionHidden.add(key);
  for (const listener of listeners) listener();
}

/** Hidden this visit, for when storage is blocked. */
const sessionHidden = new Set<string>();

type DaysState = { days: RecapDay[] | null; loading: boolean };

/** The saved card days, read once. Off when the server already sent them. */
function useRecapDays(seeded: RecapDay[] | null | undefined, enabled: boolean): DaysState {
  const [state, setState] = useState<DaysState>({ days: null, loading: true });
  const read = enabled && seeded === undefined;
  useEffect(() => {
    if (!read) return;
    let cancelled = false;
    void loadSupabaseBrowser()
      .then(async (supabase) => {
        const days = supabase ? await readRecapDays(supabase) : null;
        if (!cancelled) setState({ days, loading: false });
      })
      // supabase-js failed to load: no strip, like a failed read.
      .catch(() => {
        if (!cancelled) setState({ days: null, loading: false });
      });
    return () => {
      cancelled = true;
    };
  }, [read]);
  if (seeded !== undefined) return { days: seeded, loading: false };
  if (!enabled) return { days: null, loading: false };
  return state;
}

/** Everyday size: the week in one row, opened with a tap. Purple and gray like every other move. */
export function WeekRow({ recap, open, onToggle }: { recap: WeekRecap; open: boolean; onToggle: () => void }) {
  const tone = toneOf(recap.delta);
  const counts = [recap.up ? `${recap.up} up` : null, recap.down ? `${recap.down} down` : null].filter(Boolean).join(" · ");
  return (
    <button
      type="button"
      data-week-row={tone}
      aria-expanded={open}
      onClick={onToggle}
      className="tap flex min-h-12 w-full items-center gap-3 rounded-2xl border border-zinc-950/[0.07] bg-white px-4 text-left outline-none focus-visible:ring-2 focus-visible:ring-violet-600 dark:border-white/[0.08] dark:bg-white/[0.04]"
    >
      <span className="min-w-0 flex-1 truncate text-15 font-medium">
        This week <span className={`text-13 font-normal tabular-nums ${muted}`}>{counts}</span>
      </span>
      <span className={`inline-flex h-6 shrink-0 items-center gap-1 rounded-full px-2 font-mono text-xs font-semibold tabular-nums ${MOVE_PILL[tone]}`}>
        <MoveArrow tone={tone} />
        {recap.delta === 0 ? money(0) : signedMoney(recap.delta)}
      </span>
      <ChevronDown
        aria-hidden
        strokeWidth={1.5}
        className={`h-4 w-4 shrink-0 text-zinc-400 transition-transform duration-200 motion-reduce:transition-none ${open ? "rotate-180" : ""}`}
      />
    </button>
  );
}

/**
 * The strip on Collection, in one of two places. `top`: full size, only when the recap push opened
 * the page, which is what it promised. `row`: every other visit, one row under the value that opens
 * the same strip, so a small weekly drop never stands in front of the collection. `days` comes from the server on a full page load;
 * left out, the browser reads them. Hidden with the X until next Sunday,
 * except when the recap push opened the page.
 */
export function WeekStrip({
  cards,
  days,
  place,
}: {
  cards: readonly SportsCard[];
  days?: RecapDay[] | null;
  place: "top" | "row";
}) {
  const today = snapshotDateInNewYork();
  const weekKey = recapWeekKey(today);
  // The weekly recap push opens /collection?week=1, also over a Collection that is already open.
  const opened = useSearchParams()?.has("week") ?? false;
  const hidden = useSyncExternalStore(
    subscribe,
    () => sessionHidden.has(weekKey) || readHidden(weekKey),
    () => false,
  );
  const [reopened, setReopened] = useState(true);
  const [open, setOpen] = useState(false);
  const mine = opened === (place === "top");
  const read = useRecapDays(days, cards.length > 0 && mine);
  const recap = useMemo(() => (read.days ? weekRecap(read.days, recapCutoff(today)) : null), [read.days, today]);

  if (cards.length === 0 || !mine) return null;
  // The push opened it: shown even if it was hidden earlier this week, until hidden again.
  if (hidden && !(opened && reopened)) return null;
  if (read.loading) return opened ? <WeekStripSkeleton /> : null;
  if (place === "row") {
    if (!recap || recap.priced === 0 || (recap.up === 0 && recap.down === 0)) return null;
    return (
      <div className="space-y-2">
        <WeekRow recap={recap} open={open} onToggle={() => setOpen((now) => !now)} />
        {open ? <WeekStripView recap={recap} cards={cards} onHide={() => hide(weekKey)} /> : null}
      </div>
    );
  }
  return (
    <WeekStripView
      recap={recap}
      cards={cards}
      opened={opened}
      onHide={() => {
        setReopened(false);
        hide(weekKey);
      }}
    />
  );
}
