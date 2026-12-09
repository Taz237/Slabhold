-- UNAPPLIED. Needs review before running.
-- Do not run supabase db push. Do not apply this with the Supabase CLI.
--
-- Tells a card's owner when someone else hearts or comments on their card in
-- the Catalog. In-app notifications only. No push is sent: the push trigger
-- (private.push_outbox_from_notification) only queues the kinds it lists, and
-- these two are not on its list. This file does not touch it.
--
-- What this changes, in plain words:
--
-- 1) notifications_kind on public.notifications gains two values,
--    'card_like' and 'card_comment'. Nothing is removed, so every notification
--    already saved still passes. The list is the one from
--    20261127200000_vouches.sql plus these two.
--
-- 2) A new private table, private.card_like_notices: one row per
--    (card, person) the first time that person's heart told the owner. It is
--    how "at most one heart notification per person per card" is kept. An
--    unlike leaves the row, so unlike-then-like sends nothing new. It lives in
--    the private schema with no grants, so no client can read or clear it
--    (people may delete notifications they sent, so the notification row
--    alone could not be trusted for this). Rows go away with the card or the
--    account.
--
-- 3) Three small trigger functions, each on a Catalog table:
--      private.notify_card_like          after insert on public.card_likes
--      private.notify_card_comment       after insert on public.card_comments
--      private.forget_card_comment_notice after delete on public.card_comments
--    The first two write one notification for the card's owner, with a link
--    (/catalog?card=<card id>, plus &comment=<comment id> for a comment) and
--    the ids in metadata. A comment's notice also carries the first 80
--    characters as its preview. The third removes a comment's notice when the
--    comment is deleted, so a notice never points at a comment that is gone.
--
--    Rules, checked in the database:
--      - Your own heart or comment on your own card: nothing is written.
--      - A block in either direction (private.is_blocked): nothing is written.
--      - A mute: the row is written but the owner never reads it. That is the
--        existing "Read related notifications" policy from
--        20261017260000_notification_mute_on_read.sql, which already hides
--        every kind from a muted actor. It is done on read on purpose, so the
--        muted person can't tell they were muted. This file leaves it alone.
--      - Hearts: once per person per card (see 2). Comments: one per comment.
--      - Clients still can't write these kinds themselves:
--        private.notification_insert_allowed refuses kinds it doesn't know.
--      - A problem inside any of the three functions is logged as a warning
--        and swallowed. The heart, the comment or the delete itself always
--        saves.
--
-- 4) One small index, notifications_card_comment_idx, on the comment id inside
--    metadata, only over 'card_comment' rows. It keeps (3)'s delete cheap.
--
-- Nothing else changes: no existing policy, grant, function, trigger or row
-- is altered, and no rows are written or deleted when this runs. Hearts and
-- comments made before it runs do not get notifications.
--
-- Run it after 20261127200000_vouches.sql, and only where public.card_likes
-- and public.card_comments exist. It checks and refuses to run otherwise.
--
-- DEPLOY ORDER: ship the app change first, then run this.
--   - App first, this later: safe. Nothing writes the new kinds yet, so the
--     new code just waits. Hearts and comments work as they do today.
--   - This first, app later: nothing breaks and nothing is lost, but an app
--     build from before the change doesn't know the two kinds and would word
--     them as "followed you" with a link to Home until it is updated. So
--     don't run this until the app change is live.
--
-- ROLLBACK: supabase/undo/20261209140000_card_notifications_undo.sql drops
-- the three triggers and functions, the index and private.card_like_notices,
-- and puts notifications_kind back to the list from 20261127200000_vouches.sql.
-- It refuses to run while any 'card_like' or 'card_comment' notification still
-- exists (the old check would not accept those rows), so the reviewer decides
-- what to do with them first. It needs Donnie's OK like any undo. Hearts and
-- comments themselves are never touched.
--
-- Safe to run twice.

-- No begin/commit: apply_migration wraps the file in one transaction.
set local lock_timeout = '5s';

do $$
begin
  if to_regclass('public.vouches') is null then
    raise exception 'Refused: public.vouches is missing. Run 20261127200000_vouches.sql first.'
      using errcode = '55000';
  end if;
  if to_regclass('public.card_likes') is null or to_regclass('public.card_comments') is null then
    raise exception 'Refused: public.card_likes or public.card_comments is missing. There is nothing to notify about here.'
      using errcode = '55000';
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- 1) Two new kinds
-- ---------------------------------------------------------------------------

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
    'vouch_reply',
    'card_like',
    'card_comment'
  ));

-- ---------------------------------------------------------------------------
-- 2) Who has already been announced, per card
-- ---------------------------------------------------------------------------

create table if not exists private.card_like_notices (
  card_id uuid not null references public.cards (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (card_id, user_id)
);

create index if not exists card_like_notices_user_idx
  on private.card_like_notices (user_id);

alter table private.card_like_notices enable row level security;
revoke all on table private.card_like_notices from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4) Finding a comment's notice
-- ---------------------------------------------------------------------------

create index if not exists notifications_card_comment_idx
  on public.notifications ((metadata ->> 'comment_id'))
  where kind = 'card_comment';

-- ---------------------------------------------------------------------------
-- 3) The triggers
-- ---------------------------------------------------------------------------

create or replace function private.notify_card_like()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  card_owner uuid;
  added integer;
begin
  select c.user_id into card_owner from public.cards c where c.id = new.card_id;

  if card_owner is null or card_owner = new.user_id then
    return null;
  end if;
  if private.is_blocked(new.user_id, card_owner) then
    return null;
  end if;

  -- Once per person per card. An unlike leaves this row, so a relike stops here.
  insert into private.card_like_notices (card_id, user_id)
  values (new.card_id, new.user_id)
  on conflict do nothing;
  get diagnostics added = row_count;
  if added = 0 then
    return null;
  end if;

  insert into public.notifications (recipient_id, actor_id, kind, href, metadata)
  values (
    card_owner,
    new.user_id,
    'card_like',
    '/catalog?card=' || new.card_id::text,
    pg_catalog.jsonb_build_object('card_id', new.card_id)
  );
  return null;
exception
  when others then
    -- The heart always saves. Everything above is undone together, so the next heart can try again.
    raise warning 'card like notice skipped (%)', sqlstate;
    return null;
end;
$$;

revoke all on function private.notify_card_like() from public, anon, authenticated;

drop trigger if exists card_likes_notify_owner on public.card_likes;
create trigger card_likes_notify_owner
  after insert on public.card_likes
  for each row
  execute function private.notify_card_like();

create or replace function private.notify_card_comment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  card_owner uuid;
  preview text;
begin
  select c.user_id into card_owner from public.cards c where c.id = new.card_id;

  if card_owner is null or card_owner = new.user_id then
    return null;
  end if;
  if private.is_blocked(new.user_id, card_owner) then
    return null;
  end if;

  -- Control characters, bidi overrides and zero-width characters never reach the preview.
  preview := pg_catalog.regexp_replace(
    coalesce(new.body, ''),
    '[\u0001-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]',
    '',
    'g'
  );
  preview := nullif(pg_catalog.btrim(preview, E' \t\r\n'), '');
  if preview is not null and pg_catalog.char_length(preview) > 80 then
    preview := pg_catalog.left(preview, 77) || '…';
  end if;

  insert into public.notifications (recipient_id, actor_id, kind, href, preview, metadata)
  values (
    card_owner,
    new.user_id,
    'card_comment',
    '/catalog?card=' || new.card_id::text || '&comment=' || new.id::text,
    preview,
    pg_catalog.jsonb_build_object('card_id', new.card_id, 'comment_id', new.id)
  );
  return null;
exception
  when others then
    -- The comment always saves.
    raise warning 'card comment notice skipped (%)', sqlstate;
    return null;
end;
$$;

revoke all on function private.notify_card_comment() from public, anon, authenticated;

drop trigger if exists card_comments_notify_owner on public.card_comments;
create trigger card_comments_notify_owner
  after insert on public.card_comments
  for each row
  execute function private.notify_card_comment();

create or replace function private.forget_card_comment_notice()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.notifications n
  where n.kind = 'card_comment'
    and n.metadata ->> 'comment_id' = old.id::text;
  return null;
exception
  when others then
    -- The delete always goes through.
    raise warning 'card comment notice not removed (%)', sqlstate;
    return null;
end;
$$;

revoke all on function private.forget_card_comment_notice() from public, anon, authenticated;

drop trigger if exists card_comments_forget_notice on public.card_comments;
create trigger card_comments_forget_notice
  after delete on public.card_comments
  for each row
  execute function private.forget_card_comment_notice();
