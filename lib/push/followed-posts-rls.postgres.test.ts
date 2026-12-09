import { join } from "node:path";
import { after, describe, it } from "node:test";
import { startPostgres } from "@/lib/test/postgres";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const post = (n: number) => `aaaaaaaa-aaaa-4aaa-8aaa-00000000000${n}`;

const setupSql = `
create schema if not exists auth;
create or replace function auth.uid() returns uuid
language sql stable
as $$ select nullif(current_setting('app.user_id', true), '')::uuid $$;

create role anon nologin;
create role authenticated nologin;
-- As on Supabase: the service role bypasses RLS.
create role service_role nologin bypassrls;
grant usage on schema public to anon, authenticated, service_role;
grant usage on schema auth to anon, authenticated, service_role;

create table public.profiles (
  id uuid primary key,
  username text not null
);
create table public.notification_prefs (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  push_like boolean not null default true
);
insert into public.profiles (id, username) values ('${A}', 'alpha'), ('${B}', 'bravo');
-- A row saved before the new column exists.
insert into public.notification_prefs (user_id, push_like) values ('${A}', false);
`;

const checksSql = `
do $$
begin
  if (select push_followed_post from public.notification_prefs where user_id = '${A}') is not true then
    raise exception 'an existing prefs row did not default to on';
  end if;
end
$$;

set role service_role;
insert into public.followed_post_push_log (recipient_id, author_id, post_id, sent_on, day_slot)
values
  ('${A}', '${B}', '${post(1)}', '2026-12-09', 1),
  ('${A}', '${B}', '${post(2)}', '2026-12-09', 2),
  ('${A}', '${B}', '${post(3)}', '2026-12-09', 3);

do $$
begin
  begin
    insert into public.followed_post_push_log (recipient_id, author_id, post_id, sent_on, day_slot)
    values ('${A}', '${B}', '${post(1)}', '2026-12-10', 1);
    raise exception 'one post alerted the same follower twice';
  exception
    when unique_violation then null;
  end;
  begin
    insert into public.followed_post_push_log (recipient_id, author_id, post_id, sent_on, day_slot)
    values ('${A}', '${B}', '${post(4)}', '2026-12-09', 3);
    raise exception 'a day slot was taken twice';
  exception
    when unique_violation then null;
  end;
  begin
    insert into public.followed_post_push_log (recipient_id, author_id, post_id, sent_on, day_slot)
    values ('${A}', '${B}', '${post(4)}', '2026-12-09', 4);
    raise exception 'a fourth alert was recorded on one day';
  exception
    when check_violation then null;
  end;
  -- The next day starts again at slot 1.
  insert into public.followed_post_push_log (recipient_id, author_id, post_id, sent_on, day_slot)
  values ('${A}', '${B}', '${post(4)}', '2026-12-10', 1);
end
$$;
reset role;

set role authenticated;
select set_config('app.user_id', '${A}', false);
do $$
begin
  begin
    perform 1 from public.followed_post_push_log;
    raise exception 'a client read the alert log';
  exception
    when insufficient_privilege then null;
  end;
  begin
    insert into public.followed_post_push_log (recipient_id, author_id, post_id, sent_on, day_slot)
    values ('${A}', '${B}', '${post(5)}', '2026-12-11', 1);
    raise exception 'a client wrote the alert log';
  exception
    when insufficient_privilege then null;
  end;
end
$$;
reset role;

delete from public.profiles where id = '${B}';
do $$
begin
  if exists (select 1 from public.followed_post_push_log) then
    raise exception 'account delete left alert log rows behind';
  end if;
end
$$;
`;

// The undo lines from the migration header.
const undoSql = `
drop table if exists public.followed_post_push_log;
alter table public.notification_prefs drop column if exists push_followed_post;
do $$
begin
  if to_regclass('public.followed_post_push_log') is not null then
    raise exception 'undo left the log table';
  end if;
  if (select push_like from public.notification_prefs where user_id = '${A}') is not false then
    raise exception 'undo changed an existing setting';
  end if;
end
$$;
`;

const MIGRATION = "supabase/migrations/20261209120000_followed_post_push.sql";

describe("followed post push migration", () => {
  const stops: Array<() => void> = [];
  after(() => stops.forEach((stop) => stop()));

  it(
    "defaults the switch on, caps a day at 3, never repeats a post, is server-only, and can be undone",
    { timeout: 120_000 },
    async () => {
      const db = await startPostgres("pgfollowed-");
      stops.push(db.stop);
      db.run(setupSql, "setup");
      db.runFile(join(process.cwd(), MIGRATION), "followed post migration");
      db.runFile(join(process.cwd(), MIGRATION), "followed post migration, run twice");
      db.run(checksSql, "checks");
      db.run(undoSql, "undo");
    },
  );
});
