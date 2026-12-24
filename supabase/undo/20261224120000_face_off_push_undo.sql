-- UNAPPLIED. Needs Donnie's OK before running. Undoes 20261224120000_face_off_push.sql.
-- Deletes the record of Face-off pushes already sent and everyone's "Face-off results"
-- switch. Nothing else is touched. Revert the app code first.
set local lock_timeout = '5s';

delete from public.value_push_log where kind = 'face_off';
alter table public.value_push_log drop constraint if exists value_push_log_kind;
alter table public.value_push_log
  add constraint value_push_log_kind check (kind in ('weekly_recap', 'card_moved'));

alter table public.notification_prefs drop column if exists push_face_off;

notify pgrst, 'reload schema';
