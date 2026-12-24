-- UNAPPLIED. Needs review before running.
-- Do not run supabase db push. Do not apply this with the Supabase CLI.
--
-- Push alert about yesterday's Face-off ("Your Anthony Davis won", "You called 4 of 5").
--
-- What this changes, in plain words:
--
-- 1) public.notification_prefs: one new switch, on by default.
--      push_face_off  "Face-off results" in Settings > Notifications.
--    Existing rows get true (the column default). The existing RLS policies and
--    grants on the table already cover the new column: a user reads and writes
--    only their own row.
--
-- 2) public.value_push_log: its list of allowed kinds gains 'face_off'. The push
--    sweep (lib/push/face-off-push.ts) inserts a row here BEFORE it sends, with
--    sent_on set to the Face-off day the push is about. The table's own unique key
--    (user_id, kind, sent_on) means an account gets one such push per day at most,
--    even if two sweeps run at once.
--
-- No row is read, changed or deleted. No table, policy, grant, function, trigger or
-- cron changes. The new check allows everything the old one did, so no existing row
-- can fail it.
--
-- DEPLOY ORDER: either order is safe. Until this runs:
--   - the insert into value_push_log is refused and no Face-off push is sent;
--   - Settings > Notifications still saves every other switch, and the new one
--     says "Couldn't save".
--   The results page and the share picture need no database change.
--
-- ROLLBACK: supabase/undo/20261224120000_face_off_push_undo.sql.
--
-- Safe to run twice.

-- No begin/commit: apply_migration wraps the file in one transaction.
set local lock_timeout = '5s';

alter table public.notification_prefs
  add column if not exists push_face_off boolean not null default true;

comment on column public.notification_prefs.push_face_off is
  'Push the day after Face-off: when the account''s card won, or how many it called.';

alter table public.value_push_log drop constraint if exists value_push_log_kind;
alter table public.value_push_log
  add constraint value_push_log_kind check (kind in ('weekly_recap', 'card_moved', 'face_off'));

comment on table public.value_push_log is
  'One row per weekly recap, card moved or Face-off results push. Written by the push sweep before it sends.';

notify pgrst, 'reload schema';
