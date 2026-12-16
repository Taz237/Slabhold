-- Applied to production 2026-12-15 (QA Guard fixed copy).
-- QA Guard fixed copy (PR #455): adds lock_timeout, closes the id sequence to browser roles,
-- and refuses control / invisible / direction-changing characters, untrimmed text and 7+ digit runs in scan_feedback text.

-- QA: no begin/commit here (the apply wrapper owns the transaction); lock_timeout stays local to it.
set local lock_timeout = '5s';
-- Do not `supabase db push` this, and do not apply it with the Supabase CLI.
--
-- The scanner's learning loop and its picture-match counter (lib/scan/picture-server.ts).
--
-- The app works without any of this. Until it is applied:
--   - nothing is remembered and nothing is looked up from memory;
--   - no picture-match call is made at all (the month's count can't be kept, so the
--     server won't spend a call it can't count). Scans read the card's text as before.
--
-- public.scan_feedback
--   One row each time a collector confirms a scanned card (Add to my collection), with the
--   front photo's 64-bit fingerprint (a difference hash, never the photo) and OUR OWN final
--   answer: player, year, set, card #, parallel, grader and grade. No cert number. Nothing of
--   the picture-match service's own response is stored.
--   Written by POST /api/scan/feedback with the service role. Read only through
--   match_scan_feedback below, by the server. No browser role can read or write it.
--
-- public.match_scan_feedback(p_hash, p_max_distance)
--   The card collectors confirmed for a photo within p_max_distance bits of p_hash: the
--   card with the most collectors behind it, then the most confirmations, then the newest.
--   Returns the card's fields only: no user id, no row id, no hash.
--   It reads every row (a bit count per row). Fine while the table is small; it will want
--   a smarter index once the table is in the hundreds of thousands of rows.
--
-- public.scan_cardsight_calls
--   One row per calendar month (UTC): how many picture-match calls were made.
--
-- public.count_cardsight_call(p_month, p_limit)
--   Adds one to the month's count and returns the new count, or -1 (adding nothing) when
--   the month is already at p_limit. One statement, so two scans at once can't both take
--   the last call.
--
-- Undo:
--   drop function if exists public.count_cardsight_call(date, int);
--   drop table if exists public.scan_cardsight_calls;
--   drop function if exists public.match_scan_feedback(bigint, int);
--   drop table if exists public.scan_feedback;

create table if not exists public.scan_feedback (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  image_hash bigint not null,
  player_name text not null check (char_length(player_name) between 1 and 80),
  sport text not null default '' check (char_length(sport) <= 24),
  year_label text not null check (year_label ~ '^\d{4}(-\d{2})?$'),
  set_brand text not null check (char_length(set_brand) between 1 and 80),
  card_number text not null default '' check (char_length(card_number) <= 20),
  parallel text not null default '' check (char_length(parallel) <= 80),
  grade_company text not null default '' check (char_length(grade_company) <= 24),
  grade text not null default '' check (char_length(grade) <= 12),
  source text not null check (source in ('cardsight', 'memory', 'ocr', 'pick_list')),
  was_corrected boolean not null default false,
  cardsight_confidence text check (cardsight_confidence in ('High', 'Medium', 'Low')),
  -- QA: text is trimmed, has no control, invisible or direction-changing characters, and no run of
  -- 7+ digits (a cert or phone number), the same rule as the other scan tables.
  constraint scan_feedback_text_clean check (
    player_name = btrim(player_name) and player_name !~ E'[\u0001-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]'
    and sport = btrim(sport) and sport !~ E'[\u0001-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]'
    and set_brand = btrim(set_brand) and set_brand !~ E'[\u0001-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]'
    and card_number = btrim(card_number) and card_number !~ E'[\u0001-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]'
    and parallel = btrim(parallel) and parallel !~ E'[\u0001-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]'
    and grade_company = btrim(grade_company) and grade_company !~ E'[\u0001-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]'
    and grade = btrim(grade) and grade !~ E'[\u0001-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]'
    and player_name !~ '[0-9]{7,}' and sport !~ '[0-9]{7,}' and set_brand !~ '[0-9]{7,}'
    and card_number !~ '[0-9]{7,}' and parallel !~ '[0-9]{7,}' and grade_company !~ '[0-9]{7,}' and grade !~ '[0-9]{7,}'
  )
);

create index if not exists scan_feedback_image_hash_idx on public.scan_feedback (image_hash);
create index if not exists scan_feedback_user_created_idx on public.scan_feedback (user_id, created_at desc);
create index if not exists scan_feedback_created_at_idx on public.scan_feedback (created_at desc);

alter table public.scan_feedback enable row level security;

-- No policies: nobody reads or writes a row from the browser, their own included.
-- The Next.js server does both with the service role.
revoke all on public.scan_feedback from public, anon, authenticated;
-- QA: prod's default privileges also give anon and authenticated ALL on the new identity sequence.
revoke all on sequence public.scan_feedback_id_seq from public, anon, authenticated;
grant select, insert, delete on public.scan_feedback to service_role;

create or replace function public.match_scan_feedback(p_hash bigint, p_max_distance int)
returns table (
  player_name text,
  sport text,
  year_label text,
  set_brand text,
  card_number text,
  collectors bigint,
  confirmations bigint
)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    f.player_name,
    max(f.sport) as sport,
    f.year_label,
    f.set_brand,
    f.card_number,
    count(distinct f.user_id) as collectors,
    count(*) as confirmations
  from public.scan_feedback f
  where bit_count((f.image_hash # p_hash)::bit(64)) <= least(greatest(coalesce(p_max_distance, 0), 0), 16)
  group by f.player_name, f.year_label, f.set_brand, f.card_number
  order by count(distinct f.user_id) desc, count(*) desc, max(f.created_at) desc
  limit 1;
$$;

revoke all on function public.match_scan_feedback(bigint, int) from public, anon, authenticated;
grant execute on function public.match_scan_feedback(bigint, int) to service_role;

create table if not exists public.scan_cardsight_calls (
  month date primary key check (month = date_trunc('month', month)::date),
  calls int not null default 0 check (calls >= 0)
);

alter table public.scan_cardsight_calls enable row level security;

-- No policies: the Next.js server counts with the service role only.
revoke all on public.scan_cardsight_calls from public, anon, authenticated;
grant select, insert, update on public.scan_cardsight_calls to service_role;

create or replace function public.count_cardsight_call(p_month date, p_limit int)
returns int
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_calls int;
begin
  insert into public.scan_cardsight_calls (month, calls)
  values (p_month, 0)
  on conflict (month) do nothing;

  update public.scan_cardsight_calls
  set calls = calls + 1
  where month = p_month and calls < p_limit
  returning calls into v_calls;

  return coalesce(v_calls, -1);
end;
$$;

revoke all on function public.count_cardsight_call(date, int) from public, anon, authenticated;
grant execute on function public.count_cardsight_call(date, int) to service_role;
