"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { absoluteUrl, copyText } from "@/components/share-button";
import { CardPhoto, FOCUS, PRIMARY, SEAM_MIN, SECONDARY, Stage, Tape } from "@/components/face-off/stage";
import { useArrowPick, WinnerStays } from "@/components/face-off/run";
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

/** A tap this soon after a pair or a result appears is the end of the last tap, not a new one. */
const TAP_GUARD_MS = 450;
const SEND_TIMEOUT_MS = 10_000;
const PICKS_KEY = "slabhold.face-off";
const RETRY: VoteResult = { ok: false, error: "Couldn't save that pick. Try again.", then: "retry" };
const NOT_LOGGED_IN: VoteResult = { ok: false, error: "Couldn't save that pick. If it keeps up, log in again.", then: "retry" };

/** Today on this device: a visitor's picks, and pairs with their own card they have seen. */
type Local = { day: string; picks: Record<string, Side>; watched: string[] };

function readLocal(day: string): Local {
  try {
    const saved = JSON.parse(window.localStorage.getItem(PICKS_KEY) ?? "null") as Partial<Local> | null;
    if (saved?.day === day) return { day, picks: saved.picks ?? {}, watched: saved.watched ?? [] };
  } catch {
    // Blocked or broken storage: the game still plays.
  }
  return { day, picks: {}, watched: [] };
}
function changeLocal(day: string, change: (local: Local) => void) {
  try {
    const local = readLocal(day);
    change(local);
    window.localStorage.setItem(PICKS_KEY, JSON.stringify(local));
  } catch {
    // See readLocal.
  }
}

async function sendPick(matchupId: string, side: Side): Promise<VoteResult> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), SEND_TIMEOUT_MS);
  try {
    const response = await fetch("/api/face-off/vote", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ matchupId, side }),
      signal: controller.signal,
    });
    return (await response.json()) as VoteResult;
  } catch {
    return RETRY;
  } finally {
    window.clearTimeout(timer);
  }
}

/** The votes with a visitor's own pick in them, so every number on screen agrees. */
const plusMine = (votes: Votes, side: Side): Votes => ({ ...votes, [side]: votes[side] + 1 });
const done = (item: Matchup, watched: ReadonlySet<string>) => Boolean(item.mine && item.votes) || (Boolean(item.owned) && watched.has(item.id));

/**
 * What this visit already picked. Back from a card brings the page's first copy back, from before
 * the picks, so they are laid over it.
 */
let kept: { day: string; viewerId: string | null; picks: Map<string, Pick<Matchup, "mine" | "votes">> } | null = null;
function withKept(day: FaceOffDay): Matchup[] {
  if (kept?.day !== day.day || kept.viewerId !== day.viewerId) return day.matchups;
  const { picks } = kept;
  return day.matchups.map((item) => (item.mine ? item : { ...item, ...picks.get(item.id) }));
}
function keep(day: FaceOffDay, id: string, pick: Pick<Matchup, "mine" | "votes">) {
  if (kept?.day !== day.day || kept.viewerId !== day.viewerId) kept = { day: day.day, viewerId: day.viewerId, picks: new Map() };
  kept.picks.set(id, pick);
}

/** Today's game. Past midnight it asks for the new day and starts over. */
export function Play({ initial, active, onBoards }: { initial: FaceOffDay; active: boolean; onBoards: () => void }) {
  const [day, setDay] = useState(initial);
  const reload = useCallback(async () => {
    try {
      const response = await fetch("/api/face-off", { cache: "no-store" });
      if (!response.ok) return false;
      setDay((await response.json()) as FaceOffDay);
      return true;
    } catch {
      // Offline: the old five stay until the next try.
      return false;
    }
  }, []);
  useEffect(() => {
    const check = () => {
      if (document.visibilityState === "visible" && Date.now() >= new Date(day.endsAt).getTime()) void reload();
    };
    document.addEventListener("visibilitychange", check);
    return () => document.removeEventListener("visibilitychange", check);
  }, [day.endsAt, reload]);
  return <Today key={`${day.day}:${day.viewerId ?? ""}`} day={day} active={active} onReload={reload} onBoards={onBoards} />;
}

function Today({ day, active, onReload, onBoards }: { day: FaceOffDay; active: boolean; onReload: () => Promise<boolean>; onBoards: () => void }) {
  const signedIn = day.viewerId !== null;
  const [matchups, setMatchups] = useState(() => withKept(day));
  const [watched, setWatched] = useState<ReadonlySet<string>>(new Set());
  const [currentId, setCurrentId] = useState<string | null>(() => withKept(day).find((item) => !item.mine)?.id ?? null);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  /** When the pair, or its result, came up. */
  const appeared = useRef(0);
  const next = useRef<HTMLButtonElement>(null);
  const list = useRef(matchups);
  useEffect(() => {
    list.current = matchups;
  }, [matchups]);

  const put = useCallback((id: string, change: Partial<Matchup>) => setMatchups((all) => all.map((item) => (item.id === id ? { ...item, ...change } : item))), []);
  const settle = useCallback(
    (id: string, side: Side, votes: Votes, saved: boolean) => {
      const pick = { mine: side, votes: saved ? votes : plusMine(votes, side) };
      keep(day, id, pick);
      put(id, pick);
    },
    [day, put],
  );
  const goTo = useCallback((all: readonly Matchup[], seen: ReadonlySet<string>) => {
    appeared.current = Date.now();
    setCurrentId(all.find((item) => !done(item, seen))?.id ?? null);
  }, []);

  // Pairs with their own card they already watched, and a visitor's picks. After logging in
  // those are sent; only the ones that were taken leave this device.
  useEffect(() => {
    const local = readLocal(day.day);
    const waiting = list.current.filter((item) => local.picks[item.id] && !item.mine && !item.owned);
    if (local.watched.length === 0 && waiting.length === 0) return;
    let live = true;
    void Promise.all(waiting.map(async (item) => ({ id: item.id, side: local.picks[item.id], result: await sendPick(item.id, local.picks[item.id]) }))).then((sent) => {
      const taken = new Map(sent.flatMap(({ id, side, result }) => (result.ok && (!signedIn || result.saved) ? [[id, { side: result.side ?? side, votes: result.votes, saved: result.saved }] as const] : [])));
      if (signedIn) changeLocal(day.day, (saved) => taken.forEach((_, id) => delete saved.picks[id]));
      if (!live) return;
      const seen = new Set(local.watched);
      setWatched(seen);
      // Anything picked on screen meanwhile stands.
      const open = [...taken].filter(([id]) => !list.current.find((item) => item.id === id)?.mine);
      for (const [id, { side, votes, saved }] of open) settle(id, side, votes, saved);
      const merged = list.current.map((item) => {
        const pick = open.find(([id]) => id === item.id)?.[1];
        return pick ? { ...item, mine: pick.side, votes: pick.votes } : item;
      });
      setCurrentId((id) => {
        const now = merged.find((item) => item.id === id);
        const justPicked = list.current.find((item) => item.id === id)?.mine;
        return now && (justPicked || !done(now, seen)) ? id : (merged.find((item) => !done(item, seen))?.id ?? null);
      });
    });
    return () => {
      live = false;
    };
  }, [day.day, settle, signedIn]);

  const at = matchups.findIndex((item) => item.id === currentId);
  const current = at >= 0 ? matchups[at] : undefined;

  const pick = useCallback(
    (side: Side) => {
      if (!current || current.mine || current.owned || Date.now() - appeared.current < TAP_GUARD_MS) return;
      const { id } = current;
      setError(null);
      haptic("snap");
      put(id, { mine: side });
      void sendPick(id, side).then((answer) => {
        // Signed in but not saved: the session blinked. It must not look saved.
        const result = answer.ok && signedIn && !answer.saved ? NOT_LOGGED_IN : answer;
        appeared.current = Date.now();
        if (result.ok) {
          if (!signedIn) changeLocal(day.day, (local) => (local.picks[id] = side));
          // Picked on another device first: that pick stands.
          settle(id, result.side ?? side, result.votes, result.saved);
          haptic("lock");
          next.current?.focus({ preventScroll: true });
          return;
        }
        setError(result.error);
        put(id, { mine: null, votes: null });
        if (result.then === "reload") {
          void onReload().then((fresh) => {
            if (!fresh) setError("That day is over. Couldn't load the new five yet.");
          });
        }
        if (result.then === "skip") {
          // This pair can't be played any more. The rest go on.
          const rest = list.current.filter((item) => item.id !== id);
          setMatchups(rest);
          goTo(rest, watched);
        }
      });
    },
    [current, day.day, goTo, onReload, put, settle, signedIn, watched],
  );

  const goOn = useCallback(() => {
    if (!current || (!current.votes && !current.owned) || Date.now() - appeared.current < TAP_GUARD_MS) return;
    const seen = new Set(watched);
    if (current.owned) {
      seen.add(current.id);
      changeLocal(day.day, (local) => (local.watched = [...new Set([...local.watched, current.id])]));
    }
    setError(null);
    setWatched(seen);
    goTo(matchups, seen);
    window.scrollTo?.({ top: 0 });
  }, [current, day.day, goTo, matchups, watched]);

  useArrowPick(active && !running, pick);

  if (running || !day.ready || matchups.length === 0) {
    return <WinnerStays active={active} note={!day.ready ? "The daily five is on the way" : !running && day.matchups.length > 0 ? "The rest of today's pairs were taken down" : null} onBack={running ? () => setRunning(false) : undefined} />;
  }
  if (!current) {
    return <Recap day={day} matchups={matchups} onRun={() => setRunning(true)} onReload={onReload} onBoards={onBoards} />;
  }

  const shown = current.mine ?? null;
  const settled = Boolean(current.votes);
  const last = matchups.every((item) => item.id === current.id || done(item, watched));
  const total = current.votes ? current.votes.a + current.votes.b : 0;
  const line =
    error ??
    (current.owned && current.votes
      ? ownerLine(current.votes, current.owned)
      : shown && current.votes
        ? resultLine(current.votes, shown)
        : "");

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
          {settled && total > 0 ? <span className="shrink-0 text-13 font-normal text-zinc-500 tabular-nums dark:text-zinc-400">{`${total === 1 ? "1 pick" : `${total} picks`}${signedIn || current.owned ? "" : " with yours"}`}</span> : null}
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
function Countdown({ endsAt, onReload }: { endsAt: string; onReload: () => Promise<boolean> }) {
  const left = useSyncExternalStore(subscribeMinute, () => timeLeft(endsAt, Date.now()), () => "");
  if (!left) return null;
  if (left === "0m") {
    return (
      <button type="button" onClick={() => void onReload()} className={`min-h-11 font-semibold text-violet-700 dark:text-[#A78BFA] ${FOCUS}`}>
        The next five are here
      </button>
    );
  }
  return <>Next five in {left}</>;
}

function Recap({ day, matchups, onRun, onReload, onBoards }: { day: FaceOffDay; matchups: Matchup[]; onRun: () => void; onReload: () => Promise<boolean>; onBoards: () => void }) {
  const signedIn = day.viewerId !== null;
  const [copied, setCopied] = useState(false);
  const played = matchups.some((item) => item.mine);
  const days = played && signedIn ? [day.day, ...day.days] : day.days;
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
        <Countdown endsAt={day.endsAt} onReload={onReload} />
      </p>

      <ul className="mt-4 space-y-2">
        {matchups.map((item, index) => (
          <RecapRow key={item.id} item={item} index={index} />
        ))}
      </ul>

      {signedIn ? (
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
        <button type="button" onClick={onRun} className={`${signedIn ? PRIMARY : SECONDARY} col-span-2`}>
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
