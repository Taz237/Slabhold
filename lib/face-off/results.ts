import { snapshotDateInNewYork } from "@/lib/collection/totals-shared";
import { FACE_OFF_PATH, GRACE_MS, shiftDay, withCrowd, type FaceCard, type Matchup, type Side, type Votes } from "./game";

/** A finished day's results: who won, how the viewer called it, and what it says. No database and no screen. */

/** A pair counts once this many people picked, the same as on the boards. */
export const COUNTS_FROM = 3;

/** One finished pair. Everyone sees its votes now. */
export type ResultPair = Matchup & { votes: Votes };

export type DayResults = {
  /** New York day, "2026-12-23". */
  day: string;
  /** The newest day with results is this one. */
  latest: boolean;
  viewerId: string | null;
  matchups: ResultPair[];
};

/** The line on Face-off that points at the last finished day. */
export type ResultsTeaser = { day: string; title: string; detail: string; art: FaceCard[] };

export const total = (votes: Votes): number => votes.a + votes.b;

/** The side that won, or null: tied, or too few picks to call it. */
export function winnerOf(votes: Votes): Side | null {
  if (total(votes) < COUNTS_FROM || votes.a === votes.b) return null;
  return votes.a > votes.b ? "a" : "b";
}

export function resultsPath(day: string): string {
  return `${FACE_OFF_PATH}/results/${day}`;
}
export function resultsImagePath(day: string): string {
  return `/api/share-image/face-off/${day}`;
}
export function resultsStoryPath(day: string): string {
  return `${resultsImagePath(day)}/story`;
}

/** The newest day that is over: its pairs take no more picks. The same day the boards count to. */
export function finishedFaceOffDay(now: Date): string {
  return shiftDay(snapshotDateInNewYork(new Date(now.getTime() - GRACE_MS)), -1);
}

/** A real calendar day, or null. */
export function parseDay(value: unknown): string | null {
  if (typeof value !== "string" || !/^20\d\d-\d\d-\d\d$/.test(value)) return null;
  const time = Date.parse(`${value}T12:00:00Z`);
  return !Number.isNaN(time) && shiftDay(value, 0) === value ? value : null;
}

/** "Wednesday". */
export function weekday(day: string): string {
  return new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`));
}
/** "December 23". */
export function monthDay(day: string): string {
  return new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`));
}

/** The viewer's picks on pairs that counted, and how many went with the crowd. */
export function callsOf(pairs: readonly Pick<ResultPair, "mine" | "votes">[]): { called: number; counted: number } {
  const counted = pairs.flatMap((pair) => (pair.mine && winnerOf(pair.votes) ? [withCrowd(pair.votes, pair.mine) === true] : []));
  return { called: counted.filter(Boolean).length, counted: counted.length };
}

/** The pair whose winner took the most votes: the card of the day. */
export function cardOfTheDay(pairs: readonly ResultPair[]): { pair: ResultPair; side: Side } | null {
  const won = pairs.flatMap((pair) => {
    const side = winnerOf(pair.votes);
    return side ? [{ pair, side }] : [];
  });
  return won.sort((x, y) => y.pair.votes[y.side] - x.pair.votes[x.side] || total(x.pair.votes) - total(y.pair.votes) || x.pair.slot - y.pair.slot)[0] ?? null;
}

/** The viewer's own card that won, the most votes first. Losing isn't news. */
export function ownWin(pairs: readonly ResultPair[]): { pair: ResultPair; side: Side } | null {
  return cardOfTheDay(pairs.filter((pair) => pair.owned !== null && winnerOf(pair.votes) === pair.owned));
}

/** "8 of 11 picks". */
export function picksLine(votes: Votes, side: Side): string {
  return `${votes[side]} of ${total(votes)} picks`;
}

export function calledLine(called: number, counted: number): string {
  if (counted === 0) return "";
  if (called === counted) return counted === 1 ? "You called it" : counted === 2 ? "You called both" : `You called all ${counted}`;
  if (called === 0) return counted === 1 ? "The crowd went the other way" : "The crowd fooled you";
  return `You called ${called} of ${counted}`;
}

/** The page's headline and the line under it. Yours first: your card, then your calls, then the day. */
export function resultsHeadline(results: Pick<DayResults, "day" | "matchups">): { title: string; detail: string } {
  const day = `${weekday(results.day)}, ${monthDay(results.day)}`;
  const { called, counted } = callsOf(results.matchups);
  const mine = ownWin(results.matchups);
  if (mine) {
    const line = calledLine(called, counted);
    return { title: `Your ${mine.pair[mine.side].player} won`, detail: `${picksLine(mine.pair.votes, mine.side)}${line ? `. ${line}` : ""}` };
  }
  if (counted > 0) return { title: calledLine(called, counted), detail: day };
  return { title: `${weekday(results.day)}'s results`, detail: monthDay(results.day) };
}

/** Under each pair: what happened, and how it went for the viewer. `winner` is a name apart from the words, so a long one can be cut short without losing "won". */
export function pairLine(pair: ResultPair): { winner: string; result: string; mine: string } {
  const side = winnerOf(pair.votes);
  const picks = total(pair.votes);
  const winner = side ? pair[side].player : "";
  const result = side ? "won" : picks === 0 ? "No picks" : picks < COUNTS_FROM ? "Too few picks to call" : "Dead even";
  if (pair.owned) return { winner, result, mine: "Your card" };
  if (!pair.mine) return { winner, result, mine: "" };
  if (!side) return { winner, result, mine: `You picked ${pair[pair.mine].player}` };
  return { winner, result, mine: pair.mine === side ? "You called it" : "You went the other way" };
}

/** Null when no pair counted: nothing to point at. `today` is the New York day: for half an hour past midnight the last finished day isn't yesterday. */
export function resultsTeaser(results: DayResults, today: string): ResultsTeaser | null {
  const top = cardOfTheDay(results.matchups);
  if (!top) return null;
  const mine = ownWin(results.matchups);
  const { called, counted } = callsOf(results.matchups);
  const { pair, side } = mine ?? top;
  const other = side === "a" ? "b" : "a";
  const yesterday = results.day === shiftDay(today, -1);
  const inLine = `${yesterday ? "Yesterday" : weekday(results.day)}'s results are in`;
  return {
    day: results.day,
    title: mine ? `Your ${pair[side].player} won` : counted > 0 ? calledLine(called, counted) : inLine,
    detail: mine ? `${picksLine(pair.votes, side)} ${yesterday ? "yesterday" : `on ${weekday(results.day)}`}` : counted > 0 ? inLine : `${pair[side].player} took the day`,
    art: [pair[side], pair[other]],
  };
}
