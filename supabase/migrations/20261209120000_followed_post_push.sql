-- UNAPPLIED. Needs review before running.
-- Do not run supabase db push. Do not apply this with the Supabase CLI.
--
-- Push alert when someone you follow posts ("@name posted a new pickup").
--
-- What this changes, in plain words:
--
-- 1) public.notification_prefs: one new switch, on by default.
--      push_followed_post  "Posts from people you follow" in Settings >
--                          Notifications.
--    Existing rows get true (the column default). The existing RLS policies
--    and grants on the table already cover the new column: a user reads and
--    writes only their own row.
--
-- 2) public.followed_post_push_log: one row per alert that went out. The
--    flush (lib/push/followed-posts.ts) inserts a row here BEFORE it sends,
--    and reads the last 24 hours of rows to apply the limits:
--      - one alert about the same person every 6 hours,
--      - 3 alerts per follower in any 24 hours.
--    Two unique keys make a double send impossible even when two flushes run
--    at once:
--      (recipient_id, post_id)            one alert per post per follower,
--      (recipient_id, sent_on, day_slot)  day_slot is 1, 2 or 3, so a follower
--                                         can never be recorded more than 3
--                                         alerts on one UTC day.
--    post_id has no foreign key on purpose: deleting a post must not be
--    blocked by, or rewrite, this log. Rows older than 30 days are deleted by
--    the app.
--
-- Until this runs:
--   - the read of followed_post_push_log fails and no alert is sent;
--   - Settings > Notifications still saves every existing switch (the app
--     retries without the new column), and the new switch says "Couldn't
--     save".
--
-- No cron, trigger, function or existing policy changes. Nothing here reads
-- or changes posts, follows, blocks or mutes.
--
-- Only the service role touches followed_post_push_log: RLS is on with no
-- policies, and anon and authenticated have no grants.
--
-- To undo (after the app code is reverted):
--   drop table if exists public.followed_post_push_log;
--   alter table public.notification_prefs drop column if exists push_followed_post;

set local lock_timeout = '5s';

alter table public.notification_prefs
  add column if not exists push_followed_post boolean not null default true;

comment on column public.notification_prefs.push_followed_post is
  'Push when someone this account follows posts.';

create table if not exists public.followed_post_push_log (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references public.profiles (id) on delete cascade,
  author_id uuid not null references public.profiles (id) on delete cascade,
  post_id uuid not null,
  sent_on date not null,
  day_slot smallint not null,
  sent_at timestamptz not null default now(),
  constraint followed_post_push_log_day_slot check (day_slot between 1 and 3),
  constraint followed_post_push_log_not_self check (recipient_id <> author_id),
  constraint followed_post_push_log_once_per_post unique (recipient_id, post_id),
  constraint followed_post_push_log_day_cap unique (recipient_id, sent_on, day_slot)
);

create index if not exists followed_post_push_log_recipient_sent_idx
  on public.followed_post_push_log (recipient_id, sent_at);

create index if not exists followed_post_push_log_post_idx
  on public.followed_post_push_log (post_id);

create index if not exists followed_post_push_log_sent_at_idx
  on public.followed_post_push_log (sent_at);

create index if not exists followed_post_push_log_author_idx
  on public.followed_post_push_log (author_id);

alter table public.followed_post_push_log enable row level security;

revoke all on table public.followed_post_push_log from public, anon, authenticated;
grant select, insert, delete on table public.followed_post_push_log to service_role;

comment on table public.followed_post_push_log is
  'One row per followed-post push. Written by the push flush before it sends.';
