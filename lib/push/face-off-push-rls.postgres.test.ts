import assert from "node:assert/strict";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import { startPostgres } from "@/lib/test/postgres";

const path = (file: string) => join(process.cwd(), "supabase", file);
const OLD = path("migrations/20261201120000_weekly_recap_card_moved_push.sql");
const NEW = path("migrations/20261224120000_face_off_push.sql");
const UNDO = path("undo/20261224120000_face_off_push_undo.sql");
const ME = "00000000-0000-4000-8000-000000000001";

const baseSql = `
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
grant usage on schema public to anon, authenticated, service_role;
create table public.profiles (id uuid primary key);
create table public.notification_prefs (user_id uuid primary key references public.profiles (id));
grant select on public.notification_prefs to service_role;
insert into public.profiles values ('${ME}');
insert into public.notification_prefs values ('${ME}');
`;

describe("face_off_push migration", async () => {
  const pg = await startPostgres("face-off-push-");
  after(pg.stop);
  pg.run(baseSql, "base");
  pg.run(`\\i ${OLD}`, "older push migration");
  const apply = (file: string) => pg.run(`begin;\n\\i ${file}\ncommit;`, file);
  const claim = (kind: string, day = "2026-12-23") => `set role service_role;\ninsert into public.value_push_log (user_id, kind, sent_on) values ('${ME}', '${kind}', '${day}');`;

  it("refuses the new kind until it runs, and runs twice", () => {
    assert.throws(() => pg.run(claim("face_off"), "early"), /value_push_log_kind/);
    pg.run(claim("card_moved", "2026-12-20"), "an older row");
    apply(NEW);
    apply(NEW);
  });

  it("takes one per account per day, beside the other kinds, and nothing unknown", () => {
    pg.run(claim("face_off"), "first");
    assert.throws(() => pg.run(claim("face_off"), "second"), /value_push_log_once/);
    pg.run(claim("face_off", "2026-12-24"), "next day");
    pg.run(claim("weekly_recap"), "recap the same day");
    assert.throws(() => pg.run(claim("anything"), "unknown"), /value_push_log_kind/);
  });

  it("turns the switch on for everyone, and no browser role gains the log", () => {
    pg.run(`do $t$ begin if not (select push_face_off from public.notification_prefs) then raise exception 'off'; end if; end $t$;`, "on by default");
    for (const role of ["anon", "authenticated"]) assert.throws(() => pg.run(`set role ${role};\nselect * from public.value_push_log;`, role), /permission denied/);
  });

  it("undo puts both back and keeps the older rows", () => {
    apply(UNDO);
    assert.throws(() => pg.run(claim("face_off", "2026-12-25"), "after undo"), /value_push_log_kind/);
    pg.run(
      `do $t$ begin
  if (select count(*) from public.value_push_log) <> 2 then raise exception 'rows'; end if;
  if exists (select 1 from information_schema.columns where table_name = 'notification_prefs' and column_name = 'push_face_off') then raise exception 'column'; end if;
end $t$;`,
      "undone",
    );
  });
});
