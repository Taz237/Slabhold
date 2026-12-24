import "@/lib/test/server-only-stub";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { FaceCard } from "./game";
import { castFaceOffVote, dayEnds, getBoards, readDayParts, readFaceOffDay, readFaceOffResults, readRunCards, readStandings } from "./server";
import { finishedFaceOffDay } from "./results";

type Row = Record<string, unknown>;
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const NOW = new Date("2026-12-23T17:00:00Z");

function card(n: number, owner: number, extra: Row = {}): Row {
  return { id: uuid(n), user_id: uuid(owner), player: `Player ${n}`, year_label: "2024", set_name: "Prizm", card_number: "1", parallel: "", serial_run: null, grade: "", grader: "", condition_type: "raw", image_url: "data:image/png;base64,iVBORw0KGgo=", accent: "#888888", sport: "Football", category: null, created_at: `2026-11-${String((n % 28) + 1).padStart(2, "0")}`, ...extra };
}

/** Enough of the database client: four tables, and the functions as plain code. */
function fake(options: { missing?: boolean; cards?: Row[]; votes?: Row[] } = {}) {
  const cards = options.cards ?? Array.from({ length: 20 }, (_, n) => card(100 + n, 900 + (n % 5)));
  const data: Record<string, Row[]> = {
    public_cards: cards,
    profiles: Array.from({ length: 5 }, (_, n) => ({ id: uuid(900 + n), username: `p${n}`, display_name: `P ${n}`, avatar_url: null, is_test: n === 4, leaderboard_opt_in: n !== 1 })),
    face_off_matchups: [],
    face_off_votes: options.votes ?? [],
    blocks: [],
  };
  const counted: string[][] = [];
  const gone = { data: null, error: { message: "missing", code: "PGRST205" } };
  const count = (ids: string[]) =>
    ids.map((id) => ({ matchup_id: id, votes_a: data.face_off_votes.filter((v) => v.matchup_id === id && v.side === "a").length, votes_b: data.face_off_votes.filter((v) => v.matchup_id === id && v.side === "b").length }));
  const admin = {
    from(table: string) {
      let list = [...(data[table] ?? [])];
      const reply = () => (options.missing && table.startsWith("face_off") ? gone : { data: list, error: null });
      const query: Row = {
        select: () => query,
        eq: (key: string, value: unknown) => ((list = list.filter((row) => row[key] === value)), query),
        gte: (key: string, value: string) => ((list = list.filter((row) => String(row[key]) >= value)), query),
        in: (key: string, values: unknown[]) => ((list = list.filter((row) => values.includes(row[key]))), query),
        not: (key: string) => ((list = list.filter((row) => row[key] != null)), query),
        order: () => query,
        abortSignal: () => query,
        range: (from: number, to: number) => ((list = list.slice(from, to + 1)), query),
        limit: (n: number) => ((list = list.slice(0, n)), query),
        then: (done: (value: unknown) => unknown) => Promise.resolve(reply()).then(done),
      };
      return query;
    },
    rpc(name: string, args: Row) {
      if (options.missing) return Promise.resolve(gone);
      if (name === "make_face_off_day") {
        const ids = args.p_cards as string[];
        for (let n = 0; n < ids.length; n += 2) data.face_off_matchups.push({ id: uuid(5000 + n), day: args.p_day, slot: n / 2 + 1, card_a: ids[n], card_b: ids[n + 1] });
        return Promise.resolve({ data: ids.length / 2, error: null });
      }
      if (name === "face_off_player_board") return Promise.resolve({ data: [900, 901, 904].map((n) => ({ user_id: uuid(n), called: 5, counted: 5 })), error: null });
      if (name === "face_off_counts") {
        counted.push(args.p_matchups as string[]);
        return Promise.resolve({ data: count(args.p_matchups as string[]), error: null });
      }
      if (name === "face_off_days") return Promise.resolve({ data: [{ day: "2026-12-22", picks: 5 }], error: null });
      if (name === "cast_face_off_vote") {
        if (args.p_user === uuid(1)) return Promise.resolve({ data: [{ outcome: "own_card", side: null, votes_a: 1, votes_b: 0 }], error: null });
        data.face_off_votes.push({ matchup_id: args.p_matchup, user_id: args.p_user, side: args.p_side });
        const [now] = count([args.p_matchup as string]);
        return Promise.resolve({ data: [{ outcome: "saved", side: args.p_side, ...now }], error: null });
      }
      return Promise.resolve({ data: [], error: null });
    },
  };
  const pool = async () => data.public_cards.filter((row) => row.user_id !== uuid(904)).map((row) => ({ id: row.id, player: row.player, parallel: "", grade: "", serialRun: null, imageUrl: "x", owner: { id: row.user_id } }) as unknown as FaceCard);
  return { admin: admin as never, data, counted, pool };
}

/** While a page renders, Next answers a read it has seen before from memory, unless it carries an abort signal. */
function likeAPage(admin: never): never {
  const seen = new Map<string, unknown>();
  const real = admin as unknown as { from: (table: string) => Row; rpc: unknown };
  const from = (table: string) => {
    const query = real.from(table) as Record<string, (...args: unknown[]) => unknown>;
    const steps: unknown[] = [table];
    let fresh = false;
    const page: object = new Proxy({}, {
      get: (_, step: string) => (...args: unknown[]) => {
        if (step === "abortSignal") return (fresh = true), page;
        if (step !== "then") return steps.push(step, args), query[step](...args), page;
        const key = JSON.stringify(steps);
        const answer = !fresh && seen.has(key) ? Promise.resolve(seen.get(key)) : Promise.resolve(query as unknown).then((reply) => (fresh || seen.set(key, reply), reply));
        return answer.then(args[0] as () => unknown, args[1] as () => unknown);
      },
    });
    return page;
  };
  return { ...real, from } as never;
}

type Standings = NonNullable<Parameters<typeof getBoards>[4]>;
/** Counted now, not the shared copy. */
const live: Standings = readStandings;

describe("face-off server", () => {
  it("the first visit makes five pairs and the next one finds the same five", async () => {
    const { admin, data, pool } = fake();
    const first = await readFaceOffDay(null, NOW, admin, pool);
    const second = await readFaceOffDay(null, NOW, admin, pool);
    assert.equal(first.ready, true);
    assert.equal(first.matchups.length, 5);
    assert.deepEqual(second.matchups, first.matchups);
    assert.equal(data.face_off_matchups.length, 5);
    assert.ok(first.matchups.every((pair) => pair.a.owner.username !== "p4" && pair.b.owner.username !== "p4"), "test accounts never play");
  });

  it("the first visitor of the day gets the five they just made, not the empty answer from before", async () => {
    const { admin, data, pool } = fake();
    const first = await readFaceOffDay(null, NOW, likeAPage(admin), pool);
    assert.equal(data.face_off_matchups.length, 5);
    assert.equal(first.matchups.length, 5);
  });

  it("a card deleted while the day is being made is read again and left out", async () => {
    const { admin, data } = fake();
    const db = admin as unknown as { rpc: (name: string, args: Row) => Promise<unknown> };
    const { rpc } = db;
    let gone = "";
    db.rpc = (name, args) => {
      if (name !== "make_face_off_day") return rpc(name, args);
      const ids = args.p_cards as string[];
      if (!gone) {
        gone = ids[0];
        data.public_cards = data.public_cards.filter((row) => row.id !== gone);
      }
      return ids.includes(gone) ? Promise.resolve({ data: null, error: { message: "gone", code: "23503" } }) : rpc(name, args);
    };
    const day = await readFaceOffDay(null, NOW, likeAPage(admin));
    assert.equal(day.matchups.length, 5);
    assert.ok(day.matchups.every((pair) => pair.a.id !== gone && pair.b.id !== gone));
  });

  it("nobody sees votes on a pair they haven't picked", async () => {
    const { admin, data, counted, pool } = fake();
    const open = await readFaceOffDay(uuid(7), NOW, admin, pool);
    assert.ok(open.matchups.every((pair) => pair.votes === null && pair.mine === null));
    data.face_off_votes.push({ matchup_id: open.matchups[0].id, user_id: uuid(7), side: "b" }, { matchup_id: open.matchups[1].id, user_id: uuid(8), side: "a" });
    counted.length = 0;
    const after = await readFaceOffDay(uuid(7), NOW, admin, pool);
    assert.deepEqual(after.matchups[0].votes, { a: 0, b: 1 });
    assert.equal(after.matchups[1].votes, null);
    assert.deepEqual(counted, [[open.matchups[0].id]], "the other pairs aren't even read");
    const owner = await readFaceOffDay(open.matchups[1].a.owner.id, NOW, admin, pool);
    assert.equal(owner.matchups[1].owned, "a");
    assert.deepEqual(owner.matchups[1].votes, { a: 1, b: 0 });
  });

  it("a card that went private takes its pair off the stage", async () => {
    const { admin, data, pool } = fake();
    const before = await readFaceOffDay(null, NOW, admin, pool);
    data.public_cards = data.public_cards.filter((row) => row.id !== before.matchups[2].a.id);
    assert.equal((await readFaceOffDay(null, NOW, admin, pool)).matchups.length, 4);
  });

  it("before the votes table exists, it says so and Winner stays still deals", async () => {
    const { admin, pool } = fake({ missing: true });
    const day = await readFaceOffDay(uuid(7), NOW, admin, pool);
    assert.deepEqual([day.ready, day.matchups], [false, []]);
    assert.equal((await readRunCards("seed", null, admin, pool)).length, 11);
    assert.deepEqual(await getBoards("week", null, NOW, admin, live), { players: [], cards: [], collectors: [], optedIn: null });
  });

  it("a visitor's pick saves nothing, and only today's pairs answer", async () => {
    const { admin, data, pool } = fake();
    const { matchups } = await readFaceOffDay(null, NOW, admin, pool);
    assert.deepEqual(await castFaceOffVote(null, matchups[0].id, "a", NOW, admin), { ok: true, side: null, votes: { a: 0, b: 0 }, saved: false });
    assert.equal(data.face_off_votes.length, 0);
    assert.equal((await castFaceOffVote(null, matchups[0].id, "a", new Date("2026-12-25T17:00:00Z"), admin)).ok, false);
    assert.equal((await castFaceOffVote(null, matchups[0].id, "a", new Date("2026-12-24T05:20:00Z"), admin)).ok, true, "20 past midnight");
    assert.equal((await castFaceOffVote(null, matchups[0].id, "a", new Date("2026-12-24T05:40:00Z"), admin)).ok, false);
    assert.deepEqual(await castFaceOffVote(uuid(7), matchups[0].id, "a", NOW, admin), { ok: true, side: "a", votes: { a: 1, b: 0 }, saved: true });
    assert.deepEqual(await castFaceOffVote(uuid(1), matchups[0].id, "a", NOW, admin), { ok: false, error: "That's your card. Everyone else decides this one.", then: "skip" });
  });

  it("a block in either direction takes that person's cards off the stage and out of Winner stays", async () => {
    const { admin, data, pool } = fake();
    const viewer = uuid(7);
    data.blocks.push({ blocker_id: viewer, blocked_id: uuid(900) }, { blocker_id: uuid(901), blocked_id: viewer });
    const day = await readFaceOffDay(viewer, NOW, admin, pool);
    const shown = [...day.matchups.flatMap((pair) => [pair.a, pair.b]), ...(await readRunCards("seed", viewer, admin, pool))];
    assert.ok(shown.length > 0 && shown.every((item) => ![uuid(900), uuid(901)].includes(item.owner.id)));
    assert.equal((await readFaceOffDay(null, NOW, admin, pool)).matchups.length, 5);
  });

  it("the boards name only people who turned it on, never test accounts", async () => {
    const { admin } = fake();
    assert.deepEqual((await getBoards("week", null, NOW, admin, live)).players.map((row) => row.person.username), ["p0"]);
  });

  it("Winner stays never deals a card that went private or away since the shared read", async () => {
    const { admin, data, pool } = fake();
    const old = await pool();
    const gone = new Set(old.slice(0, 4).map((item) => item.id));
    data.public_cards = data.public_cards.filter((row) => !gone.has(String(row.id)));
    for (const seed of ["a", "b", "c"]) {
      const dealt = await readRunCards(seed, null, admin, async () => old);
      assert.equal(dealt.length, 11);
      assert.ok(dealt.every((item) => !gone.has(item.id)));
      assert.equal(new Set(dealt.map((item) => item.id)).size, 11);
    }
  });

  it("Winner stays leaves out your own cards while there are enough others", async () => {
    const { admin, pool } = fake();
    // Five owners with four cards each, one a test account: 12 cards that aren't p0's.
    for (const seed of ["a", "b", "c"]) {
      const dealt = await readRunCards(seed, uuid(900), admin, pool);
      assert.equal(dealt.length, 11);
      assert.ok(dealt.every((item) => item.owner.id !== uuid(900)));
    }
    const small = fake({ cards: Array.from({ length: 11 }, (_, n) => card(100 + n, 900 + (n % 3))) });
    const dealt = await readRunCards("a", uuid(900), small.admin, small.pool);
    assert.equal(dealt.length, 11, "too few others: a full run beats a short one");
  });

  it("the day is made from cards read then, and a card deleted meanwhile doesn't break it", async () => {
    const { admin, data } = fake();
    const real = (admin as { rpc: (name: string, args: Row) => unknown }).rpc;
    let failed = 0;
    (admin as { rpc: unknown }).rpc = (name: string, args: Row) => {
      if (name !== "make_face_off_day" || failed > 0) return real(name, args);
      failed += 1;
      data.public_cards = data.public_cards.filter((row) => row.id !== (args.p_cards as string[])[0]);
      return Promise.resolve({ data: null, error: { message: "fk", code: "23503" } });
    };
    // No pool handed in: it reads for itself, never the shared copy.
    const day = await readFaceOffDay(null, NOW, admin);
    assert.equal(failed, 1);
    assert.equal(day.matchups.length, 5);
  });

  it("a kept count never shows a card or a person who left since, and names no owner who isn't on the boards", async () => {
    const { admin, data } = fake();
    const kept: Standings = async () => ({
      players: [{ user_id: uuid(900), called: 3, counted: 4 }, { user_id: uuid(902), called: 2, counted: 4 }],
      cards: [100, 101, 105].map((n) => ({ card_id: uuid(n), votes: 5, total: 6 })),
      collectors: [{ user_id: uuid(902), votes: 5, wins: 1, top_card: uuid(102) }],
    });
    const before = await getBoards("week", uuid(901), NOW, admin, kept);
    assert.deepEqual(before.cards.map((row) => [row.card.id, row.card.owner.username]), [[uuid(100), "p0"], [uuid(101), ""], [uuid(105), "p0"]]);
    assert.equal(before.optedIn, false);
    data.public_cards = data.public_cards.filter((row) => row.id !== uuid(100) && row.id !== uuid(102));
    data.profiles[2].leaderboard_opt_in = false;
    const after = await getBoards("week", null, NOW, admin, kept);
    assert.deepEqual(after.cards.map((row) => row.card.id), [uuid(101), uuid(105)]);
    assert.deepEqual(after.players.map((row) => row.person.username), ["p0"]);
    assert.deepEqual(after.collectors, []);
    data.blocks.push({ blocker_id: uuid(900), blocked_id: uuid(7) });
    assert.deepEqual((await getBoards("week", uuid(7), NOW, admin, kept)).players, []);
  });

  it("the day ends at midnight in New York, clock changes included", () => {
    assert.equal(dayEnds(NOW), "2026-12-24T05:00:00.000Z");
    assert.equal(dayEnds(new Date("2026-12-24T04:59:00Z")), "2026-12-24T05:00:00.000Z");
    assert.equal(dayEnds(new Date("2026-03-07T20:00:00Z")), "2026-03-08T05:00:00.000Z");
    assert.equal(dayEnds(new Date("2026-03-08T20:00:00Z")), "2026-03-09T04:00:00.000Z");
  });
});

describe("face-off results", () => {
  const DAY = "2026-12-23";
  const NEXT = new Date("2026-12-24T17:00:00Z");
  const votesOn = (matchup: string, a: number, b: number): Row[] => [
    ...Array.from({ length: a }, (_, n) => ({ matchup_id: matchup, user_id: uuid(2000 + n), side: "a" })),
    ...Array.from({ length: b }, (_, n) => ({ matchup_id: matchup, user_id: uuid(3000 + n), side: "b" })),
  ];

  it("a day is over 30 minutes past midnight in New York, the same as on the boards", () => {
    assert.equal(finishedFaceOffDay(new Date("2026-12-24T05:10:00Z")), "2026-12-22");
    assert.equal(finishedFaceOffDay(new Date("2026-12-24T05:31:00Z")), DAY);
  });

  it("an open day gives nothing away, and a finished one shows every pair's votes to anyone", async () => {
    const { admin, data, pool } = fake();
    const { matchups } = await readFaceOffDay(null, NOW, admin, pool);
    data.face_off_votes.push(...votesOn(matchups[0].id, 4, 1));
    assert.equal(await readFaceOffResults(null, DAY, NOW, admin), null);
    assert.equal(await readFaceOffResults(null, "2027-01-05", NEXT, admin), null);
    const results = await readFaceOffResults(null, DAY, NEXT, admin);
    assert.equal(results?.latest, true);
    assert.equal(results?.matchups.length, 5);
    assert.deepEqual(results?.matchups[0].votes, { a: 4, b: 1 });
    assert.ok(results?.matchups.every((pair) => pair.mine === null && pair.owned === null));
    assert.deepEqual((await readFaceOffResults(null, "2026-12-20", NEXT, admin))?.matchups, []);
  });

  it("knows the viewer's picks and cards, and leaves out private cards and anyone blocked", async () => {
    const { admin, data, pool } = fake();
    const { matchups } = await readFaceOffDay(null, NOW, admin, pool);
    data.face_off_votes.push({ matchup_id: matchups[1].id, user_id: uuid(7), side: "b" });
    assert.equal((await readFaceOffResults(uuid(7), DAY, NEXT, admin))?.matchups[1].mine, "b");
    const owner = matchups[0].a.owner.id;
    assert.equal((await readFaceOffResults(owner, DAY, NEXT, admin))?.matchups[0].owned, "a");
    data.blocks.push({ blocker_id: owner, blocked_id: uuid(7) });
    const seen = await readFaceOffResults(uuid(7), DAY, NEXT, admin);
    assert.ok(seen!.matchups.every((pair) => pair.a.owner.id !== owner && pair.b.owner.id !== owner));
    data.public_cards = data.public_cards.filter((row) => row.id !== matchups[4].b.id);
    assert.ok(!(await readFaceOffResults(null, DAY, NEXT, admin))!.matchups.some((pair) => pair.id === matchups[4].id));
  });

  it("splits a day by person: their cards and their picks, and nobody else's", async () => {
    const { admin, data, pool } = fake();
    const { matchups } = await readFaceOffDay(null, NOW, admin, pool);
    // More picks than one read returns.
    data.face_off_votes.push(...votesOn(matchups[0].id, 700, 400), { matchup_id: matchups[1].id, user_id: uuid(2000), side: "b" });
    const parts = await readDayParts(DAY, admin);
    assert.deepEqual(parts.get(uuid(2000))?.map((pair) => [pair.id, pair.mine, pair.owned]), [[matchups[0].id, "a", null], [matchups[1].id, "b", null]]);
    assert.equal(parts.get(uuid(3399))?.length, 1, "the last one on the second read");
    assert.deepEqual(parts.get(uuid(3399))?.[0].votes, { a: 700, b: 400 });
    const owner = matchups[0].b.owner.id;
    assert.ok(parts.get(owner)?.some((pair) => pair.id === matchups[0].id && pair.owned === "b" && pair.mine === null));
    assert.equal((await readDayParts("2026-12-20", admin)).size, 0);
    // Blocked either way: that pair is out of the push, as it is on the page.
    data.blocks.push({ blocker_id: owner, blocked_id: uuid(2000) });
    assert.deepEqual((await readDayParts(DAY, admin)).get(uuid(2000))?.some((pair) => pair.id === matchups[0].id) ?? false, false);
  });

  it("the next day's page points at them, and plays on without them", async () => {
    const { admin, data, pool } = fake();
    const { matchups } = await readFaceOffDay(null, NOW, admin, pool);
    data.face_off_votes.push(...votesOn(matchups[2].id, 1, 6));
    const next = await readFaceOffDay(uuid(7), NEXT, admin, pool);
    assert.deepEqual([next.teaser?.day, next.teaser?.detail], [DAY, `${matchups[2].b.player} took the day`]);
    assert.equal(next.matchups.length, 5);
    // A read about yesterday that never answers doesn't hold up today.
    const from = (admin as unknown as { rpc: (name: string, args: Row) => Promise<unknown> }).rpc;
    let asked = 0;
    (admin as unknown as { rpc: unknown }).rpc = (name: string, args: Row) => (name === "face_off_counts" && (asked += 1) === 1 ? new Promise(() => {}) : from(name, args));
    const stuck = await readFaceOffDay(uuid(7), NEXT, admin, pool);
    assert.deepEqual([stuck.teaser, stuck.matchups.length], [null, 5]);
    const quiet = fake();
    assert.equal((await readFaceOffDay(null, NOW, quiet.admin, quiet.pool)).teaser, null);
    assert.equal(await readFaceOffResults(null, DAY, NEXT, fake({ missing: true }).admin), null);
  });
});
