-- UNAPPLIED. Needs review before running.
-- Do not run supabase db push. Do not apply this with the Supabase CLI.
--
-- Face-off: two public cards side by side, tap the one you'd rather own. Everyone gets the
-- same five pairs a day (New York time).
--
-- What this adds, in plain words:
--
-- 1) public.face_off_matchups: the day's five pairs. The Next.js server makes them on the
--    first visit of the day.
-- 2) public.face_off_votes: one row per person per pair, and which side they picked.
--    The first pick stands: it can't be changed.
-- 3) Eight functions, all for the server only (face_off_sides feeds the two boards of cards):
--      make_face_off_day        saves the day's pairs in one go, once, however many visits ask
--      cast_face_off_vote       saves a pick, after checking the rules below
--      face_off_counts          votes per side for some pairs
--      face_off_days            the days one person played, for their streak
--      face_off_card_board      cards by votes won
--      face_off_collector_board owners by votes their cards won
--      face_off_player_board    players by how often they picked with the crowd
--
-- Rules, checked in the database:
--   - Only today's pairs take picks. A pair stays open 30 minutes past midnight, for someone
--     mid-game.
--   - Nobody votes on a pair with their own card in it.
--   - Both cards must still be public and not sold.
--   - The boards count finished days only, and a pair counts once three people have picked.
--   - The two boards that name people read only those who turned on "Show me on leaderboards"
--     (profiles.leaderboard_opt_in). Everyone's picks still count toward the totals.
--
-- Privacy: no browser role can read or write either table or call any function. A
-- pick is only ever sent back to the person who made it. The boards show totals, and someone
-- who called every pair right can be worked out from those.
--
-- Nothing else changes: no existing table, policy, grant, function, trigger or row is touched.
-- Deleting a card or an account deletes its pairs and picks. A day is never topped up, so nobody
-- gets a sixth pair.
--
-- DEPLOY ORDER: either order is safe. Until this runs, the app shows Winner stays, which
-- needs no database, and says the daily five is on the way.
--
-- ROLLBACK: supabase/undo/20261223120000_face_off_undo.sql. It deletes every pick.
--
-- Safe to run twice.

-- No begin/commit: apply_migration wraps the file in one transaction.
set local lock_timeout = '5s';

create table if not exists public.face_off_matchups (
  id uuid primary key default gen_random_uuid(),
  day date not null,
  slot smallint not null check (slot between 1 and 5),
  card_a uuid not null references public.cards (id) on delete cascade,
  card_b uuid not null references public.cards (id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint face_off_matchups_two_cards check (card_a <> card_b),
  constraint face_off_matchups_day_slot unique (day, slot)
);
create index if not exists face_off_matchups_card_a_idx on public.face_off_matchups (card_a);
create index if not exists face_off_matchups_card_b_idx on public.face_off_matchups (card_b);

create table if not exists public.face_off_votes (
  matchup_id uuid not null references public.face_off_matchups (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  side text not null check (side in ('a', 'b')),
  created_at timestamptz not null default now(),
  primary key (matchup_id, user_id)
);
create index if not exists face_off_votes_user_idx on public.face_off_votes (user_id);

alter table public.face_off_matchups enable row level security;
alter table public.face_off_votes enable row level security;

-- No policies: nobody reads or writes a row from the browser, their own included.
revoke all on public.face_off_matchups from public, anon, authenticated;
revoke all on public.face_off_votes from public, anon, authenticated;
grant select, insert on public.face_off_matchups to service_role;
grant select, insert on public.face_off_votes to service_role;

-- p_cards: a1, b1, a2, b2 and so on. Returns nothing when the day is already made.
create or replace function public.make_face_off_day(p_day date, p_cards uuid[])
returns int
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_made int;
begin
  if coalesce(cardinality(p_cards), 0) not in (2, 4, 6, 8, 10) then
    raise exception 'one to five pairs' using errcode = '22023';
  end if;
  if (select count(distinct c) from unnest(p_cards) c) <> cardinality(p_cards) then
    raise exception 'a card can play once a day' using errcode = '22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('face_off_day'), p_day - date '2026-01-01');
  if exists (select 1 from public.face_off_matchups m where m.day = p_day) then
    return 0;
  end if;
  insert into public.face_off_matchups (day, slot, card_a, card_b)
  select p_day, n, p_cards[n * 2 - 1], p_cards[n * 2]
  from generate_series(1, cardinality(p_cards) / 2) n;
  get diagnostics v_made = row_count;
  return v_made;
end;
$$;

create or replace function public.face_off_counts(p_matchups uuid[])
returns table (matchup_id uuid, votes_a bigint, votes_b bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  select m.id, count(v.user_id) filter (where v.side = 'a'), count(v.user_id) filter (where v.side = 'b')
  from public.face_off_matchups m
  left join public.face_off_votes v on v.matchup_id = m.id
  where m.id = any (p_matchups)
  group by m.id;
$$;

-- outcome: saved, already (their first pick stands), own_card, closed or gone.
create or replace function public.cast_face_off_vote(p_user uuid, p_matchup uuid, p_side text, p_now timestamptz default now())
returns table (outcome text, side text, votes_a bigint, votes_b bigint)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_match public.face_off_matchups%rowtype;
  v_mine boolean;
  v_live int;
  v_outcome text;
begin
  if p_side is null or p_side not in ('a', 'b') then
    raise exception 'side must be a or b' using errcode = '22023';
  end if;

  select * into v_match from public.face_off_matchups m where m.id = p_matchup;
  if not found then
    return query select 'gone'::text, null::text, 0::bigint, 0::bigint;
    return;
  end if;

  select count(*), coalesce(bool_or(c.user_id = p_user), false) into v_live, v_mine
  from public.cards c
  where c.id in (v_match.card_a, v_match.card_b) and c.is_public = true and c.sold_at is null;

  if exists (select 1 from public.face_off_votes v where v.matchup_id = p_matchup and v.user_id = p_user) then
    v_outcome := 'already';
  elsif v_live < 2 then
    v_outcome := 'gone';
  elsif v_mine then
    v_outcome := 'own_card';
  elsif v_match.day not in (
    (p_now at time zone 'America/New_York')::date,
    ((p_now - interval '30 minutes') at time zone 'America/New_York')::date
  ) then
    v_outcome := 'closed';
  else
    insert into public.face_off_votes (matchup_id, user_id, side)
    values (p_matchup, p_user, p_side)
    on conflict on constraint face_off_votes_pkey do nothing;
    v_outcome := case when found then 'saved' else 'already' end;
  end if;

  return query
  select v_outcome,
    (select v.side from public.face_off_votes v where v.matchup_id = p_matchup and v.user_id = p_user),
    c.votes_a, c.votes_b
  from public.face_off_counts(array[p_matchup]) c;
end;
$$;

create or replace function public.face_off_days(p_user uuid, p_from date)
returns table (day date, picks bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  select m.day, count(*)
  from public.face_off_votes v
  join public.face_off_matchups m on m.id = v.matchup_id
  where v.user_id = p_user and m.day >= p_from
  group by m.day
  order by m.day desc;
$$;

-- Both sides of every pair from p_from to p_to, with the votes for and against.
-- A pair needs three votes to count, the same as for players, so one early pick never tops a board.
create or replace function public.face_off_sides(p_from date, p_to date)
returns table (matchup_id uuid, card_id uuid, user_id uuid, votes bigint, against bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  with pairs as (
    select m.id, m.card_a, m.card_b,
      count(*) filter (where v.side = 'a') as votes_a,
      count(*) filter (where v.side = 'b') as votes_b
    from public.face_off_matchups m
    join public.face_off_votes v on v.matchup_id = m.id
    where m.day between p_from and p_to
    group by m.id
    having count(*) >= 3
  ), sides as (
    select id, card_a as card, votes_a as votes, votes_b as against from pairs
    union all
    select id, card_b, votes_b, votes_a from pairs
  )
  select s.id, c.id, c.user_id, s.votes, s.against
  from sides s
  join public.cards c on c.id = s.card
  where c.is_public = true and c.sold_at is null;
$$;

create or replace function public.face_off_card_board(p_from date, p_to date, p_limit int)
returns table (card_id uuid, votes bigint, total bigint, wins bigint, pairs bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  select s.card_id, sum(s.votes)::bigint, sum(s.votes + s.against)::bigint, count(*) filter (where s.votes > s.against), count(*)
  from public.face_off_sides(p_from, p_to) s
  group by s.card_id
  having sum(s.votes) > 0
  order by 2 desc, sum(s.votes)::numeric / sum(s.votes + s.against) desc, 4 desc, s.card_id
  limit least(greatest(coalesce(p_limit, 0), 0), 200);
$$;

create or replace function public.face_off_collector_board(p_from date, p_to date, p_limit int)
returns table (user_id uuid, votes bigint, total bigint, wins bigint, pairs bigint, top_card uuid)
language sql
stable
security invoker
set search_path = ''
as $$
  select s.user_id, sum(s.votes)::bigint, sum(s.votes + s.against)::bigint, count(*) filter (where s.votes > s.against), count(*),
    (array_agg(s.card_id order by s.votes desc, s.against, s.card_id))[1]
  from public.face_off_sides(p_from, p_to) s
  join public.profiles o on o.id = s.user_id and o.leaderboard_opt_in
  group by s.user_id
  having sum(s.votes) > 0
  order by 2 desc, sum(s.votes)::numeric / sum(s.votes + s.against) desc, 4 desc, s.user_id
  limit least(greatest(coalesce(p_limit, 0), 0), 200);
$$;

-- called: picks on the side most people took. A pair needs three votes and a clear winner to count.
create or replace function public.face_off_player_board(p_from date, p_to date, p_limit int)
returns table (user_id uuid, called bigint, counted bigint, days bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  with pairs as (
    select m.id, m.day,
      count(*) filter (where v.side = 'a') as votes_a,
      count(*) filter (where v.side = 'b') as votes_b
    from public.face_off_matchups m
    join public.face_off_votes v on v.matchup_id = m.id
    where m.day between p_from and p_to
    group by m.id
  )
  select v.user_id,
    count(*) filter (where v.side = case when p.votes_a > p.votes_b then 'a' else 'b' end),
    count(*),
    count(distinct p.day)
  from pairs p
  join public.face_off_votes v on v.matchup_id = p.id
  join public.profiles o on o.id = v.user_id and o.leaderboard_opt_in
  where p.votes_a + p.votes_b >= 3 and p.votes_a <> p.votes_b
  group by v.user_id
  having count(*) filter (where v.side = case when p.votes_a > p.votes_b then 'a' else 'b' end) > 0
  order by 2 desc, 3 asc, 4 desc, v.user_id
  limit least(greatest(coalesce(p_limit, 0), 0), 200);
$$;

revoke all on function public.make_face_off_day(date, uuid[]) from public, anon, authenticated;
revoke all on function public.face_off_counts(uuid[]) from public, anon, authenticated;
revoke all on function public.cast_face_off_vote(uuid, uuid, text, timestamptz) from public, anon, authenticated;
revoke all on function public.face_off_days(uuid, date) from public, anon, authenticated;
revoke all on function public.face_off_sides(date, date) from public, anon, authenticated;
revoke all on function public.face_off_card_board(date, date, int) from public, anon, authenticated;
revoke all on function public.face_off_collector_board(date, date, int) from public, anon, authenticated;
revoke all on function public.face_off_player_board(date, date, int) from public, anon, authenticated;
grant execute on function public.make_face_off_day(date, uuid[]) to service_role;
grant execute on function public.face_off_counts(uuid[]) to service_role;
grant execute on function public.cast_face_off_vote(uuid, uuid, text, timestamptz) to service_role;
grant execute on function public.face_off_days(uuid, date) to service_role;
grant execute on function public.face_off_sides(date, date) to service_role;
grant execute on function public.face_off_card_board(date, date, int) to service_role;
grant execute on function public.face_off_collector_board(date, date, int) to service_role;
grant execute on function public.face_off_player_board(date, date, int) to service_role;

notify pgrst, 'reload schema';
