import { join } from "node:path";
import { after, describe, it } from "node:test";
import { startPostgres } from "@/lib/test/postgres";

const setupSql = `
create schema if not exists auth;
create or replace function auth.uid() returns uuid
language sql stable
as $$ select nullif(current_setting('app.user_id', true), '')::uuid $$;

create role anon nologin;
create role authenticated nologin;

create table public.profiles (
  id uuid primary key,
  username text not null,
  display_name text not null default 'n',
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
create policy "Profiles are public" on public.profiles for select using (true);
create policy "Users update own profile" on public.profiles for update using (auth.uid() = id);
grant usage on schema public to anon, authenticated;
grant select on public.profiles to anon, authenticated;
grant update on public.profiles to authenticated;
`;

const OWNER = "11111111-1111-1111-1111-111111111111";
const OTHER = "22222222-2222-2222-2222-222222222222";

const seedSql = `
insert into public.profiles (id, username) values ('${OWNER}', 'owner'), ('${OTHER}', 'other');
insert into public.user_badges (user_id, category, tier) values ('${OWNER}', 'collector', 'bronze');
`;

/** Before the migration the old check refuses both new categories. */
const beforeSql = `
do $$
begin
  begin
    insert into public.user_badges (user_id, category, tier) values ('${OWNER}', 'recruiter', 'bronze');
    raise exception 'recruiter stored before the migration';
  exception
    when check_violation then null;
  end;
  begin
    insert into public.user_badges (user_id, category, tier) values ('${OWNER}', 'founding-collector', 'legendary');
    raise exception 'founding-collector stored before the migration';
  exception
    when check_violation then null;
  end;
end
$$;
`;

const afterSql = `
insert into public.user_badges (user_id, category, tier) values
  ('${OWNER}', 'founding-collector', 'legendary'),
  ('${OWNER}', 'recruiter', 'bronze'),
  ('${OWNER}', 'recruiter', 'gold'),
  ('${OWNER}', 'recruiter', 'legendary');

do $$
begin
  if (select count(*) from public.user_badges where user_id = '${OWNER}') <> 5 then
    raise exception 'the earlier badge was lost or a new one was not stored';
  end if;

  begin
    insert into public.user_badges (user_id, category, tier) values ('${OWNER}', 'founder', 'gold');
    raise exception 'an unknown category was stored';
  exception
    when check_violation then null;
  end;

  begin
    insert into public.user_badges (user_id, category, tier) values ('${OWNER}', 'recruiter', 'purple');
    raise exception 'an unknown tier was stored';
  exception
    when check_violation then null;
  end;

  begin
    insert into public.user_badges (user_id, category, tier) values ('${OWNER}', 'recruiter', 'bronze');
    raise exception 'the same badge was stored twice';
  exception
    when unique_violation then null;
  end;

  if (select count(*) from pg_policies where schemaname = 'public' and tablename = 'user_badges') <> 2 then
    raise exception 'user_badges policies changed';
  end if;
  if has_table_privilege('authenticated', 'public.user_badges', 'insert')
     or has_table_privilege('authenticated', 'public.user_badges', 'delete')
     or has_table_privilege('anon', 'public.user_badges', 'insert') then
    raise exception 'a client can now write badges';
  end if;
end
$$;

set role authenticated;
select set_config('app.user_id', '${OTHER}', false);

do $$
begin
  if (select count(*) from public.user_badges where user_id = '${OWNER}' and category = 'founding-collector') <> 1 then
    raise exception 'a shown founding badge is not readable by another user';
  end if;
  begin
    insert into public.user_badges (user_id, category, tier) values ('${OTHER}', 'founding-collector', 'legendary');
    raise exception 'a client gave itself the founding badge';
  exception
    when insufficient_privilege then null;
  end;
  begin
    insert into public.user_badges (user_id, category, tier) values ('${OTHER}', 'recruiter', 'legendary');
    raise exception 'a client gave itself a recruiter badge';
  exception
    when insufficient_privilege then null;
  end;
end
$$;

select set_config('app.user_id', '${OWNER}', false);

do $$
begin
  update public.profiles set pinned_badges = '{founding-collector:legendary,recruiter:gold}' where id = '${OWNER}';
  if (select cardinality(pinned_badges) from public.profiles where id = '${OWNER}') <> 2 then
    raise exception 'an earned founding or recruiter pin was not saved';
  end if;
end
$$;

select set_config('app.user_id', '${OTHER}', false);

do $$
begin
  begin
    update public.profiles set pinned_badges = '{founding-collector:legendary}' where id = '${OTHER}';
    raise exception 'an unearned founding pin was saved';
  exception
    when insufficient_privilege then null;
  end;
end
$$;

reset role;
`;

const BADGES = "supabase/migrations/20261028200000_achievements_badges.sql";
const MIGRATION = "supabase/migrations/20261201130000_founding_recruiter_badges.sql";

describe("founding collector and recruiter badges migration", () => {
  const stops: Array<() => void> = [];
  after(() => stops.forEach((stop) => stop()));

  it("lets the server store the two new categories and nothing else changes", { timeout: 120_000 }, async () => {
    const db = await startPostgres("pgfounding-");
    stops.push(db.stop);
    db.run(setupSql, "setup");
    db.runFile(join(process.cwd(), BADGES), "badges migration");
    db.run(seedSql, "seed");
    db.run(beforeSql, "before");
    db.runFile(join(process.cwd(), MIGRATION), "migration");
    db.run(afterSql, "after");
    // Running it again is a no-op.
    db.runFile(join(process.cwd(), MIGRATION), "migration again");
  });
});
