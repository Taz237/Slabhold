"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import { QuietButton, RunBadge, focusRing } from "@/components/add-card/flow-ui";
import { SalesWithNoVersion, VersionList, skeletonBar, type GroupRow } from "@/components/scan/sheet-parts";
import { parallelSwatch } from "@/lib/cards/parallel-swatch";
import { money } from "@/lib/format";
import { COMP_COPY, soldCount } from "@/lib/scan/comp";
import { versionLabel, type ParallelPick } from "@/lib/scan/confirm";
import { QUICK_ADD_COPY } from "@/lib/scan/quick-add";
import { ASK_CHIPS_SHOWN, ASK_COPY, COLOR_LABEL, askStep, backTo, quickRuns, rowsLeft, runAnswer, typedRun, type AskAnswers, type AskColor } from "@/lib/scan/version-ask";
import { VERSION_COPY, type VersionRow } from "@/lib/scan/version-list";

/** The name whose swatch stands for a color answer. */
const SWATCH_OF: Partial<Record<AskColor, string>> = { multi: "Rainbow", brown: "Bronze", aqua: "Aqua" };

/** A small card whose border is the parallel: what the collector is holding, not a dot. */
function SwatchCard({ name, size = "md" }: { name: string; size?: "sm" | "md" | "lg" }) {
  const swatch = parallelSwatch(name);
  return (
    <span
      aria-hidden
      data-swatch={swatch.kind}
      className={`${size === "lg" ? "h-10 w-7 rounded-[5px] p-1" : size === "sm" ? "h-7 w-5 rounded-[4px] p-[3px]" : "h-9 w-6.5 rounded-[5px] p-[3px]"} inline-block shrink-0 ${swatch.ring ? "ring-1 ring-zinc-400/60 dark:ring-white/30" : ""}`}
      style={{ background: swatch.background }}
    >
      <span className="block size-full rounded-[2px] bg-zinc-50/90 dark:bg-zinc-900/90" />
    </span>
  );
}

/** The pinned Add bar's height, which covers the bottom of the sheet. */
const ADD_BAR_PX = 104;

const TILE = `rounded-xl border border-zinc-200 text-left transition-colors hover:border-zinc-300 hover:bg-zinc-900/[0.03] active:bg-zinc-900/[0.06] dark:border-white/10 dark:hover:border-white/20 dark:hover:bg-white/[0.04] dark:active:bg-white/[0.08] ${focusRing}`;

const versionAria = (row: VersionRow, name: string) => (row.serialRun ? `${name}, numbered to ${row.serialRun}` : name);
const runText = (run: number) => (run === 1 ? "1/1" : `/${run}`);

/**
 * "Pick your version" while a card's version is open: is it numbered, what color is it, then the few
 * versions left as big swatch chips. Works while the sold prices are still loading, and nothing
 * moves when they land. Every answer can be taken back, and the whole list is always one tap away.
 */
export function VersionAsk({
  rows,
  order,
  answers,
  onAnswers,
  onChoose,
  onType,
  unnamed = [],
  looking = false,
  note = null,
  insertName,
  hidePrices = false,
}: {
  rows: readonly VersionRow[];
  /** The versions in the scan's own order (its closest first): what the chips keep to. */
  order: readonly string[];
  answers: AskAnswers;
  onAnswers: (next: AskAnswers) => void;
  onChoose: (next: ParallelPick) => void;
  /** "Mine isn't here": Add card, with the version open. */
  onType: () => void;
  unnamed?: readonly GroupRow[];
  /** The sold search is still running: prices wait as skeletons. */
  looking?: boolean;
  note?: string | null;
  insertName?: string;
  /** Not sure of the card: keep the sale count, and no dollar as its value. */
  hidePrices?: boolean;
}) {
  const id = useId();
  const [all, setAll] = useState(false);
  const [typing, setTyping] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const section = useRef<HTMLElement>(null);
  const step = askStep(rows, answers);
  // The question changed because of a tap: the button that had focus is gone, so the new question gets it.
  const at = all ? "all" : typing ? "typing" : `${step.kind}~${answers.run ?? ""}~${answers.color ?? ""}`;
  const shownAt = useRef(at);
  useEffect(() => {
    if (shownAt.current === at) return;
    shownAt.current = at;
    if (at === "typing") return;
    heading.current?.focus({ preventScroll: true });
    // A question that runs under the Add bar comes up to the top; one that starts above the screen comes back into it.
    const long = (section.current?.getBoundingClientRect().bottom ?? 0) > window.innerHeight - ADD_BAR_PX;
    const behavior = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
    (long ? section : heading).current?.scrollIntoView?.({ block: long ? "start" : "nearest", behavior });
  }, [at]);

  const lock = (row: VersionRow) => onChoose({ name: row.name, serialRun: row.serialRun });
  const answer = (next: AskAnswers) => {
    setTyping(false);
    onAnswers(next);
  };

  if (all) {
    return (
      <VersionList
        rows={rows}
        unnamed={unnamed}
        looking={looking}
        note={note}
        insertName={insertName}
        hidePrices={hidePrices}
        onChoose={onChoose}
        open
        onBack={() => setAll(false)}
      />
    );
  }

  const title =
    typing || step.kind === "number"
      ? step.kind === "number" && step.canBePlain
        ? ASK_COPY.numbered
        : ASK_COPY.numberedTo
      : step.kind === "color"
        ? ASK_COPY.color
        : step.kind === "unlisted"
          ? ASK_COPY.notListed
          : VERSION_COPY.title;
  const help = step.kind === "number" ? ASK_COPY.numberHelp : step.kind === "color" ? ASK_COPY.colorHelp : null;

  return (
    <section ref={section} data-slot="pick-version" data-step={step.kind} aria-labelledby={`${id}-title`} className="scroll-mt-4 rounded-2xl border border-zinc-200 px-4 pt-4 pb-2 dark:border-white/10">
      <Trail answers={answers} onBack={(question) => answer(backTo(answers, question))} />
      <h3 id={`${id}-title`} ref={heading} tabIndex={-1} className="scroll-mt-16 text-15 font-semibold outline-none">
        {title}
      </h3>
      {help ? <p className="mt-1 text-13 leading-5 text-zinc-600 dark:text-zinc-400">{help}</p> : null}
      {note ? <p className="mt-1 text-13 leading-5 text-zinc-600 dark:text-zinc-400">{note}</p> : null}
      {looking ? (
        <p className="sr-only" role="status">
          {COMP_COPY.looking}
        </p>
      ) : null}

      <div key={at} className="mt-3 motion-safe:animate-[add-fade_160ms_ease-out_both]">
        {step.kind === "number" ? (
          typing ? (
            <TypeRun onRun={(run) => answer({ run: runAnswer(rows, run) })} />
          ) : (
            <div role="group" aria-labelledby={`${id}-title`} className="grid grid-cols-4 gap-2 big:grid-cols-2">
              {step.base ? (
                <button
                  type="button"
                  data-version={step.base.name}
                  onClick={() => step.base && lock(step.base)}
                  className={`${TILE} col-span-2 inline-flex min-h-12 items-center justify-center gap-2 px-3 text-sm font-medium`}
                >
                  <SwatchCard name={step.base.name} size="sm" />
                  <span className="min-w-0 break-words">{versionLabel(step.base.name, insertName)}</span>
                </button>
              ) : null}
              {step.canBePlain ? (
                <button type="button" onClick={() => answer({ run: "none" })} className={`${TILE} ${step.base ? "col-span-2" : "col-span-full"} min-h-12 px-3 text-center! text-sm font-medium`}>
                  {ASK_COPY.notNumbered}
                </button>
              ) : null}
              {quickRuns(rows).map((run) => (
                <button
                  key={run}
                  type="button"
                  onClick={() => answer({ run })}
                  aria-label={`Numbered to ${run}`}
                  className={`${TILE} min-h-12 text-center! font-mono text-sm font-medium tabular-nums`}
                >
                  {runText(run)}
                </button>
              ))}
            </div>
          )
        ) : step.kind === "color" ? (
          <div role="group" aria-labelledby={`${id}-title`} className="grid grid-cols-3 gap-2 big:grid-cols-2">
            {step.choices.map((choice) =>
              choice.kind === "color" ? (
                <ColorTile key={choice.color} swatch={SWATCH_OF[choice.color] ?? choice.color} onClick={() => answer({ ...answers, color: choice.color })}>
                  {COLOR_LABEL[choice.color]}
                </ColorTile>
              ) : (
                <ColorTile
                  key={`version-${choice.row.name}`}
                  swatch={choice.row.name}
                  data-version={choice.row.name}
                  aria-label={versionAria(choice.row, versionLabel(choice.row.name, insertName))}
                  onClick={() => lock(choice.row)}
                >
                  {versionLabel(choice.row.name, insertName)}
                  {choice.row.serialRun ? <span className="block font-mono text-11 text-zinc-500 tabular-nums dark:text-zinc-400">{runText(choice.row.serialRun)}</span> : null}
                </ColorTile>
              ),
            )}
          </div>
        ) : step.kind === "chips" ? (
          <Chips rows={step.rows} order={order} looking={looking} hidePrices={hidePrices} insertName={insertName} labelledBy={`${id}-title`} onPick={lock} />
        ) : (
          <p className="text-sm leading-5 text-zinc-600 text-pretty dark:text-zinc-400">{ASK_COPY.numberNotListed}</p>
        )}
      </div>

      <div className="-mx-3 mt-1 flex flex-wrap items-center">
        {step.kind === "number" && !typing ? <QuietButton onClick={() => setTyping(true)}>{ASK_COPY.anotherNumber}</QuietButton> : null}
        {step.kind === "number" ? <QuietButton onClick={() => answer({ run: "unsure" })}>{ASK_COPY.notSure}</QuietButton> : null}
        {step.kind === "color" ? <QuietButton onClick={() => answer({ ...answers, color: "unsure" })}>{ASK_COPY.notSure}</QuietButton> : null}
        {step.kind === "chips" ? <QuietButton onClick={onType}>{ASK_COPY.notHere}</QuietButton> : null}
        {step.kind === "unlisted" ? <QuietButton onClick={onType}>{QUICK_ADD_COPY.typeVersion}</QuietButton> : null}
        {step.kind !== "chips" || step.rows.length < rows.length ? <QuietButton onClick={() => setAll(true)}>See all {rows.length} versions</QuietButton> : null}
      </div>
      <SalesWithNoVersion groups={unnamed} />
      {(step.kind === "chips" && step.rows.some((row) => row.nSales > 0)) || unnamed.length > 0 ? (
        <p className="pt-1 pb-2 text-xs text-zinc-500 dark:text-zinc-400">{COMP_COPY.credit}</p>
      ) : null}
    </section>
  );
}

/** What was answered, each one a tap to change. */
function Trail({ answers, onBack }: { answers: AskAnswers; onBack: (question: "run" | "color") => void }) {
  const { run, color } = answers;
  if (run === undefined && color === undefined) return null;
  const runSaid = run === "none" ? ASK_COPY.notNumbered : run === "other" ? ASK_COPY.anotherNumber : run === "unsure" ? "Number not sure" : run != null ? runText(run) : null;
  const colorSaid = color === undefined ? null : color === "unsure" ? "Color not sure" : COLOR_LABEL[color];
  const pill = `-my-1 inline-flex min-h-11 items-center ${focusRing} rounded-full`;
  const face = "inline-flex h-8 items-center gap-1.5 rounded-full bg-zinc-900/[0.05] px-3 text-13 font-medium text-zinc-700 dark:bg-white/[0.08] dark:text-zinc-200";
  return (
    <div data-slot="answers" className="mb-2 flex flex-wrap gap-2">
      {runSaid ? (
        <button type="button" onClick={() => onBack("run")} aria-label={`Change the number, now ${runSaid}`} className={pill}>
          <span className={`${face} ${typeof run === "number" ? "font-mono tabular-nums" : ""}`}>
            {runSaid}
            <X aria-hidden className="size-3.5 text-zinc-500 dark:text-zinc-400" />
          </span>
        </button>
      ) : null}
      {colorSaid ? (
        <button type="button" onClick={() => onBack("color")} aria-label={`Change the color, now ${colorSaid}`} className={pill}>
          <span className={face}>
            {colorSaid}
            <X aria-hidden className="size-3.5 text-zinc-500 dark:text-zinc-400" />
          </span>
        </button>
      ) : null}
    </div>
  );
}

function TypeRun({ onRun }: { onRun: (run: number) => void }) {
  const [text, setText] = useState("");
  const id = useId();
  const run = typedRun(text);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (run) onRun(run);
      }}
    >
      <label htmlFor={id} className="text-13 text-zinc-600 dark:text-zinc-400">
        The number after the slash
      </label>
      <div className="mt-2 flex gap-2">
        {/* 16px text: iPhone zooms the page in on anything smaller. */}
        <input
          id={id}
          value={text}
          inputMode="numeric"
          autoComplete="off"
          enterKeyHint="done"
          placeholder="99"
          // Opened by a tap that asked for it.
          autoFocus
          onChange={(event) => setText(event.target.value)}
          className={`h-12 min-w-0 flex-1 rounded-xl border border-zinc-300 bg-transparent px-3 font-mono text-base tabular-nums outline-none dark:border-white/20 ${focusRing}`}
        />
        <button type="submit" disabled={!run} className={`inline-flex min-h-12 items-center rounded-xl bg-violet-600 px-5 text-sm font-semibold text-white disabled:opacity-40 ${focusRing}`}>
          Next
        </button>
      </div>
    </form>
  );
}

function ColorTile({ swatch, children, onClick, ...props }: { swatch: string; children: ReactNode; onClick: () => void; "aria-label"?: string; "data-version"?: string }) {
  return (
    <button type="button" onClick={onClick} className={`${TILE} flex min-h-24 flex-col items-center justify-start gap-2 px-2 py-3 text-center!`} {...props}>
      <SwatchCard name={swatch} size="lg" />
      <span className="text-13 leading-4 font-medium text-balance break-words">{children}</span>
    </button>
  );
}

/** The versions left, two across. They keep the order they came up in, so a price landing never moves a chip. */
function Chips({
  rows,
  order,
  looking,
  hidePrices,
  insertName,
  labelledBy,
  onPick,
}: {
  rows: readonly VersionRow[];
  order: readonly string[];
  looking: boolean;
  hidePrices: boolean;
  insertName?: string;
  labelledBy: string;
  onPick: (row: VersionRow) => void;
}) {
  const id = useId();
  const [more, setMore] = useState(false);
  // Sales already in: the versions that sold lead. Still loading: the scan's own order, kept once they land.
  const [first] = useState(() => (looking ? order : rows.map((row) => row.name)));
  const place = (row: VersionRow) => {
    const at = first.indexOf(row.name);
    return at < 0 ? first.length : at;
  };
  const sorted = [...rows].sort((a, b) => place(a) - place(b));
  const shown = more ? sorted : sorted.slice(0, ASK_CHIPS_SHOWN);
  return (
    <>
      <ul aria-labelledby={labelledBy} className="grid grid-cols-2 gap-2 big:grid-cols-1">
        {shown.map((row, index) => {
          const name = versionLabel(row.name, insertName);
          const salesId = `${id}-sales-${index}`;
          return (
            <li key={row.name} className="flex">
              <button
                type="button"
                data-version={row.name}
                aria-pressed={false}
                onClick={() => onPick(row)}
                aria-label={versionAria(row, name)}
                aria-describedby={looking && row.nSales === 0 ? undefined : salesId}
                className={`${TILE} flex min-h-18 w-full items-center gap-3 p-3`}
              >
                <SwatchCard name={row.name} />
                <span className="min-w-0">
                  <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm leading-5 font-medium">
                    <span className="min-w-0 break-words">{name}</span>
                    {row.serialRun ? <RunBadge run={row.serialRun} /> : null}
                  </span>
                  {row.nSales > 0 ? (
                    <span id={salesId} className="mt-0.5 block font-mono text-xs leading-4 text-zinc-500 tabular-nums dark:text-zinc-400">
                      {row.lastPriceCents != null && !hidePrices ? <span className="font-medium text-zinc-900 dark:text-zinc-100">{money(row.lastPriceCents / 100)} </span> : null}
                      {soldCount(row.nSales)}
                    </span>
                  ) : looking ? (
                    <span aria-hidden className={`mt-1 block h-3 w-14 ${skeletonBar}`} />
                  ) : (
                    <span id={salesId} className="mt-0.5 block text-xs leading-4 text-zinc-500 dark:text-zinc-400">
                      {VERSION_COPY.noSales}
                    </span>
                  )}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {shown.length < sorted.length ? (
        <QuietButton onClick={() => setMore(true)} className="-ml-3 mt-1">
          Show {sorted.length - shown.length} more
        </QuietButton>
      ) : null}
    </>
  );
}

/** The versions that fit what was said come first in the strip under the price, so a mis-tap is one tap away. */
export function closestFirst<T extends { name: string }>(options: readonly T[], rows: readonly VersionRow[], answers: AskAnswers): T[] {
  if (answers.run === undefined && answers.color === undefined) return [...options];
  const near = new Set(rowsLeft(rows, answers).map((row) => row.name));
  return [...options.filter((option) => near.has(option.name)), ...options.filter((option) => !near.has(option.name))];
}
