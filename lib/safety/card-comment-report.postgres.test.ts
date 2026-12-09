import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import { startPostgres } from "@/lib/test/postgres";

const MIGRATION = "supabase/migrations/20261209130000_report_card_comments.sql";
const UNDO = "supabase/undo/20261209130000_report_card_comments_undo.sql";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

// Made-up collectors. Nobody here is a real account.
const REPORTER = id(1);
const WRITER = id(2); // wrote the comment
const OWNER = id(3); // owns the card
const OTHER = id(4); // a second reporter
const CARD = id(40);
const COMMENT = id(60);
const POST = id(70);
const VOUCH = id(80);

/** private.set_report_target as 20261127200000_vouches.sql leaves it: what this migration starts from. */
const VOUCHES_FN = /create or replace function private\.set_report_target\(\)[\s\S]*?\$function\$;/.exec(
  readFileSync(join(process.cwd(), "supabase/migrations/20261127200000_vouches.sql"), "utf8"),
)![0];

/** reports and the tables its trigger reads, as production has them where this migration touches them. */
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
create table public.posts (id uuid primary key default gen_random_uuid(), user_id uuid not null, content text not null default '');
create table public.comments (id uuid primary key default gen_random_uuid(), post_id uuid, user_id uuid not null, body text not null default '');
create table public.messages (id uuid primary key default gen_random_uuid(), sender_id uuid not null);
create table public.cards (id uuid primary key, user_id uuid not null);

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  target_type text not null constraint reports_target_type_check check (target_type in ('post', 'reply', 'user', 'vouch', 'vouch_reply')),
  target_id text not null,
  reported_user_id uuid not null references auth.users (id) on delete cascade,
  reason text not null,
  details text,
  status text not null default 'open',
  created_at timestamptz not null default now(),
  unique (reporter_id, target_type, target_id)
);
alter table public.reports enable row level security;
create policy "Insert own reports" on public.reports for insert with check (auth.uid() = reporter_id);
create policy "Read own reports" on public.reports for select using (auth.uid() = reporter_id);
grant select, insert on public.reports to authenticated;

${VOUCHES_FN}
create trigger set_report_target before insert on public.reports
  for each row execute function private.set_report_target();

insert into auth.users (id) values ('${REPORTER}'), ('${WRITER}'), ('${OWNER}'), ('${OTHER}');
insert into public.posts (id, user_id, content) values ('${POST}', '${WRITER}', 'A post');
insert into public.cards (id, user_id) values ('${CARD}', '${OWNER}');
`;

const vouchesSql = `
create table public.vouches (id uuid primary key, voucher_id uuid not null, subject_id uuid not null, reply text);
insert into public.vouches (id, voucher_id, subject_id) values ('${VOUCH}', '${WRITER}', '${OWNER}');
`;

const cardCommentsSql = `
create table public.card_comments (
  id uuid primary key default gen_random_uuid(),
  card_id uuid not null references public.cards (id) on delete cascade,
  user_id uuid not null,
  body text not null,
  created_at timestamptz not null default now()
);
insert into public.card_comments (id, card_id, user_id, body) values ('${COMMENT}', '${CARD}', '${WRITER}', 'Nobody wants this junk card.');
`;

const quoted = (text: string) => text.replace(/'/g, "''");
const expect = (condition: string, why: string) => `
do $$
begin
  if not (${condition}) then raise exception 'FAILED: ${quoted(why)}'; end if;
end
$$;`;
const as = (user: string) => `reset role; set role authenticated; select set_config('app.user_id', '${user}', false);`;
const owner = `reset role; select set_config('app.user_id', '', false);`;
const reportComment = (reporter: string, target = COMMENT, claimed = OWNER, reason = "spam") =>
  `insert into public.reports (reporter_id, target_type, target_id, reported_user_id, reason) values ('${reporter}', 'card_comment', '${target}', '${claimed}', '${reason}');`;

/** The files have no begin/commit: apply_migration wraps each in one transaction, so the tests do too. */
const inOneTransaction = (file: string) => `begin;\n\\i ${join(process.cwd(), file)}\ncommit;\n`;
const constraintDef = `(select pg_get_constraintdef(c.oid) from pg_constraint c where c.conrelid = 'public.reports'::regclass and c.conname = 'reports_target_type_check')`;
const reportFn = `(select pg_get_functiondef('private.set_report_target()'::regprocedure))`;

describe("card comment reports migration (postgres)", () => {
  const stops: (() => void)[] = [];
  after(() => {
    for (const stop of stops) stop();
  });

  it("refuses to run without the vouches table or without card comments, changing nothing", async () => {
    const db = await startPostgres("card-comment-report-guard-");
    stops.push(db.stop);
    db.run(baseSql, "setup");
    assert.throws(() => db.run(inOneTransaction(MIGRATION), "no vouches"), /Refused: public\.vouches is missing/);
    db.run(vouchesSql, "vouches");
    assert.throws(() => db.run(inOneTransaction(MIGRATION), "no card comments"), /Refused: public\.card_comments is missing/);
    db.run(expect(`${constraintDef} not like '%card_comment%'`, "the check is untouched"), "untouched");
  });

  it("takes a card comment report, about its real writer, once per person, and undoes cleanly", async () => {
    const db = await startPostgres("card-comment-report-");
    stops.push(db.stop);
    db.run(baseSql + vouchesSql + cardCommentsSql, "setup");
    db.run(`create table private.before as select ${constraintDef} as targets, ${reportFn} as fn;`, "remember the check and the function");

    // Before the migration: the database refuses the type (the app says "not switched on yet").
    assert.throws(() => db.run(`${as(REPORTER)}\n${reportComment(REPORTER)}`, "before"), /Unknown report target type card_comment/);

    db.run(inOneTransaction(MIGRATION), "migration");
    db.run(inOneTransaction(MIGRATION), "migration again");

    db.run(
      `${as(REPORTER)}
${reportComment(REPORTER)}
${owner}
${expect(`(select count(*) from public.reports where target_type = 'card_comment') = 1`, "the report is saved")}
${expect(`(select reported_user_id from public.reports where target_type = 'card_comment') = '${WRITER}'`, "it is about the comment's writer, whatever the client sent")}
${as(OTHER)}
${reportComment(OTHER)}
${expect(`(select count(*) from public.reports) = 1`, "a reporter reads only their own report")}
-- Every older target still reports as before.
insert into public.reports (reporter_id, target_type, target_id, reported_user_id, reason) values ('${OTHER}', 'post', '${POST}', '${OTHER}', 'spam');
insert into public.reports (reporter_id, target_type, target_id, reported_user_id, reason) values ('${OTHER}', 'user', '${WRITER}', '${OTHER}', 'spam');
insert into public.reports (reporter_id, target_type, target_id, reported_user_id, reason) values ('${OTHER}', 'vouch', '${VOUCH}', '${OTHER}', 'spam');
${owner}
${expect(`(select count(*) from public.reports where reported_user_id = '${WRITER}') = 5`, "posts, users and vouches still land on the right account")}`,
      "reports",
    );

    // The same person reporting the same comment again: the unique key answers 23505, which the app treats as sent.
    assert.throws(() => db.run(`${as(REPORTER)}\n${reportComment(REPORTER, COMMENT, OWNER, "harassment")}`, "duplicate"), /duplicate key value violates unique constraint/);
    // A comment that isn't there, an id that isn't one, and someone else's name on the report.
    assert.throws(() => db.run(`${as(REPORTER)}\n${reportComment(REPORTER, id(999))}`, "gone"), /Report target not found/);
    assert.throws(() => db.run(`${as(REPORTER)}\n${reportComment(REPORTER, "not-a-uuid")}`, "bad id"), /Report target not found/);
    assert.throws(() => db.run(`${as(REPORTER)}\n${reportComment(OTHER, COMMENT)}`, "as someone else"), /row-level security/);
    assert.throws(
      () => db.run(`${as(REPORTER)}\ninsert into public.reports (reporter_id, target_type, target_id, reported_user_id, reason) values ('${REPORTER}', 'message', '${id(5)}', '${REPORTER}', 'spam');`, "message"),
      /Report target not found|reports_target_type_check/,
    );
    db.run(expect(`(select count(*) from public.reports where target_type = 'card_comment') = 2`, "still one row per reporter"), "count");

    // The undo: refused while card comment reports exist, then the check and the function go back.
    assert.throws(() => db.run(inOneTransaction(UNDO), "undo with reports"), /Undo refused: reports about card comments still exist/);
    db.run(expect(`${constraintDef} like '%card_comment%'`, "a refused undo changes nothing"), "still applied");
    db.run(`delete from public.reports where target_type = 'card_comment';`, "the reviewer deletes the reports");
    db.run(inOneTransaction(UNDO), "undo");
    db.run(inOneTransaction(UNDO), "undo again");
    db.run(
      `${expect(`(select targets from private.before) = ${constraintDef}`, "reports_target_type_check is the earlier list again")}
${expect(`(select fn from private.before) = ${reportFn}`, "private.set_report_target is the earlier body again")}
${expect(`(select count(*) from public.reports) = 3`, "the other reports are untouched")}
${expect(`(select count(*) from public.card_comments) = 1`, "and so is the comment")}`,
      "after undo",
    );
    assert.throws(() => db.run(`${as(REPORTER)}\n${reportComment(REPORTER)}`, "after undo"), /Unknown report target type card_comment/);

    // And it goes back on.
    db.run(inOneTransaction(MIGRATION), "migration after undo");
    db.run(`${as(REPORTER)}\n${reportComment(REPORTER)}`, "report after re-applying");
  });
});
