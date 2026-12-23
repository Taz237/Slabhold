"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { absoluteUrl, copyText } from "@/components/share-button";
import { CardPhoto, FOCUS, PRIMARY, SEAM_MIN, SECONDARY, Stage, Tape } from "@/components/face-off/stage";
import { WinnerStays } from "@/components/face-off/run";
import { signupPath } from "@/lib/auth/safe-next";
import {
  FACE_OFF_PATH,
  ownerLine,
  recapLine,
  resultLine,
  shareOfA,
  sideFigure,
  streakOf,
  timeLeft,
  weekOf,
  type FaceOffDay,
  type Matchup,
  type Side,
  type VoteResult,
  type Votes,
} from "@/lib/face-off/game";
import { haptic } from "@/lib/ios/haptics";
import { isNativeApp } from "@/lib/ios/platform";
import { nativeShare } from "@/lib/ios/share";
import { postSharePayload, shareOrCopy } from "@/lib/share/sheet";

/** A tap this soon after the reveal is the end of the same tap, not a Next. */
const NEXT_GUARD_MS = 450;
const PICKS_KEY = "slabhold.face-off";

type Local = { day: string; picks: Record<string, Side> };

/** A visitor's picks for today, on this device only. They are sent once they log in. */
function readLocal(day: string): Local {
  try {
    const saved = JSON.parse(window.localStorage.getItem(PICKS_KEY) ?? "null") as Local | null;
    if (saved?.day === day && saved.picks) return saved;
  } catch {
    // Blocked or broken storage: the game still plays.
  }
  return { day, picks: {} };
}
function writeLocal(local: Local | null) {
  try {
    if (local) window.localStorage.setItem(PICKS_KEY, JSON.stringify(local));
    else window.localStorage.removeItem(PICKS_KEY);
  } catch {
    // See readLocal.
  }
}

async function sendPick(matchupId: string, side: Side): Promise<VoteResult> {
  const response = await fetch("/api/face-off/vote", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ matchupId, side }),
  });
  return (await response.json()) as VoteResult;
}

const plusMine = (votes: Votes, side: Side): Votes => ({ ...votes, [side]: votes[side] + 1 });
const done = (item: Matchup, watched: ReadonlySet<string>) => Boolean(item.mine) || (Boolean(item.owned) && watched.has(item.id));

export function Play({ initial, onBoards }: { initial: FaceOffDay; onBoards: () => void }) {
  const [matchups, setMatchups] = useState(initial.matchups);
  const [watched, setWatched] = useState<ReadonlySet<string>>(new Set());
  const [at, setAt] = useState(() => initial.matchups.findIndex((item) => !item.mine));
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const revealed = useRef(0);
  const next = useRef<HTMLButtonElement>(null);

  // A visitor's own picks come back; after logging in they are sent, once.
  useEffect(() => {
    const local = readLocal(initial.day);
    const mine = initial.matchups.filter((item) => local.picks[item.id] && !item.mine && !item.owned);
    if (mine.length === 0) return;
    let live = true;
    void Promise.all(
      mine.map(async (item) => {
        const side = local.picks[item.id];
        const result = await sendPick(item.id, side).catch(() => null);
        return result?.ok ? { ...item, mine: result.side ?? side, votes: result.votes } : item;
      }),
    ).then((results) => {
      if (!live) return;
      if (initial.signedIn) writeLocal(null);
      const byId = new Map(results.map((item) => [item.id, item]));
      const merged = initial.matchups.map((item) => byId.get(item.id) ?? item);
      setMatchups(merged);
      setAt(merged.findIndex((item) => !item.mine));
    });
    return () => {
      live = false;
    };
  }, [initial]);

  const current = at >= 0 ? matchups[at] : undefined;

  const pick = useCallback(
    (side: Side) => {
      if (!current || current.mine || current.owned) return;
      const { id } = current;
      setError(null);
      haptic("snap");
      revealed.current = Date.now();
      const put = (change: Partial<Matchup>) => setMatchups((list) => list.map((item) => (item.id === id ? { ...item, ...change } : item)));
      put({ mine: side });
      if (!initial.signedIn) {
        const local = readLocal(initial.day);
        writeLocal({ ...local, picks: { ...local.picks, [id]: side } });
      }
      void sendPick(id, side)
        .catch((): VoteResult => ({ ok: false, error: "Couldn't save that pick. Try again." }))
        .then((result) => {
          if (!result.ok) {
            put({ mine: null, votes: null });
            setError(result.error);
            return;
          }
          // Picked on another device first: that pick stands.
          put({ mine: result.side ?? side, votes: result.votes });
          revealed.current = Date.now();
          haptic("lock");
          next.current?.focus({ preventScroll: true });
        });
    },
    [current, initial.day, initial.signedIn],
  );

  const goOn = useCallback(() => {
    if (!current || (!current.votes && !current.owned)) return;
    if (Date.now() - revealed.current < NEXT_GUARD_MS) return;
    const seen = new Set(watched).add(current.id);
    setWatched(seen);
    setAt(matchups.findIndex((item) => !done(item, seen)));
    window.scrollTo?.({ top: 0 });
  }, [current, matchups, watched]);

  // Left and right pick, Enter is the Next button's own.
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.metaKey || event.ctrlKey || event.altKey || document.querySelector("[role=dialog]")) return;
      if (event.key === "ArrowLeft") pick("a");
      else if (event.key === "ArrowRight") pick("b");
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pick]);

  if (running || !initial.ready || matchups.length === 0) {
    return <WinnerStays note={initial.ready ? null : "The daily five is on the way"} onBack={running ? () => setRunning(false) : undefined} />;
  }
  if (!current) {
    return <Recap day={initial} matchups={matchups} onRun={() => setRunning(true)} onBoards={onBoards} />;
  }

  const shown = current.mine ?? null;
  const settled = Boolean(current.votes);
  const last = matchups.every((item) => item.id === current.id || done(item, watched));
  const total = current.votes ? current.votes.a + current.votes.b : 0;
  const line = error
    ? error
    : current.owned && current.votes
      ? ownerLine(current.votes, current.owned)
      : shown && current.votes
        ? initial.signedIn
          ? resultLine(current.votes, shown)
          : total === 0
            ? "Nobody has picked yet. Sign up and go first"
            : resultLine(plusMine(current.votes, shown), shown)
        : "";

  return (
    <div>
      <ol aria-label={`Pair ${at + 1} of ${matchups.length}`} className="mb-3 flex gap-1.5">
        {matchups.map((item, index) => (
          <li
            key={item.id}
            aria-hidden
            className={`h-1 flex-1 rounded-full transition-colors duration-300 ${
              done(item, watched) ? "bg-violet-600" : index === at ? "bg-zinc-500 dark:bg-zinc-400" : "bg-zinc-200 dark:bg-white/15"
            }`}
          />
        ))}
      </ol>
      <Stage
        key={current.id}
        a={current.a}
        b={current.b}
        picked={shown ?? current.owned}
        votes={current.votes}
        question="Which one would you rather own?"
        prompt="Pick"
        onPick={(side) => (shown || current.owned ? goOn() : pick(side))}
      />
      <div className="mx-auto max-w-2xl">
        <p aria-live="polite" aria-atomic="true" data-face-line="" className={`flex items-baseline justify-between gap-3 text-15 leading-6 font-medium ${line ? "mt-3" : ""}`}>
          <span>{line}</span>
          {settled && total > 0 ? <span className="shrink-0 text-13 font-normal text-zinc-500 tabular-nums dark:text-zinc-400">{total === 1 ? "1 pick" : `${total} picks`}</span> : null}
        </p>
        {settled || current.owned ? (
          <button ref={next} type="button" onClick={goOn} className={`${PRIMARY} face-row mt-3 w-full`}>
            {last ? "See how you did" : "Next pair"}
          </button>
        ) : null}
      </div>
      <Tape a={current.a} b={current.b} />
    </div>
  );
}

const subscribeMinute = (onChange: () => void) => {
  const timer = window.setInterval(onChange, 15_000);
  return () => window.clearInterval(timer);
};

/** "6h 12m" until the next five, and a fresh page once they land. */
function Countdown({ endsAt }: { endsAt: string }) {
  const left = useSyncExternalStore(subscribeMinute, () => timeLeft(endsAt, Date.now()), () => "");
  if (!left) return null;
  if (left === "0m") {
    return (
      <button type="button" onClick={() => window.location.assign(FACE_OFF_PATH)} className={`min-h-11 font-semibold text-violet-700 dark:text-[#A78BFA] ${FOCUS}`}>
        The next five are here
      </button>
    );
  }
  return <>Next five in {left}</>;
}

function Recap({ day, matchups, onRun, onBoards }: { day: FaceOffDay; matchups: Matchup[]; onRun: () => void; onBoards: () => void }) {
  const [copied, setCopied] = useState(false);
  const played = matchups.some((item) => item.mine);
  const days = played && day.signedIn ? [day.day, ...day.days] : day.days;
  const streak = streakOf(days, day.day);
  const line = recapLine(matchups);

  async function share() {
    const result = await shareOrCopy(postSharePayload({ title: "Face-off on Slabhold", text: "Five card match-ups a day. Which would you rather own?", url: absoluteUrl(FACE_OFF_PATH) }), {
      share: isNativeApp() ? nativeShare : navigator.share?.bind(navigator),
      copy: copyText,
    });
    if (result === "copied") {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }
  }

  return (
    <div className="mx-auto max-w-2xl">
      <h2 className="text-[1.375rem] leading-7 font-semibold tracking-tight text-balance">{line}</h2>
      <p className="mt-1 text-13 leading-5 text-zinc-600 tabular-nums dark:text-zinc-400">
        <Countdown endsAt={day.endsAt} />
      </p>

      <ul className="mt-4 space-y-2">
        {matchups.map((item, index) => (
          <RecapRow key={item.id} item={item} index={index} />
        ))}
      </ul>

      {day.signedIn ? (
        <div className="mt-6 flex items-center justify-between gap-4 border-t border-zinc-200 pt-4 dark:border-white/10">
          <p className="text-15 font-semibold">{streak === 0 ? "Play tomorrow to start a streak" : streak === 1 ? "Day one" : `${streak} days in a row`}</p>
          <ol aria-label="Your last seven days" className="flex gap-1.5">
            {weekOf(days, day.day).map((entry) => (
              <li key={entry.day} aria-label={`${entry.day}, ${entry.played ? "played" : "missed"}`} className="grid justify-items-center gap-1 text-11 text-zinc-500 dark:text-zinc-400">
                {/* A slab per day, filled once played. */}
                <span aria-hidden className={`h-7 w-5 rounded ${entry.played ? "bg-violet-600" : "ring-1 ring-zinc-300 ring-inset dark:ring-white/20"}`} />
                <span aria-hidden>{entry.letter}</span>
              </li>
            ))}
          </ol>
        </div>
      ) : (
        <div className="mt-6 border-t border-zinc-200 pt-4 dark:border-white/10">
          <p className="text-15 leading-6">Your picks are only on this phone. Sign up and they count, and you start a streak.</p>
          <Link href={signupPath(FACE_OFF_PATH)} className={`${PRIMARY} mt-3 w-full`}>
            Sign up
          </Link>
        </div>
      )}

      <div className="mt-4 grid grid-cols-2 gap-2">
        <button type="button" onClick={onRun} className={`${day.signedIn ? PRIMARY : SECONDARY} col-span-2`}>
          Play Winner stays
        </button>
        <button type="button" onClick={onBoards} className={SECONDARY}>
          Leaderboard
        </button>
        <button type="button" onClick={() => void share()} className={SECONDARY}>
          <span aria-live="polite">{copied ? "Link copied" : "Share"}</span>
        </button>
      </div>
    </div>
  );
}

/** One pair again: both cards, and the same slanted seam between them. */
function RecapRow({ item, index }: { item: Matchup; index: number }) {
  const mine = item.mine ?? item.owned;
  const votes = item.votes ?? { a: 0, b: 0 };
  const share = Math.min(1 - SEAM_MIN, Math.max(SEAM_MIN, shareOfA(votes)));
  return (
    <li style={{ animationDelay: `${index * 50}ms` }} className="face-row relative isolate flex h-[4.5rem] items-center justify-between gap-3 overflow-hidden rounded-xl bg-zinc-200 px-2 dark:bg-zinc-800">
      <span aria-hidden className={`absolute inset-0 -z-10 ${mine === "b" ? "bg-violet-600" : ""}`} />
      <span
        aria-hidden
        style={{ transform: `translateX(${((share - 0.5) * 50).toFixed(2)}%) skewX(-7deg)` }}
        className={`absolute inset-y-0 right-1/2 -z-10 w-[200%] ${mine === "a" ? "bg-violet-600" : "bg-zinc-100 dark:bg-zinc-900"}`}
      />
      {(["a", "b"] as const).map((side) => (
        <Link
          key={side}
          href={item[side].href}
          aria-label={`${item[side].player}, ${votes[side]} ${votes[side] === 1 ? "pick" : "picks"}${item.mine === side ? ", your pick" : ""}`}
          className={`flex items-center gap-3 rounded-lg ${side === "b" ? "flex-row-reverse" : ""} ${mine === side ? "text-white" : ""} ${FOCUS}`}
        >
          <CardPhoto card={item[side]} className="h-14 w-10 rounded-md" />
          <span className="font-mono text-lg font-medium tabular-nums">{sideFigure(votes, side)}</span>
        </Link>
      ))}
    </li>
  );
}
