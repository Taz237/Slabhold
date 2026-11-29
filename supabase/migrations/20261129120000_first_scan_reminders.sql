-- UNAPPLIED. Needs review before running.
-- Do not run supabase db push. Do not apply this with the Supabase CLI.
--
-- First-scan reminder: one push, ever, per account.
--
-- About a day after sign-up, an account that still has no cards and has push
-- on gets one push: "Got your cards handy? Scan your first one." The daily
-- push sweep (lib/push/first-scan.ts) inserts a row here BEFORE it sends.
-- The primary key means only one insert per account can ever win, so the
-- push can't go out twice, even if two sweeps run at once.
--
-- Until this runs, the sweep's insert fails and it sends nothing. No other
-- code reads this table.
--
-- Only the service role touches it: RLS is on with no policies, and anon and
-- authenticated have no grants.

set local lock_timeout = '5s';

create table if not exists public.first_scan_reminders (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  sent_at timestamptz not null default now()
);

alter table public.first_scan_reminders enable row level security;

revoke all on table public.first_scan_reminders from anon, authenticated;
grant select, insert on table public.first_scan_reminders to service_role;

comment on table public.first_scan_reminders is
  'One row per account that got the one-time first-scan push. Written by the push sweep before it sends.';
