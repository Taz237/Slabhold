-- UNAPPLIED. Needs review before running.
-- Do not run supabase db push. Do not apply this with the Supabase CLI.
--
-- Weekly collection recap push and "your card moved" push.
--
-- 1) public.notification_prefs: two new switches, both on by default.
--      push_weekly_recap  Sunday's "Your collection this week: +$42 (3 cards up)".
--      push_card_moved    "Your 2024 Prizm Nabers is up 18% this week".
--    Existing rows get true (the column default). The existing RLS policies
--    and grants on the table already cover the new columns: a user reads and
--    writes only their own row.
--
-- 2) public.value_push_log: one row per push that went out. The push sweep
--    (lib/push/value-pushes.ts) inserts a row here BEFORE it sends. The
--    unique key (user_id, kind, sent_on) means only one insert can win, so:
--      weekly_recap  one per account per Sunday (sent_on is that Sunday),
--      card_moved    one per account per day (sent_on is the day),
--    even if two sweeps run at once. Dates are America/New_York, like the
--    saved card values. card_id and direction record which card a card moved
--    push named, so the same card moving the same way is not pushed again
--    for 7 days. card_id has no foreign key on purpose: deleting a card must
--    not be blocked by, or rewrite, this log.
--    The sweep deletes rows older than 60 days.
--
-- Until this runs:
--   - the sweep's read of value_push_log fails and it sends neither push;
--   - Settings > Notifications still saves every existing switch (the app
--     retries without the two new columns), and the two new switches say
--     "Couldn't save".
--
-- No cron, trigger, function or existing policy changes. Nothing here reads
-- or changes cards, card values or snapshots.
--
-- Only the service role touches value_push_log: RLS is on with no policies,
-- and anon and authenticated have no grants.

begin;

set local lock_timeout = '5s';

alter table public.notification_prefs
  add column if not exists push_weekly_recap boolean not null default true;

alter table public.notification_prefs
  add column if not exists push_card_moved boolean not null default true;

comment on column public.notification_prefs.push_weekly_recap is
  'Push the Sunday recap of the week''s change in the collection.';

comment on column public.notification_prefs.push_card_moved is
  'Push when one of the account''s cards moves 15% or more against 7 days ago.';

create table if not exists public.value_push_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null,
  sent_on date not null,
  card_id uuid,
  direction text,
  sent_at timestamptz not null default now(),
  constraint value_push_log_kind check (kind in ('weekly_recap', 'card_moved')),
  constraint value_push_log_direction check (direction is null or direction in ('up', 'down')),
  constraint value_push_log_once unique (user_id, kind, sent_on)
);

create index if not exists value_push_log_sent_on_idx
  on public.value_push_log (sent_on);

alter table public.value_push_log enable row level security;

revoke all on table public.value_push_log from public, anon, authenticated;
grant select, insert, delete on table public.value_push_log to service_role;

comment on table public.value_push_log is
  'One row per weekly recap or card moved push. Written by the push sweep before it sends.';

commit;
