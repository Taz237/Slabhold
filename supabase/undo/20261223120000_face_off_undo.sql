-- UNAPPLIED. Needs Donnie's OK before running. Undoes 20261223120000_face_off.sql.
-- This deletes every Face-off pair and pick for good. Nothing else is touched.
set local lock_timeout = '5s';

drop function if exists public.face_off_player_board(date, date, int);
drop function if exists public.face_off_collector_board(date, date, int);
drop function if exists public.face_off_card_board(date, date, int);
drop function if exists public.face_off_sides(date, date);
drop function if exists public.face_off_days(uuid, date);
drop function if exists public.cast_face_off_vote(uuid, uuid, text, timestamptz);
drop function if exists public.face_off_counts(uuid[]);
drop function if exists public.make_face_off_day(date, uuid[]);
drop table if exists public.face_off_votes;
drop table if exists public.face_off_matchups;

notify pgrst, 'reload schema';
