"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { CardPhoto, cardName, FOCUS, PRIMARY, SECONDARY, Stage, Tape } from "@/components/face-off/stage";
import type { FaceCard, Side } from "@/lib/face-off/game";
import { haptic } from "@/lib/ios/haptics";

/** The loser fades, then the next challenger slides into its place. */
const HANDOFF_MS = 360;

type Run = { a: FaceCard; b: FaceCard; rest: FaceCard[]; total: number; held: number; champion: Side | null; round: number };

function startRun(cards: FaceCard[]): Run | null {
  if (cards.length < 2) return null;
  const [a, b, ...rest] = cards;
  return { a, b, rest, total: cards.length - 1, held: 0, champion: null, round: 1 };
}

/** Left and right arrows pick, only while this game is the one on screen. */
export function useArrowPick(active: boolean, pick: (side: Side) => void) {
  useEffect(() => {
    if (!active) return;
    function onKey(event: KeyboardEvent) {
      if (event.repeat || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
      if (document.querySelector("[role=dialog]") || (event.target as Element | null)?.closest?.("input, textarea, select, [role=tablist], [contenteditable=true]")) return;
      if (event.key === "ArrowLeft") pick("a");
      else if (event.key === "ArrowRight") pick("b");
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, pick]);
}

/** Pick, and the winner stays for the next card. The last one standing is your champion. */
export function WinnerStays({ active, note, onBack }: { active: boolean; note: string | null; onBack?: () => void }) {
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [run, setRun] = useState<Run | null>(null);
  const [picked, setPicked] = useState<Side | null>(null);
  const [winner, setWinner] = useState<{ card: FaceCard; held: number } | null>(null);
  const [deal, setDeal] = useState(0);
  const timer = useRef(0);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/face-off/run", { signal: controller.signal })
      .then((response) => (response.ok ? (response.json() as Promise<{ cards: FaceCard[] }>) : Promise.reject(new Error("run"))))
      .then(({ cards }) => {
        setRun(startRun(cards));
        setStatus("ready");
      })
      .catch(() => {
        if (!controller.signal.aborted) setStatus("error");
      });
    return () => controller.abort();
  }, [deal]);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  // The next challenger's photo is ready before it slides in.
  const upcoming = run?.rest[0]?.imageUrl;
  useEffect(() => {
    if (!upcoming) return;
    const image = document.createElement("img");
    image.src = upcoming;
  }, [upcoming]);

  const again = useCallback(() => {
    setStatus("loading");
    setRun(null);
    setWinner(null);
    setPicked(null);
    setDeal((n) => n + 1);
  }, []);

  const pick = useCallback(
    (side: Side) => {
      if (!run || picked) return;
      setPicked(side);
      haptic("snap");
      timer.current = window.setTimeout(() => {
        const held = run.champion === side ? run.held + 1 : 1;
        setPicked(null);
        const [challenger, ...rest] = run.rest;
        if (!challenger) {
          haptic("hit");
          setWinner({ card: run[side], held });
          window.scrollTo?.({ top: 0 });
          return;
        }
        setRun({ ...run, [side === "a" ? "b" : "a"]: challenger, rest, held, champion: side, round: run.round + 1 });
      }, HANDOFF_MS);
    },
    [picked, run],
  );

  useArrowPick(active, pick);

  const back = onBack ? (
    <button type="button" onClick={onBack} aria-label="Back to today's five" className={`-ml-3 grid h-11 w-11 shrink-0 place-items-center rounded-full ${FOCUS}`}>
      <ArrowLeft aria-hidden className="h-5 w-5" />
    </button>
  ) : null;

  if (winner) {
    return (
      <div className="mx-auto max-w-2xl">
        {back}
        <div className="overflow-hidden rounded-2xl bg-violet-600 px-6 pt-6 pb-5 text-center text-white">
          <h2 className="text-[1.375rem] leading-7 font-semibold tracking-tight">Your champion</h2>
          <div className="face-crown mx-auto mt-4 w-[min(56vw,15rem)]">
            <CardPhoto card={winner.card} eager className="shadow-[0_16px_32px_-12px_rgb(0_0_0/0.5)]" />
          </div>
          <p className="mt-5 text-lg leading-6 font-semibold">{winner.card.player}</p>
          <p className="mt-1 text-13 leading-5 text-violet-100">
            {winner.held > 1 ? `Held off the last ${winner.held} cards` : "Took it at the very end"} · @{winner.card.owner.username}
          </p>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <Link href={winner.card.href} aria-label={`See ${cardName(winner.card)}`} className={SECONDARY}>
            See the card
          </Link>
          <button type="button" onClick={again} className={PRIMARY}>
            New run
          </button>
        </div>
      </div>
    );
  }

  return (
    <div>
      <div className="mx-auto mb-3 flex min-h-11 max-w-2xl items-center gap-1">
        {back}
        <div className="min-w-0 flex-1">
          <h2 className="text-15 leading-5 font-semibold">Winner stays</h2>
          <p className="text-13 leading-5 text-zinc-600 tabular-nums dark:text-zinc-400">
            {note ?? "The one you pick faces the next card"}
          </p>
        </div>
        {run ? <span className="text-13 text-zinc-500 tabular-nums dark:text-zinc-400">{`${run.round} of ${run.total}`}</span> : null}
      </div>
      {status === "loading" ? <StageSkeleton /> : null}
      {status === "error" || (status === "ready" && !run) ? (
        <div className="rounded-2xl bg-zinc-100 px-6 py-12 text-center dark:bg-zinc-900">
          <p className="text-15 font-semibold">{status === "error" ? "Couldn't load cards" : "Not enough cards to play yet"}</p>
          <p className="mt-1 text-13 leading-5 text-zinc-600 dark:text-zinc-400">
            {status === "error" ? "Check your connection and try again." : "Add a public card with a photo and it can play."}
          </p>
          {status === "error" ? (
            <button type="button" onClick={again} className={`${SECONDARY} mt-4`}>
              Try again
            </button>
          ) : (
            <Link href="/cards/new" className={`${PRIMARY} mt-4`}>
              Add a card
            </Link>
          )}
        </div>
      ) : null}
      {run ? (
        <>
          <Stage a={run.a} b={run.b} picked={picked ?? run.champion} prompt="Pick" onPick={pick} busy={picked !== null} dim={picked !== null} enter="both" figures={false} />
          <p aria-live="polite" className="mx-auto mt-3 min-h-6 max-w-2xl text-15 leading-6 font-medium">
            {run.champion ? run.held > 1 ? `${run[run.champion].player}, ${run.held} in a row` : `${run[run.champion].player} stays` : "Which one would you rather own?"}
          </p>
          <Tape a={run.a} b={run.b} />
        </>
      ) : null}
    </div>
  );
}

export function StageSkeleton() {
  return (
    <div aria-hidden className="rounded-2xl bg-zinc-100 px-4 pt-4 pb-4 dark:bg-zinc-900">
      <div className="mx-auto grid max-w-2xl grid-cols-2 gap-4">
        <div className="skeleton-shimmer aspect-[5/7] rounded-lg" />
        <div className="skeleton-shimmer aspect-[5/7] rounded-lg" />
      </div>
    </div>
  );
}
