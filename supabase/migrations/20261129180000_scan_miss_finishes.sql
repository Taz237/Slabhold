-- UNAPPLIED. Needs review before running.
-- Do not `supabase db push` this, and do not apply it with the Supabase CLI.
--
-- One small table for the scanner: how a scan that missed still ended with the
-- card added. Text only: no photos, no cert numbers, no player names and no
-- user ids.
--
-- The app works without it. Until this is applied, a finish is still written
-- to the server log as one "[scan-miss-finish]" line next to the miss's own
-- "[scan-miss]" line. Nothing else reads or writes this table.
--
-- It is its own table, not a column on public.scan_misses, so the misses
-- table and its weekly counts stay exactly as they are.
--
-- public.scan_miss_finishes
--   One row per miss that ended with a card added. `path` is how:
--     scan        the card the scan itself showed, added as it was
--     suggestion  a card picked from the suggestions
--     search      a card found with "Find your card"
--     typed       a card typed in with "Add it step by step", once it saved
--   `reason` is why the scan was a miss (the same words as scan_misses.reason).
--   Written by POST /api/scan/miss/finish with the service role. Read by the
--   team only.
--
-- public.scan_miss_finish_weekly
--   Finishes per week by path and reason.
--
-- Undo:
--   drop view if exists public.scan_miss_finish_weekly;
--   drop table if exists public.scan_miss_finishes;

create table if not exists public.scan_miss_finishes (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  path text not null check (path in ('scan', 'suggestion', 'search', 'typed')),
  reason text not null check (reason in ('no_text', 'no_player', 'player_only', 'unpinned', 'open_fields', 'none_of_these')),
  kind text not null default 'unknown' check (kind in ('card', 'slab', 'unknown')),
  sport text not null default '' check (char_length(sport) <= 24),
  year_label text not null default '' check (char_length(year_label) <= 12),
  set_brand text not null default '' check (char_length(set_brand) <= 80)
);

create index if not exists scan_miss_finishes_created_at_idx on public.scan_miss_finishes (created_at desc);

alter table public.scan_miss_finishes enable row level security;

-- No policies: the Next.js server writes with the service role only.
revoke all on public.scan_miss_finishes from anon, authenticated;
grant select, insert, delete on public.scan_miss_finishes to service_role;

create or replace view public.scan_miss_finish_weekly
with (security_invoker = true) as
select
  date_trunc('week', created_at)::date as week,
  path,
  reason,
  count(*) as finishes
from public.scan_miss_finishes
group by 1, 2, 3
order by 1 desc, finishes desc;

revoke all on public.scan_miss_finish_weekly from anon, authenticated;
grant select on public.scan_miss_finish_weekly to service_role;
