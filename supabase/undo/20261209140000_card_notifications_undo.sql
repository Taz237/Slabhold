-- UNDO. Do not run without Donnie's OK.
-- Do not run supabase db push. Do not apply this with the Supabase CLI.
--
-- Takes supabase/migrations/20261209140000_card_notifications.sql back out.
-- This file is in supabase/undo/, not supabase/migrations/, so nothing ever
-- runs it by accident.
--
-- What it does
--   - Drops the three triggers on public.card_likes and public.card_comments
--     and their functions (private.notify_card_like,
--     private.notify_card_comment, private.forget_card_comment_notice).
--   - Drops notifications_card_comment_idx and private.card_like_notices.
--   - Puts notifications_kind back to the list from
--     20261127200000_vouches.sql, without 'card_like' and 'card_comment'.
--
-- Hearts and comments on cards are never touched: public.card_likes and
-- public.card_comments keep every row.
--
-- It refuses to run while any notification of kind 'card_like' or
-- 'card_comment' still exists: the old check would not accept those rows. The
-- reviewer decides what to do with them first:
--
--   delete from public.notifications where kind in ('card_like', 'card_comment');
--
-- That delete is NOT part of this file on purpose.
--
-- After it runs, hearts and comments on cards are quiet again.
--
-- Safe to run twice.

set local lock_timeout = '5s';

do $$
begin
  if exists (select 1 from public.notifications where kind in ('card_like', 'card_comment')) then
    raise exception 'Undo refused: card notifications still exist. Delete them first (see the comment at the top of this file).'
      using errcode = '55000';
  end if;
end
$$;

drop trigger if exists card_likes_notify_owner on public.card_likes;
drop trigger if exists card_comments_notify_owner on public.card_comments;
drop trigger if exists card_comments_forget_notice on public.card_comments;

drop function if exists private.notify_card_like();
drop function if exists private.notify_card_comment();
drop function if exists private.forget_card_comment_notice();

drop index if exists public.notifications_card_comment_idx;
drop table if exists private.card_like_notices;

alter table public.notifications drop constraint if exists notifications_kind;
alter table public.notifications
  add constraint notifications_kind
  check (kind in (
    'like',
    'comment',
    'follow',
    'repost',
    'mention',
    'quote',
    'want_alert',
    'deal_confirm',
    'dm_reaction',
    'poll_ended',
    'vouch',
    'vouch_reply'
  ));
