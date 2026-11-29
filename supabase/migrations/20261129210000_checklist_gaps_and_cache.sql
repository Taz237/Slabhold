-- UNAPPLIED. Needs review before running.
-- Do not `supabase db push` this, and do not apply it with the Supabase CLI.
--
-- Two small tables for the scanner's checklist self-heal (lib/scan/checklist-heal.ts). Text only:
-- the set, the year, the sport, the source, the day it was read and the checklist rows (card #,
-- player, team). No photos, no cert numbers, no read lines and no user ids in either one.
--
-- The app works without them. Until this is applied, a gap is still written to the server log as
-- one "[checklist-gap]" line, the cache answers with nothing, and the scanner uses the checklist
-- files in the repo exactly as before. Nothing else reads or writes these tables.
--
-- public.checklist_gaps
--   The queue. One row per set, year and sport that a scan read and we had no usable checklist
--   for, with how many scans asked and why:
--     no_checklist    no checklist for that year and set
--     number_missing  a checklist loaded, without the card # the card printed
--   Written by POST /api/scan/checklist-gap through queue_checklist_gap() with the service role.
--   Read by the team, and by scripts/heal-checklists.ts from an export.
--
-- public.queue_checklist_gap(...)
--   Adds a gap, or raises the count on the row already there. Service role only.
--
-- public.checklist_cache
--   A checklist fetched for a gap, shaped like a file in lib/cards/data/checklists/: `teams` is a
--   list of team names and `sections` is [{ "name": "Base", "cards": [["12", "Player", 0], ...] }].
--   Read by GET /api/scan/checklists with the service role, only for a year and set the repo has
--   no file for. Filled by the team (scripts/heal-checklists.ts prints the row). Once the same
--   checklist is committed as a file, its row here is never read and can be deleted.
--
-- Undo:
--   drop function if exists public.queue_checklist_gap(text, text, text, text, text);
--   drop table if exists public.checklist_cache;
--   drop table if exists public.checklist_gaps;

create table if not exists public.checklist_gaps (
  sport text not null default '' check (char_length(sport) <= 24),
  year_label text not null check (year_label ~ '^\d{4}(-\d{2})?$'),
  -- The set's name with spelling taken out ("panini absolute"): one row per set however it was read.
  set_key text not null check (char_length(set_key) between 1 and 80),
  -- The set as the first scan read it.
  set_brand text not null check (char_length(set_brand) between 1 and 80),
  reason text not null check (reason in ('no_checklist', 'number_missing')),
  asks int not null default 1 check (asks >= 1),
  status text not null default 'queued' check (status in ('queued', 'loaded', 'no_source')),
  first_day date not null default current_date,
  last_day date not null default current_date,
  primary key (sport, year_label, set_key, reason)
);

create index if not exists checklist_gaps_asks_idx on public.checklist_gaps (status, asks desc);

alter table public.checklist_gaps enable row level security;

-- No policies: the Next.js server writes with the service role only.
revoke all on public.checklist_gaps from anon, authenticated;
grant select, insert, update, delete on public.checklist_gaps to service_role;

create or replace function public.queue_checklist_gap(
  p_sport text,
  p_year_label text,
  p_set_brand text,
  p_set_key text,
  p_reason text
) returns void
language sql
security invoker
set search_path = ''
as $$
  insert into public.checklist_gaps (sport, year_label, set_key, set_brand, reason)
  values (coalesce(p_sport, ''), p_year_label, p_set_key, p_set_brand, p_reason)
  on conflict (sport, year_label, set_key, reason)
  do update set asks = public.checklist_gaps.asks + 1, last_day = current_date;
$$;

revoke all on function public.queue_checklist_gap(text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.queue_checklist_gap(text, text, text, text, text) to service_role;

create table if not exists public.checklist_cache (
  sport text not null check (char_length(sport) between 1 and 24),
  year_label text not null check (year_label ~ '^\d{4}(-\d{2})?$'),
  -- The first year of year_label (2024 for "2024-25"), so a read finds either spelling.
  start_year int generated always as (substring(year_label from 1 for 4)::int) stored,
  set_key text not null check (char_length(set_key) between 1 and 80),
  product text not null check (char_length(product) between 1 and 80),
  -- Where the checklist came from: the page's URL, or the maker's file name.
  source text not null check (char_length(source) between 1 and 300),
  read_day date not null default current_date,
  cards int not null default 0 check (cards >= 0),
  teams jsonb not null default '[]'::jsonb check (jsonb_typeof(teams) = 'array'),
  sections jsonb not null check (jsonb_typeof(sections) = 'array'),
  primary key (sport, year_label, set_key)
);

create index if not exists checklist_cache_set_idx on public.checklist_cache (set_key, start_year);

alter table public.checklist_cache enable row level security;

-- No policies: the Next.js server reads with the service role only.
revoke all on public.checklist_cache from anon, authenticated;
grant select, insert, update, delete on public.checklist_cache to service_role;
