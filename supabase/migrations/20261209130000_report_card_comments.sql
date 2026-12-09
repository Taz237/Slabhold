-- UNAPPLIED. Needs review before running.
-- Do not run supabase db push. Do not apply this with the Supabase CLI.
--
-- Lets a comment on a card (public.card_comments) be reported, the same way
-- posts, replies, users and vouches are.
--
-- What this changes, in plain words:
--
-- 1) reports_target_type_check on public.reports gains one value,
--    'card_comment'. The list becomes:
--      'post', 'reply', 'user', 'vouch', 'vouch_reply', 'card_comment'.
--    Nothing is removed, so every report already saved still passes.
--
-- 2) private.set_report_target (the trigger function that runs before each
--    report is saved) gains one case, 'card_comment'. It reads who wrote the
--    comment from public.card_comments and saves that as the reported
--    account, whatever the client sent. A comment that doesn't exist is
--    refused ("Report target not found"), like every other target. The rest
--    of the function is the body from 20261127200000_vouches.sql, word for
--    word, so a diff shows only the 2 new lines.
--
-- Nothing else changes: no new table, column, index, policy or grant, and no
-- rows are written, changed or deleted. Duplicates are still stopped by the
-- existing unique (reporter_id, target_type, target_id), and the existing
-- daily cap still applies.
--
-- Run it after 20261127200000_vouches.sql, and only where public.card_comments
-- exists. It checks both and refuses to run otherwise, because:
--   - without the vouches migration the function below would point at a
--     table that isn't there, and running vouches later would take
--     'card_comment' back out;
--   - without public.card_comments there is nothing to report.
--
-- Until this runs: the Report option on a card comment shows, and sending it
-- answers "Comment reports aren't switched on yet. Try again later." Nothing
-- is saved. Posts, replies, users and vouches report as before.
--
-- ROLLBACK: supabase/undo/20261209130000_report_card_comments_undo.sql puts
-- the check and the function back exactly as 20261127200000_vouches.sql left
-- them. It refuses to run while any report with target_type 'card_comment'
-- still exists (the old check would not accept those rows), so the reviewer
-- decides what to do with them first. It needs Donnie's OK like any undo.
--
-- Safe to run twice.

set local lock_timeout = '5s';

do $$
begin
  if to_regclass('public.vouches') is null then
    raise exception 'Refused: public.vouches is missing. Run 20261127200000_vouches.sql first.'
      using errcode = '55000';
  end if;
  if to_regclass('public.card_comments') is null then
    raise exception 'Refused: public.card_comments is missing. There are no card comments to report here.'
      using errcode = '55000';
  end if;
end
$$;

alter table public.reports drop constraint if exists reports_target_type_check;
alter table public.reports
  add constraint reports_target_type_check
  check (target_type in ('post', 'reply', 'user', 'vouch', 'vouch_reply', 'card_comment'));

-- The function from 20261127200000_vouches.sql, word for word, plus the 'card_comment' case.
create or replace function private.set_report_target()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  target uuid;
  author uuid;
begin
  if new.target_type is null or new.target_id is null then
    raise exception 'Report target is missing' using errcode = '22023';
  end if;
  if new.target_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'Report target not found' using errcode = 'P0002';
  end if;
  target := new.target_id::uuid;

  case new.target_type
    when 'post' then
      select p.user_id into author from public.posts as p where p.id = target;
    when 'reply' then
      select c.user_id into author from public.comments as c where c.id = target;
    when 'message' then
      select m.sender_id into author from public.messages as m where m.id = target;
    when 'user' then
      select u.id into author from auth.users as u where u.id = target;
    when 'vouch' then
      select v.voucher_id into author from public.vouches as v where v.id = target;
    when 'vouch_reply' then
      select v.subject_id into author from public.vouches as v where v.id = target and v.reply is not null;
    when 'card_comment' then
      select cc.user_id into author from public.card_comments as cc where cc.id = target;
    else
      raise exception 'Unknown report target type %', new.target_type using errcode = '22023';
  end case;

  if author is null then
    raise exception 'Report target not found' using errcode = 'P0002';
  end if;
  new.reported_user_id := author;
  return new;
end;
$function$;
