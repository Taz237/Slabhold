"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Plus, Search } from "lucide-react";
import { SwatchDot, focusRing } from "@/components/add-card/flow-ui";
import { matchLine } from "@/lib/scan/confirm";
import type { ScanMatch } from "@/lib/scan/match";
import { MISS_COPY, MISS_FIELDS, MISS_RESULTS_MAX, MISS_SEARCH_MIN, missSearchWords, type MissRead } from "@/lib/scan/miss-finder";

/** The catalog search behind "Find your card". Null: the search itself failed. */
export type FindCards = (query: string, signal: AbortSignal) => Promise<ScanMatch[] | null>;

/** Typing settles this long before a search goes out. */
const SEARCH_PAUSE_MS = 260;

type Found = { status: "idle" } | { status: "looking" } | { status: "done"; query: string; cards: ScanMatch[] } | { status: "down" };

/**
 * A scan that couldn't be sure: what it did read as chips to fix, and "Find your card", already
 * filled in with those words. One tap on a result adds that card. The chips only ever fill the
 * search box: nothing is picked for the collector, and every row names its version.
 */
export function MissFinder({
  read,
  photo,
  find,
  onAdd,
  heading = MISS_COPY.finderTitle,
  focusSearch = false,
}: {
  read: MissRead;
  /** The collector's own scan, small, beside what was read from it. Left out: no picture (it already shows above). */
  photo?: string | null;
  find: FindCards;
  onAdd: (match: ScanMatch) => void;
  heading?: string;
  /** Opened from "Search": the box takes the keyboard. */
  focusSearch?: boolean;
}) {
  const [chips, setChips] = useState<MissRead>(read);
  const [query, setQuery] = useState(() => missSearchWords(read));
  const [found, setFound] = useState<Found>({ status: "idle" });
  const [adding, setAdding] = useState<number | null>(null);
  const searchId = useId();
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (focusSearch) searchRef.current?.focus();
  }, [focusSearch]);

  const words = query.replace(/\s+/g, " ").trim();
  useEffect(() => {
    if (words.length < MISS_SEARCH_MIN) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setFound({ status: "looking" });
      find(words, controller.signal).then(
        (cards) => {
          if (controller.signal.aborted) return;
          setFound(cards ? { status: "done", query: words, cards: cards.slice(0, MISS_RESULTS_MAX) } : { status: "down" });
        },
        () => {
          if (!controller.signal.aborted) setFound({ status: "down" });
        },
      );
    }, SEARCH_PAUSE_MS);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [find, words]);

  /** A fixed chip rewrites the search with the fixed word. */
  function fix(field: keyof MissRead, value: string) {
    const next = { ...chips, [field]: value };
    setChips(next);
    setQuery(missSearchWords(next));
  }

  const short = words.length < MISS_SEARCH_MIN;
  const cards = !short && found.status === "done" ? found.cards : [];

  return (
    <section aria-labelledby={`${searchId}-title`} data-miss="finder" className="space-y-5">
      <div className="flex items-start gap-3">
        <span className={photo === undefined ? "hidden" : "aspect-[5/7] w-14 shrink-0 overflow-hidden rounded-lg bg-zinc-100 ring-1 ring-zinc-900/10 dark:bg-white/[0.06] dark:ring-white/10"}>
          {photo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={photo} alt="Your scan" width={56} height={78} decoding="async" className="h-full w-full object-contain" />
          ) : (
            <span aria-hidden className="grid h-full w-full place-items-center">
              <span className="h-0.5 w-4 rounded-full bg-zinc-300 dark:bg-white/20" />
            </span>
          )}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-13 leading-5 text-zinc-500 dark:text-zinc-400">
            <span className="font-medium text-zinc-700 dark:text-zinc-300">{MISS_COPY.readLabel}</span>
            <span aria-hidden> · </span>
            {MISS_COPY.readHint}
          </p>
          <div role="group" aria-label={MISS_COPY.readLabel} data-miss="chips" className="mt-2 flex flex-wrap gap-2">
            {MISS_FIELDS.map(({ field, label }) => (
              <ReadChip key={field} label={label} value={chips[field]} wide={field === "player" || field === "set"} numeric={field === "year"} onChange={(value) => fix(field, value)} />
            ))}
          </div>
        </div>
      </div>

      <div>
        <label id={`${searchId}-title`} htmlFor={searchId} className="block text-15 leading-5 font-semibold">
          {heading}
        </label>
        <div className="relative mt-2">
          <Search className="pointer-events-none absolute top-1/2 left-4 size-[18px] -translate-y-1/2 text-zinc-500 dark:text-zinc-400" strokeWidth={1.75} aria-hidden />
          <input
            ref={searchRef}
            id={searchId}
            type="search"
            inputMode="search"
            enterKeyHint="search"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={MISS_COPY.searchPlaceholder}
            className={`h-12 w-full rounded-xl border border-zinc-200 bg-white pr-4 pl-11 text-base text-zinc-900 placeholder:text-zinc-500 dark:border-white/10 dark:bg-white/[0.04] dark:text-zinc-50 dark:placeholder:text-zinc-500 [&::-webkit-search-cancel-button]:hidden ${focusRing}`}
          />
        </div>
      </div>

      <div aria-live="polite" data-miss="results" className="min-h-16">
        {short ? (
          <p className="py-3 text-center text-sm leading-5 text-zinc-500 dark:text-zinc-400">{MISS_COPY.typeMore}</p>
        ) : found.status === "down" ? (
          <p className="py-3 text-center text-sm leading-5 text-zinc-600 dark:text-zinc-400">{MISS_COPY.searchDown}</p>
        ) : found.status === "done" && cards.length === 0 ? (
          <p className="py-3 text-center text-sm leading-5 text-zinc-600 dark:text-zinc-400">{MISS_COPY.noResults}</p>
        ) : found.status === "done" ? (
          <>
            <p className="mb-2 text-13 leading-5 text-zinc-500 dark:text-zinc-400">{MISS_COPY.tapToAdd}</p>
            <ul aria-label={MISS_COPY.results} className="divide-y divide-zinc-200 overflow-hidden rounded-2xl border border-zinc-200 dark:divide-white/10 dark:border-white/10">
              {cards.map((card, index) => (
                <li key={`${card.catalogId ?? index}-${card.parallel}`}>
                  <button
                    type="button"
                    disabled={adding !== null}
                    aria-label={`${MISS_COPY.add} ${[card.playerName, matchLine(card), card.parallel].filter(Boolean).join(", ")}`}
                    onClick={() => {
                      setAdding(index);
                      onAdd(card);
                    }}
                    className={`flex min-h-16 w-full items-center gap-3 px-3 py-2.5 text-left transition-colors duration-150 hover:bg-zinc-900/[0.03] active:bg-zinc-900/[0.05] disabled:opacity-60 dark:hover:bg-white/[0.04] dark:active:bg-white/[0.06] ${focusRing}`}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-15 leading-5 font-semibold">{card.playerName}</span>
                      <span className="block break-words text-13 leading-5 text-zinc-600 dark:text-zinc-400">{matchLine(card)}</span>
                      {card.parallel ? (
                        <span className="mt-0.5 flex items-center gap-1.5 text-13 leading-5">
                          <SwatchDot name={card.parallel} size="sm" />
                          <span className="truncate">{card.parallel}</span>
                        </span>
                      ) : null}
                    </span>
                    <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-violet-600 text-white">
                      <Plus className="size-[18px]" strokeWidth={2} />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <ul aria-hidden className="space-y-2">
            {[0, 1, 2].map((row) => (
              <li key={row} className="skeleton-shimmer h-16 rounded-2xl" />
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

/**
 * One thing the scan read, as a chip that is its own text box: tap it and type. An empty chip is
 * dashed and shows its name, so what wasn't read is plain to see.
 */
function ReadChip({ label, value, wide, numeric, onChange }: { label: string; value: string; wide: boolean; numeric: boolean; onChange: (value: string) => void }) {
  const filled = Boolean(value.trim());
  // As wide as its word, within reason: the row wraps, it never scrolls sideways.
  const width = Math.min(Math.max(value.length, label.length, 4) + 1, wide ? 22 : 10);
  return (
    <input
      type="text"
      aria-label={label}
      inputMode={numeric ? "numeric" : "text"}
      autoComplete="off"
      autoCorrect="off"
      spellCheck={false}
      enterKeyHint="done"
      value={value}
      placeholder={label}
      onChange={(event) => onChange(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
      }}
      // 16px text: an iPhone never zooms the page when a chip takes the keyboard.
      style={{ width: `calc(${width}ch + 26px)` }}
      className={`h-11 max-w-full rounded-full border px-3 text-base font-medium text-zinc-900 transition-colors duration-150 placeholder:font-normal placeholder:text-zinc-500 dark:text-zinc-50 dark:placeholder:text-zinc-500 ${
        filled ? "border-zinc-200 bg-white dark:border-white/10 dark:bg-white/[0.06]" : "border-dashed border-zinc-300 bg-transparent dark:border-white/20"
      } ${focusRing}`}
    />
  );
}
