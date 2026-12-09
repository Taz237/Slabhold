import assert from "node:assert/strict";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import { startPostgres } from "@/lib/test/postgres";

const MIGRATION = "supabase/migrations/20261209140000_card_notifications.sql";
const UNDO = "supabase/undo/20261209140000_card_notifications_undo.sql";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

// Made-up collectors. Nobody here is a real account.
const OWNER = id(1); // owns the card
const FAN = id(2);
const OTHER = id(3);
const BLOCKED = id(4); // the owner blocked them
const BLOCKER = id(5); // they blocked the owner
const MUTED = id(6); // the owner muted them
const CARD = id(40);
const CARD_2 = id(41);

/** The tables and rules the migration reads, as production has them where it touches them. */
const baseSql = `
create schema if not exists auth;
create schema if not exists private;
create or replace function auth.uid() returns uuid
language sql stable
as $$ select nullif(current_setting('app.user_id', true), '')::uuid $$;

create role anon nologin;
create role authenticated nologin;
grant usage on schema public, private, auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;

create table auth.users (id uuid primary key);
create table public.profiles (id uuid primary key references auth.users (id) on delete cascade, username text not null);
create table public.posts (id uuid primary key default gen_random_uuid(), user_id uuid not null);
create table public.vouches (id uuid primary key);
create table public.cards (id uuid primary key, user_id uuid not null references auth.users (id) on delete cascade);
create table public.blocks (blocker_id uuid not null, blocked_id uuid not null, primary key (blocker_id, blocked_id));
create table public.mutes (muter_id uuid not null, muted_id uuid not null, primary key (muter_id, muted_id));

-- 20261017250000_private_safety_functions.sql
create or replace function private.is_blocked(a uuid, b uuid)
returns boolean language plpgsql stable security definer set search_path = public
as $$
begin
  if auth.uid() is not null and auth.uid() is distinct from a and auth.uid() is distinct from b then
    raise exception 'permission denied for function is_blocked' using errcode = '42501';
  end if;
  return a is not null and b is not null and a <> b and exists (
    select 1 from public.blocks
    where (blocker_id = a and blocked_id = b) or (blocker_id = b and blocked_id = a)
  );
end;
$$;
create or replace function private.is_muted(viewer uuid, author uuid)
returns boolean language plpgsql stable security definer set search_path = public
as $$
begin
  if auth.uid() is not null and auth.uid() is distinct from viewer and auth.uid() is distinct from author then
    raise exception 'permission denied for function is_muted' using errcode = '42501';
  end if;
  return viewer is not null and author is not null and viewer <> author and exists (
    select 1 from public.mutes where muter_id = viewer and muted_id = author
  );
end;
$$;
grant execute on function private.is_blocked(uuid, uuid), private.is_muted(uuid, uuid) to anon, authenticated;

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references public.profiles (id) on delete cascade,
  actor_id uuid references public.profiles (id) on delete set null,
  kind text not null,
  post_id uuid references public.posts (id) on delete set null,
  href text,
  preview text,
  metadata jsonb,
  read boolean not null default false,
  created_at timestamptz not null default now(),
  constraint notifications_kind check (kind in (
    'like', 'comment', 'follow', 'repost', 'mention', 'quote', 'want_alert', 'deal_confirm',
    'dm_reaction', 'poll_ended', 'vouch', 'vouch_reply'
  )),
  check (actor_id is null or actor_id <> recipient_id)
);
alter table public.notifications enable row level security;
grant select, update, delete on public.notifications to authenticated;
-- 20261017260000_notification_mute_on_read.sql
create policy "Read related notifications" on public.notifications
  for select using (
    (
      auth.uid() = recipient_id
      and (
        actor_id is null
        or (not private.is_blocked(auth.uid(), actor_id) and not private.is_muted(auth.uid(), actor_id))
      )
    )
    or (auth.uid() = actor_id and kind <> 'want_alert')
  );
create policy "Mark own notifications read" on public.notifications
  for update using (auth.uid() = recipient_id) with check (auth.uid() = recipient_id);
create policy "Delete notifications you sent" on public.notifications
  for delete using (auth.uid() = actor_id);

insert into auth.users (id) values ('${OWNER}'), ('${FAN}'), ('${OTHER}'), ('${BLOCKED}'), ('${BLOCKER}'), ('${MUTED}');
insert into public.profiles (id, username)
  values ('${OWNER}', 'owner'), ('${FAN}', 'fan'), ('${OTHER}', 'other'), ('${BLOCKED}', 'blocked'), ('${BLOCKER}', 'blocker'), ('${MUTED}', 'muted');
insert into public.cards (id, user_id) values ('${CARD}', '${OWNER}'), ('${CARD_2}', '${OWNER}');
insert into public.blocks (blocker_id, blocked_id) values ('${OWNER}', '${BLOCKED}'), ('${BLOCKER}', '${OWNER}');
insert into public.mutes (muter_id, muted_id) values ('${OWNER}', '${MUTED}');
`;

/** Card hearts and comments, as docs/catalog-feed-1/proposed-card-likes-comments.sql makes them. */
const cardSocialSql = `
create table public.card_likes (
  card_id uuid not null references public.cards (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (card_id, user_id)
);
create table public.card_comments (
  id uuid primary key default gen_random_uuid(),
  card_id uuid not null references public.cards (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  body text not null,
  created_at timestamptz not null default now()
);
alter table public.card_likes enable row level security;
alter table public.card_comments enable row level security;
grant select, insert, delete on public.card_likes, public.card_comments to authenticated;
create policy "hearts" on public.card_likes for all to authenticated using (true) with check (auth.uid() = user_id);
create policy "comments" on public.card_comments for all to authenticated using (true) with check (auth.uid() = user_id);
`;

const quoted = (text: string) => text.replace(/'/g, "''");
const expect = (condition: string, why: string) => `
do $$
begin
  if not (${condition}) then raise exception 'FAILED: ${quoted(why)}'; end if;
end
$$;`;
const as = (user: string) => `reset role; set role authenticated; select set_config('app.user_id', '${user}', false);`;
const admin = `reset role; select set_config('app.user_id', '', false);`;
const heart = (user: string, card = CARD) => `${as(user)}\ninsert into public.card_likes (card_id, user_id) values ('${card}', '${user}');`;
const unheart = (user: string, card = CARD) => `${as(user)}\ndelete from public.card_likes where card_id = '${card}' and user_id = '${user}';`;
const comment = (user: string, commentId: string, body: string, card = CARD) =>
  `${as(user)}\ninsert into public.card_comments (id, card_id, user_id, body) values ('${commentId}', '${card}', '${user}', '${quoted(body)}');`;
/** Notices of one kind, as the table owner counts them (no row rules). */
const notices = (kind: string, where = "true") => `(select count(*) from public.notifications where kind = '${kind}' and ${where})`;

/** The files have no begin/commit: apply_migration wraps each in one transaction, so the tests do too. */
const inOneTransaction = (file: string) => `begin;\n\\i ${join(process.cwd(), file)}\ncommit;\n`;
const kinds = `(select pg_get_constraintdef(c.oid) from pg_constraint c where c.conrelid = 'public.notifications'::regclass and c.conname = 'notifications_kind')`;

describe("card notifications migration (postgres)", () => {
  const stops: (() => void)[] = [];
  after(() => {
    for (const stop of stops) stop();
  });

  it("refuses to run where card hearts and comments don't exist, changing nothing", async () => {
    const db = await startPostgres("card-notices-guard-");
    stops.push(db.stop);
    db.run(baseSql, "setup");
    assert.throws(() => db.run(inOneTransaction(MIGRATION), "no card tables"), /Refused: public\.card_likes or public\.card_comments is missing/);
    db.run(expect(`${kinds} not like '%card_like%'`, "the check is untouched"), "untouched");
  });

  it("tells the owner about someone else's heart, once per person per card", async () => {
    const db = await startPostgres("card-notices-hearts-");
    stops.push(db.stop);
    db.run(baseSql + cardSocialSql, "setup");

    // Before the migration: a heart is quiet.
    db.run(`${heart(OTHER, CARD_2)}\n${admin}\n${expect(`(select count(*) from public.notifications) = 0`, "no notice before the migration")}`, "before");

    db.run(inOneTransaction(MIGRATION), "migration");
    db.run(inOneTransaction(MIGRATION), "migration again");

    db.run(
      `${heart(FAN)}
${admin}
${expect(`${notices("card_like")} = 1`, "one notice for the heart")}
${expect(`${notices("card_like", `recipient_id = '${OWNER}' and actor_id = '${FAN}' and read = false`)} = 1`, "to the owner, from the fan, unread")}
${expect(`(select href from public.notifications where kind = 'card_like') = '/catalog?card=${CARD}'`, "it links to the card")}
${expect(`(select metadata ->> 'card_id' from public.notifications where kind = 'card_like') = '${CARD}'`, "and carries the card id")}
${expect(`(select count(*) from public.notifications) = 1`, "the heart from before the migration is not announced late")}`,
      "a heart",
    );

    // Your own heart on your own card.
    db.run(`${heart(OWNER)}\n${admin}\n${expect(`${notices("card_like")} = 1`, "your own heart sends nothing")}`, "own heart");

    // Unlike, then like again. And again after the fan deletes the notice they sent.
    db.run(
      `${unheart(FAN)}
${heart(FAN)}
${admin}
${expect(`${notices("card_like")} = 1`, "unlike then like sends nothing new")}
${unheart(FAN)}
${as(FAN)}
delete from public.notifications where actor_id = '${FAN}';
${admin}
${expect(`${notices("card_like")} = 0`, "the fan may delete a notice they sent (existing rule)")}
${heart(FAN)}
${admin}
${expect(`${notices("card_like")} = 0`, "and a relike after that still sends nothing")}`,
      "relike",
    );

    // The same fan on another card, and another person on the same card, each get their one.
    db.run(
      `${heart(FAN, CARD_2)}
${heart(OTHER)}
${admin}
${expect(`${notices("card_like", `actor_id = '${FAN}' and metadata ->> 'card_id' = '${CARD_2}'`)} = 1`, "one per card")}
${expect(`${notices("card_like", `actor_id = '${OTHER}' and metadata ->> 'card_id' = '${CARD}'`)} = 1`, "one per person")}`,
      "per person per card",
    );

    // Blocks, either way round: nothing is written.
    db.run(
      `${heart(BLOCKED)}
${heart(BLOCKER)}
${admin}
${expect(`${notices("card_like", `actor_id in ('${BLOCKED}', '${BLOCKER}')`)} = 0`, "a block in either direction sends nothing")}`,
      "blocked",
    );

    // A mute: the owner never reads it. An unmuted fan's notice shows.
    db.run(
      `${heart(MUTED)}
${as(OWNER)}
${expect(`(select count(*) from public.notifications where actor_id = '${MUTED}') = 0`, "the owner never sees a muted person's notice")}
${expect(`(select count(*) from public.notifications where actor_id = '${OTHER}') = 1`, "but does see everyone else's")}
update public.notifications set read = true where actor_id = '${OTHER}';
${admin}
${expect(`(select read from public.notifications where actor_id = '${OTHER}')`, "and can mark it read")}`,
      "muted",
    );

    // Nobody can read or clear the once-only list.
    assert.throws(() => db.run(`${as(FAN)}\ndelete from private.card_like_notices;`, "clear the list"), /permission denied/);
  });

  it("tells the owner about someone else's comment, and forgets it when the comment is deleted", async () => {
    const db = await startPostgres("card-notices-comments-");
    stops.push(db.stop);
    db.run(baseSql + cardSocialSql, "setup");
    db.run(inOneTransaction(MIGRATION), "migration");

    const long = "x".repeat(120);
    db.run(
      `${comment(FAN, id(60), "  Clean card, love the centering  ")}
${admin}
${expect(`${notices("card_comment")} = 1`, "one notice for the comment")}
${expect(`${notices("card_comment", `recipient_id = '${OWNER}' and actor_id = '${FAN}'`)} = 1`, "to the owner, from the writer")}
${expect(`(select href from public.notifications where kind = 'card_comment') = '/catalog?card=${CARD}&comment=${id(60)}'`, "it links to that comment")}
${expect(`(select metadata from public.notifications where kind = 'card_comment') = '{"card_id":"${CARD}","comment_id":"${id(60)}"}'::jsonb`, "and carries both ids")}
${expect(`(select preview from public.notifications where kind = 'card_comment') = 'Clean card, love the centering'`, "with the comment as its preview")}
${comment(FAN, id(61), long)}
${admin}
${expect(`${notices("card_comment")} = 2`, "a second comment is a second notice")}
${expect(`(select preview like repeat('x', 77) || '_%' and preview not like repeat('x', 78) || '%' from public.notifications where metadata ->> 'comment_id' = '${id(61)}')`, "a long comment is cut to 77 characters and an ellipsis")}`,
      "comments",
    );

    db.run(
      `${comment(OWNER, id(62), "Thanks")}
${comment(BLOCKED, id(63), "Blocked")}
${comment(BLOCKER, id(64), "Blocker")}
${admin}
${expect(`${notices("card_comment")} = 2`, "your own comment and blocked people send nothing")}
${comment(MUTED, id(65), "Muted")}
${as(OWNER)}
${expect(`(select count(*) from public.notifications where kind = 'card_comment') = 2`, "the owner never sees a muted person's comment notice")}`,
      "own, blocked, muted",
    );

    // Deleting a comment takes its notice with it, and only its own.
    db.run(
      `${as(FAN)}
delete from public.card_comments where id = '${id(60)}';
${admin}
${expect(`${notices("card_comment", `metadata ->> 'comment_id' = '${id(60)}'`)} = 0`, "the deleted comment's notice is gone")}
${expect(`${notices("card_comment", `metadata ->> 'comment_id' = '${id(61)}'`)} = 1`, "the other comment's notice stays")}`,
      "delete",
    );
  });

  it("keeps control, bidi and zero-width characters out of a comment's preview", async () => {
    const db = await startPostgres("card-notices-preview-");
    stops.push(db.stop);
    // The characters below need a UTF8 database, like production. The test cluster's default may not be.
    db.run(`create database notices_utf8 encoding 'UTF8' template template0;`, "utf8 database");
    const utf8 = (sql: string) => `\\connect notices_utf8\n${sql}`;
    db.run(utf8(baseSql + cardSocialSql), "setup");
    db.run(utf8(inOneTransaction(MIGRATION)), "migration");

    const previewOf = (commentId: string) => `(select preview from public.notifications where metadata ->> 'comment_id' = '${commentId}')`;
    const insert = (commentId: string, body: string) =>
      `${as(FAN)}\ninsert into public.card_comments (id, card_id, user_id, body) values ('${commentId}', '${CARD}', '${FAN}', ${body});`;
    db.run(
      utf8(`${insert(id(60), `E'  Nice\\u0007 \\u202Ecard\\u200B pull  '`)}
${admin}
${expect(`${previewOf(id(60))} = 'Nice card pull'`, "a bell, a right-to-left override and a zero-width space are gone, and the ends are trimmed")}
${expect(`(select body from public.card_comments where id = '${id(60)}') = E'  Nice\\u0007 \\u202Ecard\\u200B pull  '`, "the comment itself is saved as written")}
${insert(id(61), `E'\\u202E\\u200B\\u0001\\uFEFF'`)}
${admin}
${expect(`${previewOf(id(61))} is null`, "a comment of only hidden characters has no preview")}
${expect(`${notices("card_comment")} = 2`, "and its notice is still written")}
${insert(id(62), `repeat(E'x\\u200B', 120)`)}
${admin}
${expect(`${previewOf(id(62))} = repeat('x', 77) || '…'`, "the 80-character cut counts what is left after cleaning")}
${insert(id(63), `'Plain words, émoji-less ünïcode stays'`)}
${admin}
${expect(`${previewOf(id(63))} = 'Plain words, émoji-less ünïcode stays'`, "ordinary text is untouched")}`),
      "previews",
    );
  });

  it("never stops a heart or a comment from saving, and undoes cleanly", async () => {
    const db = await startPostgres("card-notices-undo-");
    stops.push(db.stop);
    db.run(baseSql + cardSocialSql, "setup");
    db.run(`create table private.before as select ${kinds} as kinds;`, "remember the check");
    db.run(inOneTransaction(MIGRATION), "migration");

    // The notice can't be written (the owner has no profile row): the heart and comment still save.
    db.run(
      `insert into auth.users (id) values ('${id(9)}');
insert into public.cards (id, user_id) values ('${id(49)}', '${id(9)}');
${heart(FAN, id(49))}
${comment(FAN, id(69), "Nice", id(49))}
${admin}
${expect(`(select count(*) from public.card_likes where card_id = '${id(49)}') = 1`, "the heart saved")}
${expect(`(select count(*) from public.card_comments where card_id = '${id(49)}') = 1`, "the comment saved")}
${expect(`(select count(*) from public.notifications) = 0`, "with no notice")}`,
      "notice fails quietly",
    );

    db.run(`${heart(FAN)}\n${comment(FAN, id(60), "Clean")}`, "a heart and a comment");

    // The undo: refused while card notices exist, then everything goes back.
    assert.throws(() => db.run(inOneTransaction(UNDO), "undo with notices"), /Undo refused: card notifications still exist/);
    db.run(expect(`${kinds} like '%card_like%'`, "a refused undo changes nothing"), "still applied");
    db.run(`delete from public.notifications where kind in ('card_like', 'card_comment');`, "the reviewer deletes the notices");
    db.run(inOneTransaction(UNDO), "undo");
    db.run(inOneTransaction(UNDO), "undo again");
    db.run(
      `${expect(`(select kinds from private.before) = ${kinds}`, "notifications_kind is the earlier list again")}
${expect(`to_regclass('private.card_like_notices') is null`, "the once-only list is gone")}
${expect(`(select count(*) from pg_trigger where tgrelid in ('public.card_likes'::regclass, 'public.card_comments'::regclass) and not tgisinternal) = 0`, "the triggers are gone")}
${expect(`(select count(*) from public.card_likes) = 2 and (select count(*) from public.card_comments) = 2`, "hearts and comments are untouched")}
${heart(OTHER)}
${admin}
${expect(`(select count(*) from public.notifications) = 0`, "hearts are quiet again")}`,
      "after undo",
    );

    // And it goes back on.
    db.run(inOneTransaction(MIGRATION), "migration after undo");
    db.run(`${heart(OTHER, CARD_2)}\n${admin}\n${expect(`${notices("card_like")} = 1`, "a heart notifies again")}`, "after re-applying");
  });
});
