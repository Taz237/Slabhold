"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { CardPhoto, FOCUS, PRIMARY, SECONDARY } from "@/components/face-off/stage";
import { SmallAvatarImg } from "@/components/small-avatar-img";
import { useSocial } from "@/components/social-provider";
import type { BoardId, BoardPerson, BoardsReply as BoardData, BoardSpan } from "@/lib/face-off/game";
import { initials } from "@/lib/format";
import { haptic } from "@/lib/ios/haptics";
import { setLeaderboardOptIn } from "@/lib/leaderboard/revalidate";
import { userHref } from "@/lib/social/user-href";
import { useSlidingPill } from "@/lib/ui/sliding-pill";

const BOARDS: { id: BoardId; label: string; about: string }[] = [
  { id: "cards", label: "Cards", about: "Votes each card has won" },
  { id: "players", label: "Players", about: "Picks with the crowd" },
  { id: "collectors", label: "Collectors", about: "Votes their cards have won" },
];
const SPANS: { id: BoardSpan; label: string }[] = [
  { id: "week", label: "Last 7 days" },
  { id: "all", label: "All time" },
];

/** One place on any board. */
type Place = { key: string; href: string; name: string; detail: string; score: number; unit: string; you: boolean; art: (big: boolean) => ReactNode };

const plural = (n: number, one: string) => (n === 1 ? one : `${one}s`);

/** Same score, same place: 1, 2, 2, 4. */
export function ranksOf(scores: readonly number[]): number[] {
  return scores.map((score) => scores.findIndex((other) => other === score) + 1);
}

function Face({ person, big }: { person: BoardPerson; big: boolean }) {
  const [broken, setBroken] = useState(false);
  return (
    <span className={`block shrink-0 overflow-hidden rounded-full bg-zinc-300 dark:bg-zinc-700 ${big ? "h-16 w-16" : "h-10 w-10"}`}>
      {person.avatarUrl && !broken ? (
        <SmallAvatarImg image={person.avatarUrl} onBroken={() => setBroken(true)} className="h-full w-full object-cover" />
      ) : (
        <span className="grid h-full w-full place-items-center text-sm font-semibold">{initials(person.displayName)}</span>
      )}
    </span>
  );
}

function placesOf(board: BoardId, data: BoardData, me: string | null): Place[] {
  if (board === "cards") {
    return data.cards.map(({ card, votes, total }) => ({
        key: card.id,
        href: card.href,
        name: card.player,
        // No name on a card whose owner isn't on the boards.
        detail: `${votes} of ${total}${card.owner.username ? `, @${card.owner.username}` : ""}`,
        score: votes,
        unit: plural(votes, "vote"),
        you: card.owner.id === me,
        art: (big) => <CardPhoto card={card} className={big ? "w-full" : "w-10 shrink-0 rounded-md"} />,
      }));
  }
  const person = (one: BoardPerson) => ({
    key: one.id,
    href: userHref(one.username),
    name: one.displayName,
    you: one.id === me,
    art: (big: boolean) => <Face person={one} big={big} />,
  });
  if (board === "players") {
    return data.players.map((row) => ({ ...person(row.person), detail: `@${row.person.username}, ${row.called} of ${row.counted}`, score: row.called, unit: "right" }));
  }
  return data.collectors.map((row) => ({ ...person(row.person), detail: `@${row.person.username}, won ${row.wins} ${plural(row.wins, "match-up")}`, score: row.votes, unit: plural(row.votes, "vote") }));
}

export function Boards({ onPlay }: { onPlay: () => void }) {
  const { user } = useSocial();
  const [board, setBoard] = useState<BoardId>("cards");
  const [span, setSpan] = useState<BoardSpan>("week");
  const [data, setData] = useState<Partial<Record<BoardSpan, BoardData>>>({});
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  const [joined, setJoined] = useState(false);
  const pill = useSlidingPill(board);
  const have = data[span];

  useEffect(() => {
    if (have) return;
    const controller = new AbortController();
    fetch(`/api/face-off/boards?span=${span}`, { signal: controller.signal })
      .then((response) => (response.ok ? (response.json() as Promise<BoardData>) : Promise.reject(new Error("boards"))))
      .then((next) => setData((all) => ({ ...all, [span]: next })))
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [have, span, tries]);

  const places = have ? placesOf(board, have, user?.id ?? null) : [];
  const joinCard = board !== "cards" && (joined || have?.optedIn === false);
  const ranks = ranksOf(places.map((place) => place.score));
  const about = BOARDS.find((item) => item.id === board)!.about;

  return (
    <div className="mx-auto max-w-2xl">
      <div ref={pill} role="tablist" aria-label="Leaderboard" className="grid grid-cols-3 rounded-full bg-zinc-200/70 p-1 dark:bg-white/[0.08]">
        {BOARDS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={board === item.id}
            data-pill-tab={item.id}
            onClick={() => {
              if (board !== item.id) haptic("select");
              setBoard(item.id);
            }}
            className={`relative isolate min-h-11 rounded-full text-sm font-semibold ${FOCUS} ${board === item.id ? "" : "text-zinc-600 dark:text-zinc-400"}`}
          >
            {board === item.id ? <span aria-hidden data-pill="" className="absolute inset-0 -z-10 rounded-full bg-white shadow-sm dark:bg-zinc-700" /> : null}
            {item.label}
          </button>
        ))}
      </div>
      <div className="mt-3 flex min-h-11 items-center justify-between gap-3 text-13">
        <p className="text-zinc-600 dark:text-zinc-400">{about}</p>
        <div className="flex shrink-0">
          {SPANS.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={span === item.id}
              onClick={() => {
                setFailed(false);
                setSpan(item.id);
              }}
              className={`min-h-11 rounded-full px-2 ${FOCUS} ${span === item.id ? "font-semibold" : "text-zinc-500 dark:text-zinc-400"}`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {failed && !have ? (
        <div className="py-10 text-center">
          <p className="text-15 font-semibold">Couldn&apos;t load the leaderboard</p>
          <button
            type="button"
            onClick={() => {
              setFailed(false);
              setTries((n) => n + 1);
            }}
            className={`${SECONDARY} mt-4`}
          >
            Try again
          </button>
        </div>
      ) : (
        <>
          <Podium key={`${board}-${span}-${have ? "in" : "wait"}`} places={places.slice(0, 3)} ranks={ranks} cards={board === "cards"} waiting={!have} />
          {have && places.length === 0 ? (
            <div className="px-4 pt-5 text-center">
              <p className="text-15 font-semibold">These spots are open</p>
              <p className="mx-auto mt-1 max-w-72 text-13 leading-5 text-zinc-600 dark:text-zinc-400">
                {board === "players" ? "A match-up counts once three people have picked and the day is over." : "Results land soon after midnight, New York time, once a day is over."}
              </p>
              <button type="button" onClick={onPlay} className={`${PRIMARY} mt-4`}>
                Play today&apos;s five
              </button>
            </div>
          ) : null}
          <ol start={4} className="mt-2">
            {places.slice(3).map((place, index) => (
              <li key={place.key} style={{ animationDelay: `${Math.min(index, 8) * 30}ms` }} className="face-row">
                <Link
                  href={place.href}
                  className={`flex min-h-16 items-center gap-3 rounded-xl px-2 ${place.you ? "bg-violet-600/10" : "hover:bg-zinc-100 dark:hover:bg-white/[0.05]"} ${FOCUS}`}
                >
                  <span className="w-6 shrink-0 text-right font-mono text-13 text-zinc-500 tabular-nums dark:text-zinc-400">{ranks[index + 3]}</span>
                  {place.art(false)}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-15 leading-5 font-semibold">{place.you && board !== "cards" ? "You" : place.name}</span>
                    <span className="block truncate text-13 leading-5 text-zinc-600 dark:text-zinc-400">{place.detail}</span>
                  </span>
                  <Score place={place} />
                </Link>
              </li>
            ))}
          </ol>
          {have && joinCard ? <Join joined={joined} onJoined={() => setJoined(true)} /> : null}
          {have && user && places.length > 0 && !joinCard && !places.some((place) => place.you) ? (
            <p className="mt-4 text-center text-13 text-zinc-600 dark:text-zinc-400">
              {board === "players" ? "You're not on this one yet. Play today's five." : "None of your cards are on this one yet."}
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}

/** Players and Collectors name people, so each person turns that on themselves. */
function Join({ joined, onJoined }: { joined: boolean; onJoined: () => void }) {
  const [state, setState] = useState<"idle" | "busy" | "error">("idle");
  async function join() {
    setState("busy");
    const result = await setLeaderboardOptIn(true).catch(() => ({ optedIn: false }));
    if (result.optedIn) onJoined();
    else setState("error");
  }
  return (
    <div className="mt-4 rounded-2xl bg-zinc-100 px-4 py-4 dark:bg-zinc-900">
      <p className="text-15 font-semibold">{joined ? "You're in" : "You're not shown here"}</p>
      <p aria-live="polite" className="mt-1 text-13 leading-5 text-zinc-600 dark:text-zinc-400">
        {joined
          ? "You'll show up once your picks or your cards' votes count. Turn it off any time in Settings, Privacy."
          : state === "error"
            ? "Couldn't save that. Try again."
            : "Turn on Show me on leaderboards to take your spot. It can also put your public cards on the Value board and your name on the Invites board."}
      </p>
      {joined ? null : (
        <button type="button" disabled={state === "busy"} onClick={() => void join()} className={`${PRIMARY} mt-3`}>
          Show me
        </button>
      )}
    </div>
  );
}

function Score({ place }: { place: Place }) {
  return (
    <span className="shrink-0 text-right">
      <span className="font-mono text-15 font-medium tabular-nums">{place.score}</span>
      <span className="ml-1 text-13 text-zinc-500 dark:text-zinc-400">{place.unit}</span>
    </span>
  );
}

const STEP = ["h-20", "h-14", "h-10"];
/** On screen: second, first, third. In the page: first, second, third. */
const SEAT = ["order-2", "order-1", "order-3"];

/** The top three standing on steps. An open spot keeps its step. */
function Podium({ places, ranks, cards, waiting }: { places: Place[]; ranks: number[]; cards: boolean; waiting: boolean }) {
  return (
    <ol className="mt-2 grid grid-cols-3 items-end gap-2" aria-busy={waiting || undefined}>
      {[0, 1, 2].map((seat) => {
        const place = places[seat];
        const art = cards ? (seat === 0 ? "w-[82%]" : "w-[66%]") : "";
        return (
          <li key={seat} className={`min-w-0 ${SEAT[seat]}`} aria-hidden={place ? undefined : true}>
            {place ? (
              <Link href={place.href} className={`flex flex-col items-center rounded-lg ${FOCUS}`} aria-label={`${ranks[seat]}. ${place.name}, ${place.score} ${place.unit}, ${place.detail}`}>
                <span className={`face-stand block ${art}`} style={{ animationDelay: `${(2 - seat) * 90}ms` }}>
                  {place.art(true)}
                </span>
                <span className="mt-2 w-full truncate text-center text-13 leading-5 font-semibold">{place.you && !cards ? "You" : place.name}</span>
              </Link>
            ) : (
              <span className="flex flex-col items-center">
                <span
                  className={`block ${cards ? `${art} aspect-[5/7] rounded-lg` : "h-16 w-16 rounded-full"} ${waiting ? "skeleton-shimmer" : "border border-dashed border-zinc-300 dark:border-white/20"}`}
                />
                <span className="mt-2 h-5" />
              </span>
            )}
            <span className={`mt-1 flex flex-col items-center justify-center rounded-t-lg ${STEP[seat]} ${seat === 0 && place ? "bg-violet-600 text-white" : "bg-zinc-200 dark:bg-zinc-800"}`} aria-hidden>
              {place ? (
                <>
                  <span className="font-mono text-lg leading-6 font-medium tabular-nums">{place.score}</span>
                  {seat < 2 ? <span className={`text-11 ${seat === 0 ? "text-violet-100" : "text-zinc-600 dark:text-zinc-400"}`}>{place.unit}</span> : null}
                </>
              ) : null}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
