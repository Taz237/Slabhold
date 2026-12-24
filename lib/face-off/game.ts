import type { FeedCard } from "@/lib/catalog-feed/feed";
import type { ResultsTeaser } from "./results";

/** Face-off's rules, with no database and no screen: pairs, streaks and what a result says. */

export const FACE_OFF_PATH = "/face-off";
/** The page's tabs, "?tab=". Here and not beside the screen, because the server reads it too. */
export const FACE_OFF_TABS = [
  { id: "play", label: "Play" },
  { id: "leaderboard", label: "Leaderboard" },
  { id: "cards", label: "All cards" },
] as const;
export type FaceOffTab = (typeof FACE_OFF_TABS)[number]["id"];

export function parseFaceOffTab(value: unknown): FaceOffTab {
  return FACE_OFF_TABS.find((tab) => tab.id === value)?.id ?? "play";
}

export const FACE_OFF_PAIRS = 5;
/** A card that played sits out this many days, while there are enough others. */
export const FACE_OFF_REST_DAYS = 14;
/** Winner stays: the first card plus this many challengers. */
export const RUN_CHALLENGERS = 10;
/** Under this many votes a result says "3 of 4", never a percent. */
export const PERCENT_FROM = 5;
/** Days the streak looks back. */
export const STREAK_DAYS = 400;
/** A pair takes picks this long past midnight, for someone mid-game. The boards wait for it. */
export const GRACE_MS = 30 * 60_000;

export type Side = "a" | "b";
export type Votes = { a: number; b: number };

/** One card on the stage. Public fields only. */
export type FaceCard = Pick<
  FeedCard,
  "id" | "href" | "player" | "yearLabel" | "setName" | "cardNumber" | "parallel" | "serialRun" | "isRookie" | "isAuto" | "isRelic" | "grade" | "accent"
> & { imageUrl: string; owner: { id: string; username: string } };

export type Matchup = {
  id: string;
  slot: number;
  a: FaceCard;
  b: FaceCard;
  /** The viewer's pick, or null. */
  mine: Side | null;
  /** The viewer owns a card in it, so they watch this one. */
  owned: Side | null;
  /** Only after the viewer picked, or when they own a card in it. */
  votes: Votes | null;
};

export type FaceOffDay = {
  /** New York day, "2026-12-23". */
  day: string;
  /** When the next five land. */
  endsAt: string;
  /** False until the votes table exists: only Winner stays plays. */
  ready: boolean;
  /** Who is looking, or null. Their own id only. */
  viewerId: string | null;
  matchups: Matchup[];
  /** Days played, newest first. */
  days: string[];
  /** The last finished day, when it has something to show. */
  teaser?: ResultsTeaser | null;
};

export type VoteResult =
  | { ok: true; side: Side | null; votes: Votes; saved: boolean }
  /** retry: ask again. skip: this pair can't take the pick, go on. reload: the day is over. */
  | { ok: false; error: string; then: "retry" | "skip" | "reload" };

export type BoardId = "players" | "cards" | "collectors";
export type BoardSpan = "week" | "all";
export type BoardPerson = { id: string; username: string; displayName: string; avatarUrl: string | null };
export type PlayerRow = { person: BoardPerson; called: number; counted: number };
export type CardRow = { card: FaceCard; votes: number; total: number };
export type CollectorRow = { person: BoardPerson; votes: number; wins: number; card: FaceCard | null };
/** optedIn: the viewer's own "Show me on leaderboards". Null when signed out. */
export type BoardsReply = Boards & { optedIn: boolean | null };
export type Boards = { players: PlayerRow[]; cards: CardRow[]; collectors: CollectorRow[] };

export function parseBoardSpan(value: unknown): BoardSpan {
  return value === "all" ? "all" : "week";
}

export function toFaceCard(card: FeedCard): FaceCard | null {
  if (!card.imageUrl) return null;
  const { id, href, player, yearLabel, setName, cardNumber, parallel, serialRun, isRookie, isAuto, isRelic, grade, accent, imageUrl, owner } = card;
  return { id, href, player, yearLabel, setName, cardNumber, parallel, serialRun, isRookie, isAuto, isRelic, grade, accent, imageUrl, owner: { id: owner.id, username: owner.username } };
}

/** 0 to 1 from a string, the same every time. */
export function chance(seed: string): number {
  let hash = 2166136261;
  for (let index = 0; index < seed.length; index += 1) hash = Math.imul(hash ^ seed.charCodeAt(index), 16777619);
  hash = Math.imul(hash ^ (hash >>> 15), 2246822507);
  hash = Math.imul(hash ^ (hash >>> 13), 3266489909);
  return ((hash ^ (hash >>> 16)) >>> 0) / 4294967296;
}

/** How special a card is. Pairs come from the same level, so a pick is never obvious. */
export function heat(card: FaceCard): number {
  const run = card.serialRun ?? 0;
  const numbered = run === 0 ? 0 : run <= 10 ? 4 : run <= 50 ? 3 : run <= 150 ? 2 : 1;
  const slab = /\b10\b/.test(card.grade) ? 2 : card.grade ? 1 : 0;
  const plain = /^(?:base)?$/i.test(card.parallel.trim());
  return numbered + slab + (card.isAuto ? 2 : 0) + (card.isRelic ? 1 : 0) + (card.isRookie ? 0.5 : 0) + (plain ? 0 : 0.5);
}

/**
 * The day's pairs. Two cards of the same level from two collectors, no card twice, no
 * collector more than twice while others can fill in, and the biggest pair last. Cards that
 * played lately sit out unless there is nobody else.
 */
export function pickPairs(cards: readonly FaceCard[], day: string, resting: ReadonlySet<string>, count = FACE_OFF_PAIRS): [FaceCard, FaceCard][] {
  const shuffled = [...cards]
    .map((card) => ({ card, order: chance(`${day}:${card.id}`) }))
    .sort((x, y) => x.order - y.order)
    .map((entry) => entry.card);
  const pairs: [FaceCard, FaceCard][] = [];
  const used = new Set<string>();
  const perOwner = new Map<string, number>();
  const take = (rested: boolean, limit: number) => {
    const open = (card: FaceCard) => !used.has(card.id) && (perOwner.get(card.owner.id) ?? 0) < limit && (!rested || !resting.has(card.id));
    for (const card of shuffled) {
      if (pairs.length >= count) return;
      if (!open(card)) continue;
      const rival = shuffled
        .filter((other) => other.id !== card.id && other.owner.id !== card.owner.id && open(other) && other.player !== card.player)
        .sort((x, y) => Math.abs(heat(x) - heat(card)) - Math.abs(heat(y) - heat(card)))[0];
      if (!rival) continue;
      pairs.push(chance(`${day}:side:${card.id}`) < 0.5 ? [card, rival] : [rival, card]);
      for (const one of [card, rival]) {
        used.add(one.id);
        perOwner.set(one.owner.id, (perOwner.get(one.owner.id) ?? 0) + 1);
      }
    }
  };
  take(true, 2);
  take(true, Infinity);
  take(false, 2);
  take(false, Infinity);
  return pairs.sort((x, y) => heat(x[0]) + heat(x[1]) - (heat(y[0]) + heat(y[1])));
}

/** "2026-12-23" plus or minus some days. */
export function shiftDay(day: string, by: number): string {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + by);
  return date.toISOString().slice(0, 10);
}

/** Days played in a row. Today not played yet doesn't break it. */
export function streakOf(days: readonly string[], today: string): number {
  const played = new Set(days);
  let day = played.has(today) ? today : shiftDay(today, -1);
  let streak = 0;
  while (played.has(day)) {
    streak += 1;
    day = shiftDay(day, -1);
  }
  return streak;
}

/** The last seven days, oldest first, for the row of dots. */
export function weekOf(days: readonly string[], today: string): { day: string; letter: string; played: boolean }[] {
  const played = new Set(days);
  return Array.from({ length: 7 }, (_, index) => {
    const day = shiftDay(today, index - 6);
    return { day, letter: "SMTWTFS"[new Date(`${day}T12:00:00Z`).getUTCDay()], played: played.has(day) };
  });
}

/** Side a's part of the votes, 0 to 1. Even with none. */
export function shareOfA(votes: Votes): number {
  const total = votes.a + votes.b;
  return total > 0 ? votes.a / total : 0.5;
}

/** Both sides as whole percents that add up to 100. */
export function percents(votes: Votes): Votes {
  const a = Math.round(shareOfA(votes) * 100);
  return { a, b: 100 - a };
}

/** What one side shows: "62%", or the plain count while there are few votes. */
export function sideFigure(votes: Votes, side: Side): string {
  return votes.a + votes.b < PERCENT_FROM ? String(votes[side]) : `${percents(votes)[side]}%`;
}

/** True when the viewer's side has the most votes. Null on a tie. */
export function withCrowd(votes: Votes, side: Side): boolean | null {
  const other = side === "a" ? "b" : "a";
  return votes[side] === votes[other] ? null : votes[side] > votes[other];
}

/** One line under the cards. The votes include the viewer's own pick. */
export function resultLine(votes: Votes, side: Side): string {
  const total = votes.a + votes.b;
  const mine = votes[side];
  if (total <= 1) return "First pick in. Now see who agrees";
  if (total < PERCENT_FROM) {
    if (mine === 1) return total === 2 ? "Split so far, one each" : "You're on your own so far";
    return mine === total ? `All ${total} picked this one` : `${mine} of ${total} picked this one`;
  }
  const share = mine / total;
  if (share === 0.5) return "Dead even";
  if (Math.abs(share - 0.5) < 0.02) return share > 0.5 ? "You're ahead by a hair" : "You're behind by a hair";
  if (share >= 0.8 && total >= 10) return "Nearly everyone is with you";
  if (share > 0.5) return "Most picks are with you";
  if (share >= 0.4) return "Close, but the crowd went the other way";
  if (share >= 0.2) return "The crowd went the other way";
  return "Bold pick. Few went with that one";
}

/** For the owner, who watches instead of picking. */
export function ownerLine(votes: Votes, side: Side): string {
  const total = votes.a + votes.b;
  if (total === 0) return "Your card is up. No picks yet";
  const lead = withCrowd(votes, side);
  return `Your card is up. ${lead === null ? "It's tied" : lead ? "It's winning" : "It's behind"}, ${votes[side]} of ${total}`;
}

/** The recap's headline. */
export function recapLine(matchups: readonly Matchup[]): string {
  const calls = matchups.flatMap((item) => (item.mine && item.votes && item.votes.a + item.votes.b > 1 ? [withCrowd(item.votes, item.mine)] : []));
  const picked = matchups.filter((item) => item.mine).length;
  if (picked === 0) return "That's today's five";
  if (calls.length === 0) return "You're first in today";
  const settled = calls.filter((call) => call !== null);
  if (settled.length === 0) return "All tied up so far";
  const agreed = settled.filter(Boolean).length;
  if (agreed === settled.length && agreed > 1) return "You called every one so far";
  return `You're with the crowd on ${agreed} of ${settled.length}`;
}

/** The three lines between the cards. A line neither card has is left out. */
export function tapeRows(a: FaceCard, b: FaceCard): { label: string; a: string; b: string }[] {
  const run = (card: FaceCard) => (card.serialRun ? (card.serialRun === 1 ? "1/1" : `/${card.serialRun}`) : "");
  const extras = (card: FaceCard) => [card.isRookie ? "Rookie" : "", card.isAuto ? "Auto" : "", card.isRelic ? "Patch" : ""].filter(Boolean).join(", ");
  return [
    { label: "Year", a: a.yearLabel, b: b.yearLabel },
    { label: "Print run", a: run(a), b: run(b) },
    { label: "Grade", a: a.grade, b: b.grade },
    { label: "Extras", a: extras(a), b: extras(b) },
  ]
    .filter((row) => row.a || row.b)
    .slice(0, 3);
}

/** "6h 12m", "12m". Never negative. */
export function timeLeft(endsAt: string, now: number): string {
  const minutes = Math.max(0, Math.ceil((new Date(endsAt).getTime() - now) / 60_000));
  const hours = Math.floor(minutes / 60);
  return hours > 0 ? `${hours}h ${minutes % 60}m` : `${minutes}m`;
}

/** Winner stays cards in a fresh order, the same player never twice in a row. */
export function runOrder(cards: readonly FaceCard[], seed: string, count = RUN_CHALLENGERS + 1): FaceCard[] {
  const pool = [...cards].sort((x, y) => chance(`${seed}:${x.id}`) - chance(`${seed}:${y.id}`));
  const out: FaceCard[] = [];
  while (pool.length > 0 && out.length < count) {
    const last = out.at(-1);
    const next = Math.max(0, pool.findIndex((card) => card.player !== last?.player));
    out.push(...pool.splice(next, 1));
  }
  return out;
}
