import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import { startPostgres } from "@/lib/test/postgres";

/**
 * The unapplied photo-memory migration, on a throwaway local Postgres. Never the live database.
 * Records are capped, the old fingerprint match still works, and a browser role cannot read them.
 */

const MIGRATION = "supabase/migrations/20261215120000_scan_feedback.sql";
const PHOTO = "supabase/migrations/20261216143000_scan_feedback_photo_memory.sql";

const setupSql = `
create schema if not exists auth;
create table auth.users (id uuid primary key);
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to public, anon, authenticated, service_role;
`;

const ADA = "11111111-1111-1111-1111-111111111111";
const FEATURES = `decode(repeat('00', 462), 'hex')`;
const COLOR = `decode(repeat('11', 768), 'hex')`;

const behaviorSql = `
insert into auth.users (id) values ('${ADA}');

-- The old fingerprint match still answers, and a row with no record is not in the new list.
set role service_role;
insert into public.scan_feedback (user_id, image_hash, player_name, sport, year_label, set_brand, card_number, source)
values ('${ADA}', 255, 'Joel Embiid', 'Basketball', '2019-20', 'Panini Prizm', '15', 'ocr');

do $$
declare
  m record;
begin
  select * into m from public.match_scan_feedback(255, 6);
  if m.player_name <> 'Joel Embiid' then raise exception 'fingerprint match broke: %', m.player_name; end if;
  if exists (select 1 from public.list_scan_photo_memory('', 80)) then
    raise exception 'a row with no record was listed';
  end if;
end
$$;

-- Four records of one card: the oldest record is cleared, the row stays.
insert into public.scan_feedback (user_id, image_hash, player_name, sport, year_label, set_brand, card_number, parallel, source, photo_features, photo_color, feature_version, created_at)
values
  ('${ADA}', 1, 'Joel Embiid', 'Basketball', '2019-20', 'Panini Prizm', '15', 'Silver', 'ocr', ${FEATURES}, ${COLOR}, 1, '2026-01-01'),
  ('${ADA}', 2, 'Joel Embiid', 'Basketball', '2019-20', 'Panini Prizm', '15', 'Silver', 'ocr', ${FEATURES}, ${COLOR}, 1, '2026-01-02'),
  ('${ADA}', 3, 'Joel Embiid', 'Basketball', '2019-20', 'Panini Prizm', '15', 'Silver', 'ocr', ${FEATURES}, ${COLOR}, 1, '2026-01-03'),
  ('${ADA}', 4, 'Joel Embiid', 'Basketball', '2019-20', 'Panini Prizm', '15', 'Silver', 'ocr', ${FEATURES}, ${COLOR}, 1, '2026-01-04');

-- A different parallel keeps its own record.
insert into public.scan_feedback (user_id, image_hash, player_name, sport, year_label, set_brand, card_number, parallel, source, photo_features, photo_color, feature_version, created_at)
values ('${ADA}', 5, 'Joel Embiid', 'Basketball', '2019-20', 'Panini Prizm', '15', 'Base', 'ocr', ${FEATURES}, ${COLOR}, 1, '2026-01-05');

do $$
declare
  n int;
  cleared int;
begin
  select count(*) into n from public.scan_feedback
  where player_name = 'Joel Embiid' and parallel = 'Silver' and photo_features is not null;
  if n <> 3 then raise exception 'silver kept % records', n; end if;
  select count(*) into cleared from public.scan_feedback
  where image_hash = 1 and player_name = 'Joel Embiid' and photo_features is null and photo_color is null and feature_version is null;
  if cleared <> 1 then raise exception 'the oldest silver row was removed or kept its record'; end if;
  if (select count(*) from public.scan_feedback where parallel = 'Base' and photo_features is not null) <> 1 then
    raise exception 'the other parallel lost its record';
  end if;
  if (select count(*) from public.list_scan_photo_memory('Joel Embiid', 80)) <> 4 then
    raise exception 'player list was not the four records still held';
  end if;
  if (select count(*) from public.list_scan_photo_memory('Tyrese Maxey', 80)) <> 0 then
    raise exception 'another player saw these records';
  end if;
  if (select count(*) from public.list_scan_photo_memory('', 2)) <> 2 then
    raise exception 'an empty player did not return the newest rows';
  end if;
  if (select octet_length(photo_color) from public.list_scan_photo_memory('', 1)) <> 768 then
    raise exception 'color grid was the wrong size';
  end if;
end
$$;

-- The list does not return a user id.
do $$
declare
  names text;
begin
  select array_to_string(proargnames, ',') into names
  from pg_proc where oid = 'public.list_scan_photo_memory(text, int)'::regprocedure;
  if names <> 'p_player,p_limit,player_name,sport,year_label,set_brand,card_number,parallel,feature_version,photo_features,photo_color' then
    raise exception 'list_scan_photo_memory returns other columns: %', names;
  end if;
  if names like '%user_id%' then raise exception 'the list returns a user id'; end if;
end
$$;

-- A record that is the wrong shape is refused. The fingerprint row above is the shape with all three null.
do $$
begin
  begin
    insert into public.scan_feedback (user_id, image_hash, player_name, year_label, set_brand, source, feature_version)
    values ('${ADA}', 9, 'Joel Embiid', '2019-20', 'Panini Prizm', 'ocr', 1);
    raise exception 'a version without bytes was saved';
  exception when check_violation then null;
  end;
end
$$;

reset role;

-- A browser role cannot read the table or call the list.
do $$
declare
  r text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    execute format('set role %I', r);
    begin
      perform 1 from public.scan_feedback;
      raise exception '% read scan_feedback', r;
    exception when insufficient_privilege then null;
    end;
    begin
      perform * from public.list_scan_photo_memory('', 10);
      raise exception '% called list_scan_photo_memory', r;
    exception when insufficient_privilege then null;
    end;
  end loop;
end
$$;
reset role;
`;

const inOneTransaction = (file: string) => `begin;\n\\i ${join(process.cwd(), file)}\ncommit;\n`;

describe("photo memory migration (postgres)", () => {
  const stops: Array<() => void> = [];
  after(() => stops.forEach((stop) => stop()));

  it("is unapplied, sets the lock timeout, and does not open its own transaction", () => {
    const sql = readFileSync(join(process.cwd(), PHOTO), "utf8");
    const first = sql.split("\n", 1)[0];
    if (first !== "-- NOT APPLIED. Needs review before running.") throw new Error(`header: ${first}`);
    if (!sql.includes("UNAPPLIED")) throw new Error("missing UNAPPLIED");
    if (!sql.includes("Do not `supabase db push` this")) throw new Error("missing the push warning");
    if (/^\s*(begin|commit|start transaction|rollback)\s*;/im.test(sql)) throw new Error("the file opens its own transaction");
    if (!/^set local lock_timeout = '5s';$/m.test(sql)) throw new Error("missing lock_timeout");
  });

  it("adds nullable records, keeps the fingerprint match, and caps records without deleting the card", { timeout: 120_000 }, async () => {
    const db = await startPostgres("pgphotomemory-");
    stops.push(db.stop);
    db.run(setupSql, "setup");
    db.run(inOneTransaction(MIGRATION), "scan feedback migration");
    db.run(inOneTransaction(PHOTO), "photo memory migration");
    db.run(behaviorSql, "behavior");
  });

  it("runs twice without error", { timeout: 120_000 }, async () => {
    const db = await startPostgres("pgphotomemory2-");
    stops.push(db.stop);
    db.run(setupSql, "setup");
    db.run(inOneTransaction(MIGRATION), "scan feedback migration");
    db.run(inOneTransaction(PHOTO), "photo memory migration");
    db.run(inOneTransaction(PHOTO), "photo memory migration again");
  });
});
