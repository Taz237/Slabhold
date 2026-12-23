import "server-only";

import { unstable_cache } from "next/cache";
import { readFeedCardsById, readOwners, readPhotoCards } from "@/lib/catalog-feed/load";
import { isBrandAccount } from "@/lib/leaderboard/brand-accounts";
import { snapshotDateInNewYork } from "@/lib/collection/totals-shared";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { newYorkDayStartIso } from "@/lib/wants/ny-day";
import {
  FACE_OFF_PAIRS,
  FACE_OFF_REST_DAYS,
  GRACE_MS,
  pickPairs,
  runOrder,
  shiftDay,
  STREAK_DAYS,
  toFaceCard,
  type BoardSpan,
  type Boards,
  type BoardsReply,
  type FaceCard,
  type FaceOffDay,
  type Matchup,
  type Side,
  type VoteResult,
  type Votes,
} from "./game";

/** Reads and saves Face-off with the service role. The rules on a pick live in cast_face_off_vote. */

type Admin = NonNullable<ReturnType<typeof createSupabaseAdmin>>;
type Row = Record<string, unknown>;
type Reply = { data: unknown; error: { message: string; code?: string } | null };

/** Newest public photos the day's pairs and Winner stays draw from. */
const POOL = 400;
const POOL_CACHE_SECONDS = 60;
const BOARD_ROWS = 50;
/** Hidden and test accounts drop out after the read, so ask for more than the board shows. */
const BOARD_READ = 80;
const BOARD_CACHE_SECONDS = 300;

/** The tables or functions aren't there yet: the migration hasn't run. */
const MISSING = new Set(["42P01", "42883", "PGRST202", "PGRST205"]);
class NotReady extends Error {}

function rows(reply: Reply): Row[] {
  if (reply.error) {
    if (MISSING.has(reply.error.code ?? "")) throw new NotReady(reply.error.message);
    throw new Error(reply.error.message);
  }
  return (reply.data ?? []) as Row[];
}
const text = (value: unknown) => (typeof value === "string" ? value : "");
const num = (value: unknown) => Number(value) || 0;

/** Midnight New York time after `now`. */
export function dayEnds(now: Date): string {
  const noonTomorrow = new Date(`${shiftDay(snapshotDateInNewYork(now), 1)}T17:00:00Z`);
  return newYorkDayStartIso(noonTomorrow);
}

const readPairs = async (admin: Admin, day: string) =>
  rows((await admin.from("face_off_matchups").select("id, slot, card_a, card_b").eq("day", day).order("slot")) as Reply);

type Pool = () => Promise<FaceCard[]>;
const readPool = async (admin: Admin) => (await readPhotoCards(admin, POOL)).flatMap((card) => toFaceCard(card) ?? []);
/** Every visitor's run and a day with no pairs yet share one read a minute. */
const sharedPool: Pool = () =>
  unstable_cache(
    async () => {
      const admin = createSupabaseAdmin();
      return admin ? readPool(admin) : [];
    },
    ["face-off-pool-v1"],
    { revalidate: POOL_CACHE_SECONDS },
  )();

/** People the viewer blocked, and people who blocked them. Neither sees the other's cards here. */
async function hiddenFrom(admin: Admin, viewerId: string | null): Promise<Set<string>> {
  if (!viewerId) return new Set();
  const [mine, theirs] = await Promise.all([
    admin.from("blocks").select("blocked_id").eq("blocker_id", viewerId),
    admin.from("blocks").select("blocker_id").eq("blocked_id", viewerId),
  ]);
  return new Set([...rows(mine as Reply).map((row) => text(row.blocked_id)), ...rows(theirs as Reply).map((row) => text(row.blocker_id))]);
}

/** Today's pairs. The first visit of the day makes them all at once; a day is never topped up. */
async function todaysPairs(admin: Admin, day: string, readCards: Pool): Promise<Row[]> {
  const found = await readPairs(admin, day);
  if (found.length > 0) return found;
  const recent = rows(
    (await admin.from("face_off_matchups").select("card_a, card_b").gte("day", shiftDay(day, -FACE_OFF_REST_DAYS))) as Reply,
  );
  const resting = new Set(recent.flatMap((row) => [text(row.card_a), text(row.card_b)]));
  const pairs = pickPairs(await readCards(), day, resting, FACE_OFF_PAIRS);
  if (pairs.length === 0) return found;
  rows((await admin.rpc("make_face_off_day", { p_day: day, p_cards: pairs.flatMap(([a, b]) => [a.id, b.id]) })) as Reply);
  return readPairs(admin, day);
}

async function readCounts(admin: Admin, ids: string[]): Promise<Map<string, Votes>> {
  if (ids.length === 0) return new Map();
  const list = rows((await admin.rpc("face_off_counts", { p_matchups: ids })) as Reply);
  return new Map(list.map((row) => [text(row.matchup_id), { a: num(row.votes_a), b: num(row.votes_b) }]));
}

/** Today for one viewer. A pair's votes come only after their own pick, so nobody is led. */
export async function readFaceOffDay(viewerId: string | null, now = new Date(), admin: Admin | null = createSupabaseAdmin(), readCards: Pool = sharedPool): Promise<FaceOffDay> {
  const day = snapshotDateInNewYork(now);
  const empty: FaceOffDay = { day, endsAt: dayEnds(now), ready: false, viewerId, matchups: [], days: [] };
  if (!admin) return empty;
  try {
    const pairs = await todaysPairs(admin, day, readCards);
    const ids = pairs.map((row) => text(row.id));
    const [hidden, cards, mine, played] = await Promise.all([
      hiddenFrom(admin, viewerId),
      readFeedCardsById(admin, pairs.flatMap((row) => [text(row.card_a), text(row.card_b)])),
      viewerId && ids.length
        ? admin.from("face_off_votes").select("matchup_id, side").eq("user_id", viewerId).in("matchup_id", ids).then((reply) => rows(reply as Reply))
        : [],
      viewerId
        ? admin.rpc("face_off_days", { p_user: viewerId, p_from: shiftDay(day, -STREAK_DAYS) }).then((reply) => rows(reply as Reply))
        : [],
    ]);
    const byId = new Map(cards.flatMap((card) => { const face = toFaceCard(card); return face ? [[face.id, face] as const] : []; }));
    const picks = new Map(mine.map((row) => [text(row.matchup_id), row.side as Side]));
    const shown = pairs.flatMap((row): Omit<Matchup, "votes">[] => {
      const a = byId.get(text(row.card_a));
      const b = byId.get(text(row.card_b));
      // A card went private, its owner is gone, or one of you blocked the other: that pair sits out.
      if (!a || !b || hidden.has(a.owner.id) || hidden.has(b.owner.id)) return [];
      const owned: Side | null = !viewerId ? null : a.owner.id === viewerId ? "a" : b.owner.id === viewerId ? "b" : null;
      return [{ id: text(row.id), slot: num(row.slot), a, b, mine: picks.get(text(row.id)) ?? null, owned }];
    });
    const counts = await readCounts(admin, shown.filter((item) => item.mine || item.owned).map((item) => item.id));
    return {
      ...empty,
      ready: true,
      matchups: shown.map((item) => ({ ...item, votes: counts.get(item.id) ?? null })),
      days: played.map((row) => text(row.day)),
    };
  } catch (error) {
    if (error instanceof NotReady) return empty;
    throw error;
  }
}

type Refusal = Extract<VoteResult, { ok: false }>;
const RETRY: Refusal = { ok: false, error: "Couldn't save that pick. Try again.", then: "retry" };
const REFUSED: Record<string, Refusal> = {
  own_card: { ok: false, error: "That's your card. Everyone else decides this one.", then: "skip" },
  closed: { ok: false, error: "That day is over. Here are today's five.", then: "reload" },
  gone: { ok: false, error: "One of those cards isn't public anymore.", then: "skip" },
};

/** Saves a pick, or for a visitor only shows the votes. The first pick stands. */
export async function castFaceOffVote(viewerId: string | null, matchupId: string, side: Side, now = new Date(), admin: Admin | null = createSupabaseAdmin()): Promise<VoteResult> {
  if (!admin) return RETRY;
  if (!viewerId) {
    const openDays = [snapshotDateInNewYork(now), snapshotDateInNewYork(new Date(now.getTime() - GRACE_MS))];
    const [pair] = rows((await admin.from("face_off_matchups").select("id").eq("id", matchupId).in("day", openDays).limit(1)) as Reply);
    if (!pair) return REFUSED.closed;
    return { ok: true, side: null, votes: (await readCounts(admin, [matchupId])).get(matchupId) ?? { a: 0, b: 0 }, saved: false };
  }
  const [row] = rows((await admin.rpc("cast_face_off_vote", { p_user: viewerId, p_matchup: matchupId, p_side: side })) as Reply);
  const outcome = text(row?.outcome);
  if (outcome !== "saved" && outcome !== "already") return REFUSED[outcome] ?? RETRY;
  return { ok: true, side: row.side as Side, votes: { a: num(row.votes_a), b: num(row.votes_b) }, saved: true };
}

/** Eleven public cards for Winner stays, different each time. Needs no votes table. */
export async function readRunCards(seed: string, viewerId: string | null, admin: Admin | null = createSupabaseAdmin(), readCards: Pool = sharedPool): Promise<FaceCard[]> {
  if (!admin) return [];
  const [pool, hidden] = await Promise.all([readCards(), hiddenFrom(admin, viewerId)]);
  return runOrder(pool.filter((card) => !hidden.has(card.owner.id)), seed);
}

/** Who turned on "Show me on leaderboards". It is off until they do. */
async function readOptedIn(admin: Admin, ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const list = rows((await admin.from("profiles").select("id, leaderboard_opt_in").in("id", [...new Set(ids)])) as Reply);
  return new Set(list.filter((row) => row.leaderboard_opt_in === true).map((row) => text(row.id)));
}

/**
 * The three boards, from finished days only. Players and Collectors name people, so they show
 * only who turned on "Show me on leaderboards". Cards shows public cards, as All cards does.
 * Test, review and Slabhold's own accounts never show.
 */
export async function readBoards(span: BoardSpan, now = new Date(), admin: Admin | null = createSupabaseAdmin()): Promise<Boards> {
  const none: Boards = { players: [], cards: [], collectors: [] };
  if (!admin) return none;
  const to = shiftDay(snapshotDateInNewYork(new Date(now.getTime() - GRACE_MS)), -1);
  const args = { p_from: span === "week" ? shiftDay(to, -6) : "2026-01-01", p_to: to, p_limit: BOARD_READ };
  try {
    const [players, cards, collectors] = await Promise.all(
      (["face_off_player_board", "face_off_card_board", "face_off_collector_board"] as const).map(async (name) => rows((await admin.rpc(name, args)) as Reply)),
    );
    const ids = [...players, ...collectors].map((row) => text(row.user_id)).filter((id) => id && !isBrandAccount(id));
    const [everyone, optedIn, found] = await Promise.all([
      readOwners(admin, ids),
      readOptedIn(admin, ids),
      readFeedCardsById(admin, [...cards.map((row) => text(row.card_id)), ...collectors.map((row) => text(row.top_card))].filter(Boolean)),
    ]);
    const people = new Map([...everyone].filter(([id]) => optedIn.has(id)));
    const byId = new Map(found.flatMap((card) => { const face = toFaceCard(card); return face && !isBrandAccount(face.owner.id) ? [[face.id, face] as const] : []; }));
    return {
      players: players
        .flatMap((row) => { const person = people.get(text(row.user_id)); return person ? [{ person, called: num(row.called), counted: num(row.counted) }] : []; })
        .slice(0, BOARD_ROWS),
      cards: cards
        .flatMap((row) => { const card = byId.get(text(row.card_id)); return card ? [{ card, votes: num(row.votes), total: num(row.total) }] : []; })
        .slice(0, BOARD_ROWS),
      collectors: collectors
        .flatMap((row) => { const person = people.get(text(row.user_id)); return person ? [{ person, votes: num(row.votes), wins: num(row.wins), card: byId.get(text(row.top_card)) ?? null }] : []; })
        .slice(0, BOARD_ROWS),
    };
  } catch (error) {
    if (error instanceof NotReady) return none;
    throw error;
  }
}

/** The shared boards, without anyone this viewer blocked or was blocked by. */
export async function getBoards(span: BoardSpan, viewerId: string | null): Promise<BoardsReply> {
  const admin = createSupabaseAdmin();
  const day = snapshotDateInNewYork(new Date(Date.now() - GRACE_MS));
  const [boards, hidden, optedIn] = await Promise.all([
    unstable_cache(() => readBoards(span), ["face-off-boards-v1", span, day], { revalidate: BOARD_CACHE_SECONDS })(),
    admin ? hiddenFrom(admin, viewerId) : new Set<string>(),
    admin && viewerId ? readOptedIn(admin, [viewerId]) : new Set<string>(),
  ]);
  return {
    players: boards.players.filter((row) => !hidden.has(row.person.id)),
    cards: boards.cards.filter((row) => !hidden.has(row.card.owner.id)),
    collectors: boards.collectors.filter((row) => !hidden.has(row.person.id)),
    optedIn: viewerId ? optedIn.has(viewerId) : null,
  };
}
