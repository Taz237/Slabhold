"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { CardPhoto, cardName, FOCUS, PairRow, PRIMARY, SECONDARY } from "@/components/face-off/stage";
import { FACE_OFF_PATH } from "@/lib/face-off/game";
import { cardOfTheDay, pairLine, picksLine, resultsHeadline, resultsStoryPath, winnerOf, type DayResults } from "@/lib/face-off/results";
import { haptic } from "@/lib/ios/haptics";
import { shareImage } from "@/lib/share/share-image";

/** A finished day: how you did, the card of the day, then all of its pairs. */
export function FaceOffResults({ results }: { results: DayResults }) {
  const { title, detail } = resultsHeadline(results);
  const top = cardOfTheDay(results.matchups);
  const nothing = results.matchups.length === 0;
  return (
    <div data-face-results="" className="mx-auto max-w-2xl">
      <Link href={FACE_OFF_PATH} className={`-mt-2 -ml-2 inline-flex min-h-11 items-center gap-2 rounded-full px-2 text-15 font-medium text-zinc-600 dark:text-zinc-400 ${FOCUS}`}>
        <ArrowLeft aria-hidden className="h-5 w-5" strokeWidth={1.5} />
        Face-off
      </Link>
      <h1 className="mt-1 text-[1.75rem] leading-8 font-semibold tracking-tight text-balance break-words">{title}</h1>
      <p className="mt-1 text-15 leading-6 text-zinc-600 tabular-nums dark:text-zinc-400">{nothing ? "Nobody's cards were up that day." : detail}</p>

      {top ? <TopCard pair={top.pair} side={top.side} /> : null}

      {nothing ? null : (
        <ul className="mt-6 space-y-4">
          {results.matchups.map((pair, index) => {
            const line = pairLine(pair);
            return (
              <li key={pair.id}>
                <PairRow as="div" item={pair} index={index} lit={winnerOf(pair.votes)} votes={pair.votes} />
                <p className="mt-1.5 flex justify-between gap-3 px-1 text-13 leading-5">
                  <span className={`flex gap-1 font-medium ${line.winner ? "min-w-0" : "shrink-0"}`}>
                    {line.winner ? <span className="truncate">{line.winner}</span> : null}{" "}
                    <span className="shrink-0">{line.result}</span>
                  </span>
                  {line.mine ? <span className={`text-zinc-600 dark:text-zinc-400 ${line.winner ? "shrink-0" : "min-w-0 truncate"}`}>{line.mine}</span> : null}
                </p>
              </li>
            );
          })}
        </ul>
      )}

      <div className="mt-6 grid grid-cols-2 gap-2 big:grid-cols-1">
        <Link href={FACE_OFF_PATH} className={`${PRIMARY} col-span-2 big:col-span-1`}>
          Play today&apos;s five
        </Link>
        <Link href={`${FACE_OFF_PATH}?tab=leaderboard`} className={SECONDARY}>
          Leaderboard
        </Link>
        {top ? <ShareResults day={results.day} /> : null}
      </div>
    </div>
  );
}

/** The day's winner, on the same purple floor as a Winner stays champion. */
function TopCard({ pair, side }: { pair: DayResults["matchups"][number]; side: "a" | "b" }) {
  const card = pair[side];
  const label = pair.owned === side ? "Card of the day, and it's yours" : "Card of the day";
  return (
    <Link href={card.href} aria-label={`${label}: ${cardName(card)}, ${picksLine(pair.votes, side)}`} className={`tap mt-5 flex items-center gap-5 overflow-hidden rounded-2xl bg-violet-600 p-4 text-white ${FOCUS}`}>
      <CardPhoto card={card} eager className="face-crown w-[38%] max-w-44 shrink-0 shadow-[0_16px_32px_-12px_rgb(0_0_0/0.5)]" />
      <span className="min-w-0 flex-1">
        <span className="block text-13 leading-5 text-violet-100">{label}</span>
        <span className="mt-1 line-clamp-2 block text-[1.375rem] leading-7 font-semibold tracking-tight break-words">{card.player}</span>
        <span className="mt-0.5 line-clamp-2 block text-13 leading-5 text-violet-100">{[card.yearLabel, card.setName].filter(Boolean).join(" · ")}</span>
        <span className="mt-4 block font-mono text-[1.75rem] leading-none font-medium tabular-nums">{pair.votes[side]}</span>
        <span className="mt-1 block text-13 leading-5 text-violet-100">{`of ${pair.votes.a + pair.votes.b} picks`}</span>
      </span>
    </Link>
  );
}

function ShareResults({ day }: { day: string }) {
  const [state, setState] = useState<"idle" | "busy" | "failed">("idle");
  /** Asked for on press, so the tap can still open the share sheet. */
  const image = useRef<Promise<Blob | null> | null>(null);
  const src = resultsStoryPath(day);
  const warm = () =>
    (image.current ??= fetch(src)
      .then((response) => (response.ok ? response.blob() : null))
      .catch(() => null));

  async function share() {
    setState("busy");
    haptic("select");
    const blob = await warm();
    if (!blob) {
      image.current = null;
      setState("failed");
      return;
    }
    await shareImage({ blob, filename: `slabhold-face-off-${day}.png`, title: "Face-off on Slabhold", src, source: "face-off" });
    setState("idle");
  }

  return (
    <button type="button" onPointerDown={() => void warm()} onClick={() => void share()} disabled={state === "busy"} className={`${SECONDARY} disabled:opacity-60`}>
      <span aria-live="polite">{state === "busy" ? "Making it" : state === "failed" ? "Try again" : "Share"}</span>
    </button>
  );
}
