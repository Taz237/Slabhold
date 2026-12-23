import assert from "node:assert/strict";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import { startPostgres } from "@/lib/test/postgres";

const MIGRATION = join(process.cwd(), "supabase/migrations/20261223120000_face_off.sql");
const UNDO = join(process.cwd(), "supabase/undo/20261223120000_face_off_undo.sql");
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

// Made-up collectors: 1 to 6. Cards 11 to 16 belong to 1 to 6. Pairs 21 to 25.
const baseSql = `
create schema if not exists auth;
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
grant usage on schema public to anon, authenticated, service_role;
create table auth.users (id uuid primary key);
create table public.cards (id uuid primary key, user_id uuid not null references auth.users (id) on delete cascade, is_public boolean not null default true, sold_at timestamptz);
create table public.profiles (id uuid primary key references auth.users (id) on delete cascade, leaderboard_opt_in boolean not null default false);
grant select on public.cards, public.profiles to service_role;
insert into auth.users select ('00000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid from generate_series(1, 9) n;
insert into public.profiles select id, right(id::text, 1) <> '6' from auth.users;
insert into public.cards (id, user_id) select ('00000000-0000-4000-8000-' || lpad((n + 10)::text, 12, '0'))::uuid, ('00000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid from generate_series(1, 6) n;
`;

describe("face_off migration", async () => {
  const pg = await startPostgres("face-off-");
  after(pg.stop);
  pg.run(baseSql, "base");
  const apply = (path: string) => pg.run(`begin;\n\\i ${path}\ncommit;`, path);

  /** Runs as the server and checks one answer. */
  function expect(sql: string, answer: string, label: string) {
    pg.run(
      `set role service_role;
do $t$ declare got text; begin
  select string_agg(x::text, ' ') into got from (${sql}) x;
  if got is distinct from '${answer}' then raise exception '% got: %', '${label}', got; end if;
end $t$;`,
      label,
    );
  }
  const vote = (user: number, pair: number, side: string, at = "2026-12-23 12:00-05") =>
    `select outcome, side, votes_a, votes_b from public.cast_face_off_vote('${id(user)}', '${id(pair)}', '${side}', '${at}')`;

  it("runs twice, and no browser role can read, write or call any of it", () => {
    apply(MIGRATION);
    apply(MIGRATION);
    for (const role of ["anon", "authenticated"]) {
      for (const sql of [
        "select * from public.face_off_votes",
        "select * from public.face_off_matchups",
        `insert into public.face_off_votes values ('${id(21)}', '${id(1)}', 'a')`,
        vote(1, 21, "a"),
        `select public.make_face_off_day('2026-12-23', array['${id(11)}', '${id(12)}']::uuid[])`,
        `select * from public.face_off_days('${id(1)}', '2026-01-01')`,
        "select * from public.face_off_sides('2026-01-01', '2026-12-31')",
        "select * from public.face_off_player_board('2026-01-01', '2026-12-31', 5)",
      ]) {
        assert.throws(() => pg.run(`set role ${role};\n${sql};`, "refused"), /permission denied/, `${role}: ${sql}`);
      }
    }
  });

  it("one pair per slot a day, never a card against itself", () => {
    pg.run(
      `set role service_role; insert into public.face_off_matchups (id, day, slot, card_a, card_b) values
       ('${id(21)}', '2026-12-23', 1, '${id(11)}', '${id(12)}'), ('${id(22)}', '2026-12-23', 2, '${id(13)}', '${id(14)}'),
       ('${id(23)}', '2026-12-22', 1, '${id(11)}', '${id(13)}'), ('${id(24)}', '2026-12-22', 2, '${id(15)}', '${id(12)}');`,
      "pairs",
    );
    assert.throws(() => pg.run(`insert into public.face_off_matchups (day, slot, card_a, card_b) values ('2026-12-23', 1, '${id(15)}', '${id(16)}');`, "dup"), /face_off_matchups_day_slot/);
    assert.throws(() => pg.run(`insert into public.face_off_matchups (day, slot, card_a, card_b) values ('2026-12-23', 5, '${id(15)}', '${id(15)}');`, "self"), /two_cards/);
    assert.throws(() => pg.run(`insert into public.face_off_matchups (day, slot, card_a, card_b) values ('2026-12-23', 6, '${id(15)}', '${id(16)}');`, "slot"), /slot/);
  });

  it("the first pick stands, and an owner never votes on their own card's pair", () => {
    expect(vote(5, 21, "a"), "(saved,a,1,0)", "first");
    expect(vote(5, 21, "b"), "(already,a,1,0)", "second pick");
    expect(vote(6, 21, "b"), "(saved,b,1,1)", "another person");
    expect(vote(1, 21, "a"), "(own_card,,1,1)", "owner a");
    expect(vote(2, 21, "a"), "(own_card,,1,1)", "owner b");
    expect(vote(1, 99, "a"), "(gone,,0,0)", "no such pair");
    assert.throws(() => pg.run(`set role service_role; ${vote(3, 21, "c")};`, "side"), /side must be/);
  });

  it("takes picks only on the day, with 30 minutes past midnight New York time", () => {
    expect(vote(4, 21, "a", "2026-12-22 23:59-05"), "(closed,,1,1)", "not yet");
    expect(vote(4, 21, "a", "2026-12-24 00:31-05"), "(closed,,1,1)", "too late");
    expect(vote(4, 21, "a", "2026-12-24 00:29-05"), "(saved,a,2,1)", "mid-game");
    // 11 PM in New York is already tomorrow in UTC.
    expect(vote(3, 21, "a", "2026-12-24 04:00Z"), "(saved,a,3,1)", "evening");
  });

  it("many first visits at once make one set of pairs, and a day is never topped up", async () => {
    const make = (cards: number[]) => `select public.make_face_off_day('2026-12-30', array[${cards.map((n) => `'${id(n)}'`).join()}]::uuid[]) as made`;
    const sets = [[11, 12, 13, 14], [13, 12, 11, 15], [16, 11, 12, 14], [15, 16, 13, 11]];
    const results = await pg.runAtOnce(sets.map((cards) => `set role service_role; ${make(cards)};`));
    assert.deepEqual(results.map((result) => result.stdout.trim().split("\n").at(-1)).sort(), ["0", "0", "0", "2"]);
    expect("select count(*), count(distinct card_a) from public.face_off_matchups where day = '2026-12-30'", "(2,2)", "one set");
    pg.run(`delete from public.face_off_matchups where day = '2026-12-30' and slot = 1;`, "a card went away");
    expect(make([11, 12, 13, 14]), "(0)", "not topped up");
    assert.throws(() => pg.run(`set role service_role; ${make([11, 12, 11, 13]).replace("12-30", "12-31")};`, "twice"), /once a day/);
    assert.throws(() => pg.run(`set role service_role; ${make([11]).replace("12-30", "12-31")};`, "odd"), /one to five/);
  });

  it("a private or sold card closes its pair, and the pick someone made still reads back", () => {
    pg.run(`update public.cards set is_public = false where id = '${id(11)}';`, "private");
    expect(vote(7, 21, "a"), "(gone,,3,1)", "private");
    expect(vote(5, 21, "a"), "(already,a,3,1)", "earlier pick");
    pg.run(`update public.cards set is_public = true, sold_at = now() where id = '${id(11)}';`, "sold");
    expect(vote(7, 21, "a"), "(gone,,3,1)", "sold");
    pg.run(`update public.cards set sold_at = null where id = '${id(11)}';`, "back");
  });

  it("two taps at once save one pick", async () => {
    const results = await pg.runAtOnce(["a", "b", "a", "b"].map((side) => `set role service_role; ${vote(8, 21, side)};`));
    assert.equal(results.filter((result) => result.stdout.includes("saved")).length, 1);
    pg.run(`delete from public.face_off_votes where user_id = '${id(8)}';`, "clean");
  });

  it("the boards rank cards, owners and players from finished days", () => {
    // Dec 22. Pair 23 (11 v 13): 2, 4, 5, 6 vote a a a b. Pair 24 (15 v 12): 1, 3 split 1 to 1, 4 takes b.
    const day = "2026-12-22 12:00-05";
    for (const [user, pair, side] of [[2, 23, "a"], [4, 23, "a"], [5, 23, "a"], [6, 23, "b"], [1, 24, "a"], [3, 24, "b"], [4, 24, "b"]] as const) {
      pg.run(`set role service_role; ${vote(user, pair, side, day)};`, "vote");
    }
    // Dec 21: 14 beats 16 by 2 to 0. Two picks are too few to put either card or owner on a board.
    pg.run(`set role service_role; insert into public.face_off_matchups (id, day, slot, card_a, card_b) values ('${id(25)}', '2026-12-21', 1, '${id(14)}', '${id(16)}');`, "quiet pair");
    for (const user of [1, 2]) pg.run(`set role service_role; ${vote(user, 25, "a", "2026-12-21 12:00-05")};`, "vote");
    expect("select count(*) from public.face_off_card_board('2026-12-21', '2026-12-21', 10)", "(0)", "two votes, no card");
    expect("select count(*) from public.face_off_collector_board('2026-12-21', '2026-12-21', 10)", "(0)", "two votes, no owner");
    const range = "'2026-12-16', '2026-12-22'";
    expect(`select right(card_id::text, 2) c, votes, total, wins, pairs from public.face_off_card_board(${range}, 10)`, "(11,3,4,1,1) (12,2,3,1,1) (15,1,3,0,1) (13,1,4,0,1)", "cards");
    expect(`select right(user_id::text, 1) u, votes, wins, right(top_card::text, 2) t from public.face_off_collector_board(${range}, 2)`, "(1,3,1,11) (2,2,1,12)", "owners");
    expect(`select right(user_id::text, 1) u, called, counted, days from public.face_off_player_board(${range}, 10)`, "(4,2,2,1) (2,1,1,1) (3,1,1,1) (5,1,1,1)", "players");
    expect(`select day, picks from public.face_off_days('${id(4)}', '2026-12-01')`, "(2026-12-23,1) (2026-12-22,2)", "days");
    // Someone low down still shows when the people above them aren't on the boards.
    pg.run(`update public.profiles set leaderboard_opt_in = false where id in ('${id(1)}', '${id(4)}', '${id(2)}');`, "off");
    expect(`select right(user_id::text, 1) u, called, counted from public.face_off_player_board(${range}, 1)`, "(3,1,1)", "players who turned it on");
    expect(`select right(user_id::text, 1) u, votes from public.face_off_collector_board(${range}, 1)`, "(5,1)", "owners who turned it on");
    expect(`select right(card_id::text, 2) c, votes from public.face_off_card_board(${range}, 1)`, "(11,3)", "every public card still counts");
    pg.run(`update public.cards set is_public = false where id = '${id(11)}';`, "private");
    expect(`select right(card_id::text, 2) c from public.face_off_card_board(${range}, 1)`, "(12)", "a private card leaves the board");
  });

  it("goes away with the card or the account, and the undo removes only Face-off", () => {
    pg.run(`delete from auth.users where id = '${id(4)}';`, "account");
    expect(`select count(*) from public.face_off_votes where user_id = '${id(4)}'`, "(0)", "votes gone");
    apply(UNDO);
    apply(UNDO);
    expect("select to_regclass('public.face_off_votes') is null, count(*) from public.cards", "(t,5)", "undone");
  });
});
