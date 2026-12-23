import "server-only";

import { unstable_cache } from "next/cache";
import { readFeedCardsById, readOwners, readPhotoCards } from "@/lib/catalog-feed/load";
import { snapshotDateInNewYork } from "@/lib/collection/totals-shared";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { newYorkDayStartIso } from "@/lib/wants/ny-day";
import {
  FACE_OFF_PAIRS,
  FACE_OFF_REST_DAYS,
  pickPairs,
  runOrder,
  shiftDay,
  STREAK_DAYS,
  toFaceCard,
  type BoardSpan,
  type Boards,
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
const RUN_POOL = 200;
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

/** Today's pairs. The first visit of the day makes them; two first visits at once end up with one set. */
async function todaysPairs(admin: Admin, day: string): Promise<Row[]> {
  const found = await readPairs(admin, day);
  if (found.length >= FACE_OFF_PAIRS) return found;
  const recent = rows(
    (await admin.from("face_off_matchups").select("card_a, card_b").gte("day", shiftDay(day, -FACE_OFF_REST_DAYS))) as Reply,
  );
  const resting = new Set(recent.flatMap((row) => [text(row.card_a), text(row.card_b)]));
  const today = new Set(found.flatMap((row) => [text(row.card_a), text(row.card_b)]));
  const pool = (await readPhotoCards(admin, POOL)).flatMap((card) => toFaceCard(card) ?? []).filter((card) => !today.has(card.id));
  const taken = new Set(found.map((row) => num(row.slot)));
  const slots = Array.from({ length: FACE_OFF_PAIRS }, (_, index) => index + 1).filter((slot) => !taken.has(slot));
  const pairs = pickPairs(pool, day, resting, slots.length);
  if (pairs.length === 0) return found;
  rows(
    (await admin.from("face_off_matchups").upsert(
      pairs.map(([a, b], index) => ({ day, slot: slots[index], card_a: a.id, card_b: b.id })),
      { onConflict: "day,slot", ignoreDuplicates: true },
    )) as Reply,
  );
  return readPairs(admin, day);
}

async function readCounts(admin: Admin, ids: string[]): Promise<Map<string, Votes>> {
  if (ids.length === 0) return new Map();
  const list = rows((await admin.rpc("face_off_counts", { p_matchups: ids })) as Reply);
  return new Map(list.map((row) => [text(row.matchup_id), { a: num(row.votes_a), b: num(row.votes_b) }]));
}

/** Today for one viewer. A pair's votes come only after their own pick, so nobody is led. */
export async function readFaceOffDay(viewerId: string | null, now = new Date(), admin: Admin | null = createSupabaseAdmin()): Promise<FaceOffDay> {
  const day = snapshotDateInNewYork(now);
  const empty: FaceOffDay = { day, endsAt: dayEnds(now), ready: false, signedIn: Boolean(viewerId), matchups: [], days: [] };
  if (!admin) return empty;
  try {
    const pairs = await todaysPairs(admin, day);
    const ids = pairs.map((row) => text(row.id));
    const [cards, mine, played] = await Promise.all([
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
      // A card went private or its owner is gone: that pair sits out.
      if (!a || !b) return [];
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

const REFUSED: Record<string, string> = {
  own_card: "That's your card. Everyone else decides this one.",
  closed: "That pair is closed. Here's today's.",
  gone: "One of those cards isn't public anymore.",
};

/** Saves a pick, or for a visitor only shows the votes. The first pick stands. */
export async function castFaceOffVote(viewerId: string | null, matchupId: string, side: Side, now = new Date(), admin: Admin | null = createSupabaseAdmin()): Promise<VoteResult> {
  if (!admin) return { ok: false, error: "Couldn't save that pick. Try again." };
  if (!viewerId) {
    const [pair] = rows((await admin.from("face_off_matchups").select("id").eq("id", matchupId).eq("day", snapshotDateInNewYork(now)).limit(1)) as Reply);
    if (!pair) return { ok: false, error: REFUSED.closed };
    return { ok: true, side: null, votes: (await readCounts(admin, [matchupId])).get(matchupId) ?? { a: 0, b: 0 }, saved: false };
  }
  const [row] = rows((await admin.rpc("cast_face_off_vote", { p_user: viewerId, p_matchup: matchupId, p_side: side })) as Reply);
  const outcome = text(row?.outcome);
  if (outcome !== "saved" && outcome !== "already") return { ok: false, error: REFUSED[outcome] ?? "Couldn't save that pick. Try again." };
  return { ok: true, side: row.side as Side, votes: { a: num(row.votes_a), b: num(row.votes_b) }, saved: true };
}

/** Eleven public cards for Winner stays, different each time. Needs no votes table. */
export async function readRunCards(seed: string, admin: Admin | null = createSupabaseAdmin()): Promise<FaceCard[]> {
  if (!admin) return [];
  const pool = (await readPhotoCards(admin, RUN_POOL)).flatMap((card) => toFaceCard(card) ?? []);
  return runOrder(pool, seed);
}

/** The three boards, from finished days only. Test and review accounts never show. */
export async function readBoards(span: BoardSpan, now = new Date(), admin: Admin | null = createSupabaseAdmin()): Promise<Boards> {
  const none: Boards = { players: [], cards: [], collectors: [] };
  if (!admin) return none;
  const to = shiftDay(snapshotDateInNewYork(now), -1);
  const args = { p_from: span === "week" ? shiftDay(to, -6) : "2026-01-01", p_to: to, p_limit: BOARD_READ };
  try {
    const [players, cards, collectors] = await Promise.all(
      (["face_off_player_board", "face_off_card_board", "face_off_collector_board"] as const).map(async (name) => rows((await admin.rpc(name, args)) as Reply)),
    );
    const [people, found] = await Promise.all([
      readOwners(admin, [...players, ...collectors].map((row) => text(row.user_id))),
      readFeedCardsById(admin, [...cards.map((row) => text(row.card_id)), ...collectors.map((row) => text(row.top_card))].filter(Boolean)),
    ]);
    const byId = new Map(found.flatMap((card) => { const face = toFaceCard(card); return face ? [[face.id, face] as const] : []; }));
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

export function getBoards(span: BoardSpan): Promise<Boards> {
  const day = snapshotDateInNewYork(new Date());
  return unstable_cache(() => readBoards(span), ["face-off-boards-v1", span, day], { revalidate: BOARD_CACHE_SECONDS })();
}
