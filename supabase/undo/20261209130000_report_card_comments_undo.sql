-- UNDO. Do not run without Donnie's OK.
-- Do not run supabase db push. Do not apply this with the Supabase CLI.
--
-- Takes supabase/migrations/20261209130000_report_card_comments.sql back out.
-- This file is in supabase/undo/, not supabase/migrations/, so nothing ever
-- runs it by accident.
--
-- What it does
--   - Puts reports_target_type_check back to
--     ('post', 'reply', 'user', 'vouch', 'vouch_reply').
--   - Puts private.set_report_target back to the body from
--     20261127200000_vouches.sql, without the 'card_comment' case.
--
-- It refuses to run while any report with target_type 'card_comment' still
-- exists: the old check would not accept those rows. The reviewer decides
-- what to do with them first (for example, after exporting them):
--
--   delete from public.reports where target_type = 'card_comment';
--
-- That delete is NOT part of this file on purpose.
--
-- After it runs, the Report option on a card comment answers "Comment reports
-- aren't switched on yet. Try again later." again.
--
-- Safe to run twice.

set local lock_timeout = '5s';

do $$
begin
  if exists (select 1 from public.reports where target_type = 'card_comment') then
    raise exception 'Undo refused: reports about card comments still exist. Delete them first (see the comment at the top of this file).'
      using errcode = '55000';
  end if;
end
$$;

alter table public.reports drop constraint if exists reports_target_type_check;
alter table public.reports
  add constraint reports_target_type_check
  check (target_type in ('post', 'reply', 'user', 'vouch', 'vouch_reply'));

-- The body from 20261127200000_vouches.sql, word for word.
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
