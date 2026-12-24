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
  RUN_CHALLENGERS,
  runOrder,
  shiftDay,
  STREAK_DAYS,
  toFaceCard,
  type BoardSpan,
  type BoardsReply,
  type FaceCard,
  type FaceOffDay,
  type Matchup,
  type Side,
  type VoteResult,
  type Votes,
} from "./game";
import { finishedFaceOffDay, resultsTeaser, type DayResults, type ResultPair } from "./results";

/** Reads and saves Face-off with the service role. The rules on a pick live in cast_face_off_vote. */

type Admin = NonNullable<ReturnType<typeof createSupabaseAdmin>>;
type Row = Record<string, unknown>;
type Reply = { data: unknown; error: { message: string; code?: string } | null };

/** Newest public photos the day's pairs and Winner stays draw from. */
const POOL = 400;
const POOL_CACHE_SECONDS = 60;
const RUN_CARDS = RUN_CHALLENGERS + 1;
const BOARD_ROWS = 50;
/** Hidden and test accounts drop out after the read, so ask for more than the board shows. */
const BOARD_READ = 80;
const BOARD_CACHE_SECONDS = 300;

/** The tables or functions aren't there yet: the migration hasn't run. */
const MISSING = new Set(["42P01", "42883", "PGRST202", "PGRST205"]);
const FOREIGN_KEY = "23503";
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

/**
 * While a page renders, Next answers a repeated read from memory. A read that carries a signal goes
 * to the database again: needed when something may have changed since the first one.
 */
const again = () => new AbortController().signal;

const readPairs = async (admin: Admin, day: string, signal?: AbortSignal) => {
  const read = admin.from("face_off_matchups").select("id, slot, card_a, card_b").eq("day", day).order("slot");
  return rows((await (signal ? read.abortSignal(signal) : read)) as Reply);
};

type Pool = (signal?: AbortSignal) => Promise<FaceCard[]>;
const readPool = async (admin: Admin, signal?: AbortSignal) => (await readPhotoCards(admin, POOL, signal)).flatMap((card) => toFaceCard(card) ?? []);
/**
 * Winner stays shares one read. The first visit after a quiet spell still gets the old copy, so
 * these only say which cards to deal: every card is read again before it's shown.
 */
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

/** Today's pairs. The first visit of the day makes them all at once, from cards read then; a day is never topped up. */
async function todaysPairs(admin: Admin, day: string, readCards: Pool): Promise<Row[]> {
  const found = await readPairs(admin, day);
  if (found.length > 0) return found;
  const recent = rows(
    (await admin.from("face_off_matchups").select("card_a, card_b").gte("day", shiftDay(day, -FACE_OFF_REST_DAYS))) as Reply,
  );
  const resting = new Set(recent.flatMap((row) => [text(row.card_a), text(row.card_b)]));
  for (let tries = 0; tries < 2; tries += 1) {
    const pairs = pickPairs(await readCards(tries > 0 ? again() : undefined), day, resting, FACE_OFF_PAIRS);
    if (pairs.length === 0) return found;
    const made = (await admin.rpc("make_face_off_day", { p_day: day, p_cards: pairs.flatMap(([a, b]) => [a.id, b.id]) })) as Reply;
    // A card deleted since the read fails its foreign key: read again and pick others.
    if (made.error?.code === FOREIGN_KEY && tries === 0) continue;
    rows(made);
    break;
  }
  return readPairs(admin, day, again());
}

async function readCounts(admin: Admin, ids: string[]): Promise<Map<string, Votes>> {
  if (ids.length === 0) return new Map();
  const list = rows((await admin.rpc("face_off_counts", { p_matchups: ids })) as Reply);
  return new Map(list.map((row) => [text(row.matchup_id), { a: num(row.votes_a), b: num(row.votes_b) }]));
}

async function readMine(admin: Admin, viewerId: string | null, ids: string[]): Promise<Map<string, Side>> {
  if (!viewerId || ids.length === 0) return new Map();
  const list = rows((await admin.from("face_off_votes").select("matchup_id, side").eq("user_id", viewerId).in("matchup_id", ids)) as Reply);
  return new Map(list.map((row) => [text(row.matchup_id), row.side as Side]));
}

/** The pairs this viewer may see, in order, with the cards as they are now and no votes yet. */
function shownPairs(pairs: Row[], byId: Map<string, FaceCard>, hidden: ReadonlySet<string>, picks: ReadonlyMap<string, Side>, viewerId: string | null): Omit<Matchup, "votes">[] {
  return pairs.flatMap((row) => {
    const a = byId.get(text(row.card_a));
    const b = byId.get(text(row.card_b));
    // A card went private, its owner is gone, or one of you blocked the other: that pair sits out.
    if (!a || !b || hidden.has(a.owner.id) || hidden.has(b.owner.id)) return [];
    const owned: Side | null = !viewerId ? null : a.owner.id === viewerId ? "a" : b.owner.id === viewerId ? "b" : null;
    return [{ id: text(row.id), slot: num(row.slot), a, b, mine: picks.get(text(row.id)) ?? null, owned }];
  });
}

/**
 * A finished day for one viewer: every pair with its votes. Null while the day is still open, so
 * nobody is led by a count, and while the tables aren't there. A day nobody played has no pairs.
 */
export async function readFaceOffResults(viewerId: string | null, day: string, now = new Date(), admin: Admin | null = createSupabaseAdmin()): Promise<DayResults | null> {
  const newest = finishedFaceOffDay(now);
  if (!admin || day > newest) return null;
  const empty: DayResults = { day, latest: day === newest, viewerId, matchups: [] };
  try {
    const pairs = await readPairs(admin, day);
    if (pairs.length === 0) return empty;
    const ids = pairs.map((row) => text(row.id));
    const [hidden, byId, picks, counts] = await Promise.all([
      hiddenFrom(admin, viewerId),
      readFaces(admin, pairs.flatMap((row) => [text(row.card_a), text(row.card_b)])),
      readMine(admin, viewerId, ids),
      readCounts(admin, ids),
    ]);
    return { ...empty, matchups: shownPairs(pairs, byId, hidden, picks, viewerId).map((item) => ({ ...item, votes: counts.get(item.id) ?? { a: 0, b: 0 } })) };
  } catch (error) {
    if (error instanceof NotReady) return null;
    throw error;
  }
}

/** PostgREST gives at most this many rows a read. */
const VOTE_PAGE = 1000;
const MAX_VOTE_PAGES = 50;

/**
 * A finished day split by person, for the push about it: each account's own cards and picks, and
 * nobody else's. Left out, the same as on the page: pairs with a card that isn't public any more,
 * and pairs with a card of someone they blocked or who blocked them.
 */
export async function readDayParts(day: string, admin: Admin): Promise<Map<string, ResultPair[]>> {
  const pairs = await readPairs(admin, day);
  const parts = new Map<string, ResultPair[]>();
  if (pairs.length === 0) return parts;
  const ids = pairs.map((row) => text(row.id));
  const [byId, counts] = await Promise.all([readFaces(admin, pairs.flatMap((row) => [text(row.card_a), text(row.card_b)])), readCounts(admin, ids)]);
  const shown = new Map(shownPairs(pairs, byId, new Set(), new Map(), null).map((item) => [item.id, { ...item, votes: counts.get(item.id) ?? { a: 0, b: 0 } }]));
  const owners = [...new Set([...shown.values()].flatMap((pair) => [pair.a.owner.id, pair.b.owner.id]))];
  const [blockers, blocked] = await Promise.all([
    admin.from("blocks").select("blocker_id, blocked_id").in("blocker_id", owners),
    admin.from("blocks").select("blocker_id, blocked_id").in("blocked_id", owners),
  ]);
  const apart = new Set([...rows(blockers as Reply), ...rows(blocked as Reply)].flatMap((row) => [`${text(row.blocker_id)}:${text(row.blocked_id)}`, `${text(row.blocked_id)}:${text(row.blocker_id)}`]));
  const add = (userId: string, pair: ResultPair) => {
    if (apart.has(`${userId}:${pair.a.owner.id}`) || apart.has(`${userId}:${pair.b.owner.id}`)) return;
    parts.set(userId, [...(parts.get(userId) ?? []), pair]);
  };
  for (const pair of shown.values()) {
    for (const side of ["a", "b"] as const) add(pair[side].owner.id, { ...pair, owned: side });
  }
  for (let page = 0; page < MAX_VOTE_PAGES; page += 1) {
    const votes = rows(
      (await admin
        .from("face_off_votes")
        .select("matchup_id, user_id, side")
        .in("matchup_id", ids)
        .order("matchup_id")
        .order("user_id")
        .range(page * VOTE_PAGE, (page + 1) * VOTE_PAGE - 1)) as Reply,
    );
    for (const vote of votes) {
      const pair = shown.get(text(vote.matchup_id));
      if (pair) add(text(vote.user_id), { ...pair, mine: vote.side as Side });
    }
    if (votes.length < VOTE_PAGE) break;
  }
  return parts;
}

/** The game waits this long for the line about yesterday, then goes on without it. */
const TEASER_WAIT_MS = 1200;

/** The line about the last finished day. A read that fails or drags never holds up the game. */
async function readTeaser(viewerId: string | null, now: Date, admin: Admin) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((done) => {
    timer = setTimeout(() => done(null), TEASER_WAIT_MS);
  });
  const read = readFaceOffResults(viewerId, finishedFaceOffDay(now), now, admin)
    .then((results) => results && resultsTeaser(results, snapshotDateInNewYork(now)))
    .catch(() => null);
  return Promise.race([read, late]).finally(() => clearTimeout(timer));
}

/** Today for one viewer. A pair's votes come only after their own pick, so nobody is led. */
export async function readFaceOffDay(viewerId: string | null, now = new Date(), admin: Admin | null = createSupabaseAdmin(), readCards?: Pool): Promise<FaceOffDay> {
  const day = snapshotDateInNewYork(now);
  const empty: FaceOffDay = { day, endsAt: dayEnds(now), ready: false, viewerId, matchups: [], days: [] };
  if (!admin) return empty;
  try {
    const last = readTeaser(viewerId, now, admin);
    const pairs = await todaysPairs(admin, day, readCards ?? ((signal) => readPool(admin, signal)));
    const ids = pairs.map((row) => text(row.id));
    const [hidden, byId, picks, played, teaser] = await Promise.all([
      hiddenFrom(admin, viewerId),
      readFaces(admin, pairs.flatMap((row) => [text(row.card_a), text(row.card_b)])),
      readMine(admin, viewerId, ids),
      viewerId
        ? admin.rpc("face_off_days", { p_user: viewerId, p_from: shiftDay(day, -STREAK_DAYS) }).then((reply) => rows(reply as Reply))
        : [],
      last,
    ]);
    const shown = shownPairs(pairs, byId, hidden, picks, viewerId);
    const counts = await readCounts(admin, shown.filter((item) => item.mine || item.owned).map((item) => item.id));
    return {
      ...empty,
      ready: true,
      matchups: shown.map((item) => ({ ...item, votes: counts.get(item.id) ?? null })),
      days: played.map((row) => text(row.day)),
      teaser,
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

/** Cards as they are right now, by id. Private, sold and deleted ones are missing. */
async function readFaces(admin: Admin, ids: string[]): Promise<Map<string, FaceCard>> {
  const cards = await readFeedCardsById(admin, ids);
  return new Map(cards.flatMap((card) => { const face = toFaceCard(card); return face ? [[face.id, face] as const] : []; }));
}

/** Eleven public cards for Winner stays, different each time. Needs no votes table. */
export async function readRunCards(seed: string, viewerId: string | null, admin: Admin | null = createSupabaseAdmin(), readCards: Pool = sharedPool): Promise<FaceCard[]> {
  if (!admin) return [];
  const [pool, hidden] = await Promise.all([readCards(), hiddenFrom(admin, viewerId)]);
  const deal = (cards: FaceCard[]) => {
    const open = cards.filter((card) => !hidden.has(card.owner.id));
    // Your own cards sit out, unless there are too few others for a full run.
    const others = open.filter((card) => card.owner.id !== viewerId);
    return runOrder(others.length >= RUN_CARDS ? others : open, seed);
  };
  const dealt = deal(pool);
  const now = await readFaces(admin, dealt.map((card) => card.id));
  const good = dealt.flatMap((card) => now.get(card.id) ?? []);
  // Some went private, sold or away since the shared read: deal again from cards read now.
  return good.length === RUN_CARDS ? good : deal(await readPool(admin));
}

/** Who turned on "Show me on leaderboards". It is off until they do. */
async function readOptedIn(admin: Admin, ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const list = rows((await admin.from("profiles").select("id, leaderboard_opt_in").in("id", [...new Set(ids)])) as Reply);
  return new Set(list.filter((row) => row.leaderboard_opt_in === true).map((row) => text(row.id)));
}

type Standings = { players: Row[]; cards: Row[]; collectors: Row[] };

/** Who placed where: ids and totals only, from finished days. */
export async function readStandings(admin: Admin, span: BoardSpan, now: Date): Promise<Standings> {
  const to = finishedFaceOffDay(now);
  const args = { p_from: span === "week" ? shiftDay(to, -6) : "2026-01-01", p_to: to, p_limit: BOARD_READ };
  const [players, cards, collectors] = await Promise.all(
    (["face_off_player_board", "face_off_card_board", "face_off_collector_board"] as const).map(async (name) => rows((await admin.rpc(name, args)) as Reply)),
  );
  return { players, cards, collectors };
}

/** Totals from finished days barely move, so everyone shares one count. */
const sharedStandings = (admin: Admin, span: BoardSpan, now: Date) =>
  unstable_cache(() => readStandings(admin, span, now), ["face-off-standings-v1", span, snapshotDateInNewYork(new Date(now.getTime() - GRACE_MS))], { revalidate: BOARD_CACHE_SECONDS })();

/**
 * The three boards. Only the totals are shared: which cards are public, who turned on "Show me
 * on leaderboards" and who blocked whom are read each time, so turning something off works at once.
 * Players and Collectors name only people who turned it on. Cards shows any public card, and
 * its owner's name only if they turned it on. Test, review and Slabhold's own accounts never show.
 */
export async function getBoards(span: BoardSpan, viewerId: string | null, now = new Date(), admin: Admin | null = createSupabaseAdmin(), standings = sharedStandings): Promise<BoardsReply> {
  const none: BoardsReply = { players: [], cards: [], collectors: [], optedIn: null };
  if (!admin) return none;
  try {
    const { players, cards, collectors } = await standings(admin, span, now);
    const ids = [...players, ...collectors].map((row) => text(row.user_id)).filter(Boolean);
    const [everyone, hidden, faces] = await Promise.all([
      readOwners(admin, ids),
      hiddenFrom(admin, viewerId),
      readFaces(admin, [...cards.map((row) => text(row.card_id)), ...collectors.map((row) => text(row.top_card))].filter(Boolean)),
    ]);
    const optedIn = await readOptedIn(admin, [...ids, ...[...faces.values()].map((card) => card.owner.id), ...(viewerId ? [viewerId] : [])]);
    const off = (id: string) => isBrandAccount(id) || hidden.has(id);
    const person = (row: Row) => {
      const id = text(row.user_id);
      return optedIn.has(id) && !off(id) ? everyone.get(id) : undefined;
    };
    const face = (id: unknown) => {
      const card = faces.get(text(id));
      if (!card || off(card.owner.id)) return undefined;
      return optedIn.has(card.owner.id) ? card : { ...card, owner: { ...card.owner, username: "" } };
    };
    return {
      players: players
        .flatMap((row) => { const who = person(row); return who ? [{ person: who, called: num(row.called), counted: num(row.counted) }] : []; })
        .slice(0, BOARD_ROWS),
      cards: cards
        .flatMap((row) => { const card = face(row.card_id); return card ? [{ card, votes: num(row.votes), total: num(row.total) }] : []; })
        .slice(0, BOARD_ROWS),
      collectors: collectors
        .flatMap((row) => { const who = person(row); return who ? [{ person: who, votes: num(row.votes), wins: num(row.wins), card: face(row.top_card) ?? null }] : []; })
        .slice(0, BOARD_ROWS),
      optedIn: viewerId ? optedIn.has(viewerId) : null,
    };
  } catch (error) {
    if (error instanceof NotReady) return none;
    throw error;
  }
}
