import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import { startPostgres } from "@/lib/test/postgres";

/**
 * The learning loop's migration, on a throwaway local Postgres (never the live database): rows
 * are server-only, a photo is matched by how many bits its fingerprint differs, the month's
 * picture-match count can't pass its limit, and text fields stay trimmed, with no control,
 * invisible or direction-changing characters and no run of 7 digits.
 */

const setupSql = `
create schema if not exists auth;
create table auth.users (id uuid primary key);
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
grant usage on schema public to anon, authenticated, service_role;
-- Production grants every new sequence to the browser roles. The migration takes the id sequence back.
alter default privileges in schema public grant all on sequences to public, anon, authenticated, service_role;
`;

const ADA = "11111111-1111-1111-1111-111111111111";
const BEN = "22222222-2222-2222-2222-222222222222";
const CAL = "33333333-3333-3333-3333-333333333333";

/** 255 as the stored photo; 254 is 1 bit away; 65535 is 8 bits away; -1 is 56 bits away. */
const behaviorSql = `
insert into auth.users (id) values ('${ADA}'), ('${BEN}'), ('${CAL}');

-- The browser's roles can't read, write or call anything here.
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
      insert into public.scan_feedback (user_id, image_hash, player_name, year_label, set_brand, source)
      values ('${ADA}', 255, 'Joel Embiid', '2019-20', 'Panini Prizm', 'ocr');
      raise exception '% wrote scan_feedback', r;
    exception when insufficient_privilege then null;
    end;
    begin
      perform public.match_scan_feedback(255, 6);
      raise exception '% called match_scan_feedback', r;
    exception when insufficient_privilege then null;
    end;
    begin
      perform 1 from public.scan_cardsight_calls;
      raise exception '% read scan_cardsight_calls', r;
    exception when insufficient_privilege then null;
    end;
    begin
      perform public.count_cardsight_call(date '2026-12-01', 750);
      raise exception '% called count_cardsight_call', r;
    exception when insufficient_privilege then null;
    end;
    begin
      perform nextval('public.scan_feedback_id_seq');
      raise exception '% used the id sequence', r;
    exception when insufficient_privilege then null;
    end;
    reset role;
  end loop;
end
$$;

-- The id sequence is closed to browser roles, and still usable by the server role.
do $$
begin
  if has_sequence_privilege('anon', 'public.scan_feedback_id_seq', 'USAGE')
     or has_sequence_privilege('anon', 'public.scan_feedback_id_seq', 'SELECT')
     or has_sequence_privilege('anon', 'public.scan_feedback_id_seq', 'UPDATE')
     or has_sequence_privilege('authenticated', 'public.scan_feedback_id_seq', 'USAGE')
     or has_sequence_privilege('authenticated', 'public.scan_feedback_id_seq', 'SELECT')
     or has_sequence_privilege('authenticated', 'public.scan_feedback_id_seq', 'UPDATE') then
    raise exception 'a browser role can use the id sequence';
  end if;
  if not has_sequence_privilege('service_role', 'public.scan_feedback_id_seq', 'USAGE') then
    raise exception 'the server role cannot use the id sequence';
  end if;
end
$$;

do $$
begin
  if not (select relrowsecurity from pg_class where oid = 'public.scan_feedback'::regclass) then
    raise exception 'scan_feedback has no row level security';
  end if;
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'scan_feedback') then
    raise exception 'scan_feedback has a policy: rows are server-only';
  end if;
end
$$;

set role service_role;

-- Nothing saved yet: no match.
do $$
begin
  if exists (select 1 from public.match_scan_feedback(255, 6)) then
    raise exception 'matched with no rows';
  end if;
end
$$;

-- Ada confirms the card. Ben confirms another card for a photo 1 bit away.
insert into public.scan_feedback (user_id, image_hash, player_name, sport, year_label, set_brand, card_number, parallel, source, was_corrected, cardsight_confidence)
values
  ('${ADA}', 255, 'Joel Embiid', 'Basketball', '2019-20', 'Panini Prizm', '199', 'Silver', 'cardsight', false, 'High'),
  ('${BEN}', 254, 'Hakeem Olajuwon', 'Basketball', '1986-87', 'Fleer', '82', '', 'ocr', false, null);

-- One collector each: the newest wins a tie.
do $$
declare
  m record;
begin
  select * into m from public.match_scan_feedback(255, 6);
  if m.player_name <> 'Hakeem Olajuwon' then
    raise exception 'tie: expected the newest confirmation, got %', m.player_name;
  end if;
end
$$;

-- Cal confirms Embiid too, from a photo 8 bits away: too far to count at 6, close enough at 8.
insert into public.scan_feedback (user_id, image_hash, player_name, sport, year_label, set_brand, card_number, source)
values ('${CAL}', 65535, 'Joel Embiid', 'Basketball', '2019-20', 'Panini Prizm', '199', 'pick_list');

do $$
declare
  m record;
begin
  select * into m from public.match_scan_feedback(255, 6);
  if m.player_name <> 'Hakeem Olajuwon' then
    raise exception 'a photo 8 bits away counted at 6';
  end if;
  select * into m from public.match_scan_feedback(255, 8);
  if m.player_name <> 'Joel Embiid' or m.collectors <> 2 or m.card_number <> '199' or m.year_label <> '2019-20' or m.set_brand <> 'Panini Prizm' or m.sport <> 'Basketball' then
    raise exception 'expected the card two collectors confirmed, got % (%)', m.player_name, m.collectors;
  end if;
end
$$;

-- Ben corrects his, on a photo 1 bit away: Embiid now has two collectors within 6 bits and is preferred.
insert into public.scan_feedback (user_id, image_hash, player_name, sport, year_label, set_brand, card_number, source, was_corrected)
values ('${BEN}', 253, 'Joel Embiid', 'Basketball', '2019-20', 'Panini Prizm', '199', 'ocr', true);

do $$
declare
  m record;
begin
  select * into m from public.match_scan_feedback(255, 6);
  if m.player_name <> 'Joel Embiid' or m.collectors <> 2 then
    raise exception 'expected the card confirmed more than once, got % (%)', m.player_name, m.collectors;
  end if;
  -- A far photo matches nothing. The top bit set (a negative number) is handled like any other.
  if exists (select 1 from public.match_scan_feedback(-1, 6)) then
    raise exception 'a photo 56 bits away matched';
  end if;
  if exists (select 1 from public.match_scan_feedback(null, 6)) then
    raise exception 'a missing hash matched';
  end if;
end
$$;

-- Only the card's fields come back: no user, no row id, no hash, no parallel or grade of one copy.
do $$
declare
  cols text;
begin
  select string_agg(a.attname, ',' order by a.attnum) into cols
  from pg_attribute a
  where a.attrelid = (select typrelid from pg_type where oid = (select prorettype from pg_proc where oid = 'public.match_scan_feedback(bigint, int)'::regprocedure))
    and a.attnum > 0;
  if cols is not null then
    raise exception 'unexpected composite return: %', cols;
  end if;
  if (select array_to_string(proargnames, ',') from pg_proc where oid = 'public.match_scan_feedback(bigint, int)'::regprocedure)
     <> 'p_hash,p_max_distance,player_name,sport,year_label,set_brand,card_number,collectors,confirmations' then
    raise exception 'match_scan_feedback returns other columns';
  end if;
end
$$;

-- Bad rows are refused.
do $$
begin
  begin
    insert into public.scan_feedback (user_id, image_hash, player_name, year_label, set_brand, source) values ('${ADA}', 1, 'A', '2019-20', 'Set', 'guess');
    raise exception 'an unknown source was saved';
  exception when check_violation then null;
  end;
  begin
    insert into public.scan_feedback (user_id, image_hash, player_name, year_label, set_brand, source, cardsight_confidence) values ('${ADA}', 1, 'A', '2019-20', 'Set', 'ocr', 'Sure');
    raise exception 'an unknown confidence was saved';
  exception when check_violation then null;
  end;
  begin
    insert into public.scan_feedback (user_id, image_hash, player_name, year_label, set_brand, source) values ('${ADA}', 1, 'A', 'soon', 'Set', 'ocr');
    raise exception 'a bad year was saved';
  exception when check_violation then null;
  end;
  begin
    insert into public.scan_feedback (user_id, image_hash, player_name, year_label, set_brand, source) values ('${ADA}', 1, ' Joel Embiid', '2019-20', 'Panini Prizm', 'ocr');
    raise exception 'untrimmed text was saved';
  exception when check_violation then null;
  end;
  begin
    insert into public.scan_feedback (user_id, image_hash, player_name, year_label, set_brand, card_number, source) values ('${ADA}', 1, 'Joel Embiid', '2019-20', 'Panini Prizm', '1234567', 'ocr');
    raise exception 'a 7-digit run was saved';
  exception when check_violation then null;
  end;
  begin
    insert into public.scan_feedback (user_id, image_hash, player_name, year_label, set_brand, source) values ('${ADA}', 1, 'Joel' || chr(7) || 'Embiid', '2019-20', 'Panini Prizm', 'ocr');
    raise exception 'a control character was saved';
  exception when check_violation then null;
  end;
  begin
    insert into public.scan_feedback (user_id, image_hash, player_name, year_label, set_brand, parallel, source) values ('${ADA}', 1, 'Joel Embiid', '2019-20', 'Panini Prizm', 'Silver' || chr(8203), 'ocr');
    raise exception 'an invisible character was saved';
  exception when check_violation then null;
  end;
  begin
    insert into public.scan_feedback (user_id, image_hash, player_name, year_label, set_brand, source) values ('${ADA}', 1, 'Joel' || chr(8238) || 'Embiid', '2019-20', 'Panini Prizm', 'ocr');
    raise exception 'a direction-changing character was saved';
  exception when check_violation then null;
  end;
  -- A normal line is saved: trimmed text, a hyphen, and six digits. Seven digits are refused above.
  insert into public.scan_feedback (user_id, image_hash, player_name, sport, year_label, set_brand, card_number, parallel, grade_company, grade, source)
  values ('${ADA}', 2, 'Shai Gilgeous-Alexander', 'Basketball', '2024-25', 'Panini Prizm', '123456', 'Silver', 'PSA', '10', 'ocr');
  if not exists (
    select 1 from public.scan_feedback
    where user_id = '${ADA}' and image_hash = 2 and player_name = 'Shai Gilgeous-Alexander' and card_number = '123456' and parallel = 'Silver' and grade = '10'
  ) then
    raise exception 'a normal line of text was refused';
  end if;
end
$$;

-- The month's count: each call adds one and says the new count; at the limit it adds nothing and says -1.
do $$
declare
  n int;
begin
  n := public.count_cardsight_call(date '2026-12-01', 3);
  if n <> 1 then raise exception 'first call counted %', n; end if;
  n := public.count_cardsight_call(date '2026-12-01', 3);
  n := public.count_cardsight_call(date '2026-12-01', 3);
  if n <> 3 then raise exception 'third call counted %', n; end if;
  n := public.count_cardsight_call(date '2026-12-01', 3);
  if n <> -1 then raise exception 'a call past the limit counted %', n; end if;
  if (select calls from public.scan_cardsight_calls where month = date '2026-12-01') <> 3 then
    raise exception 'the count passed its limit';
  end if;
  -- A new month starts from nothing.
  n := public.count_cardsight_call(date '2027-01-01', 3);
  if n <> 1 then raise exception 'a new month counted %', n; end if;
  begin
    perform public.count_cardsight_call(date '2026-12-15', 3);
    raise exception 'a mid-month count was saved';
  exception when check_violation then null;
  end;
end
$$;
reset role;

-- A deleted account takes its rows with it.
delete from auth.users where id = '${CAL}';
do $$
begin
  if exists (select 1 from public.scan_feedback where user_id = '${CAL}') then
    raise exception 'a deleted account kept its rows';
  end if;
end
$$;
`;

const MIGRATION = "supabase/migrations/20261215120000_scan_feedback.sql";

/** The file has no begin/commit of its own. Apply wraps it in one transaction, which set local lock_timeout needs, so the test does too. */
const inOneTransaction = (file: string) => `begin;\n\\i ${join(process.cwd(), file)}\ncommit;\n`;

describe("scan feedback migration (postgres)", () => {
  const stops: Array<() => void> = [];
  after(() => stops.forEach((stop) => stop()));

  it("records that the fixed copy was applied, and sets the lock timeout inside the apply transaction", () => {
    const sql = readFileSync(join(process.cwd(), MIGRATION), "utf8");
    const first = sql.split("\n", 1)[0];
    if (first !== "-- Applied to production 2026-12-15 (QA Guard fixed copy).") throw new Error(`header: ${first}`);
    if (/^\s*(begin|commit|start transaction|rollback)\s*;/im.test(sql)) throw new Error("the file opens its own transaction");
    if (!/^set local lock_timeout = '5s';$/m.test(sql)) throw new Error("missing lock_timeout");
  });

  it("keeps rows server-only, matches a photo within a few bits, prefers the card more collectors confirmed, and stops the count at its limit", { timeout: 120_000 }, async () => {
    const db = await startPostgres("pgscanfeedback-");
    stops.push(db.stop);
    db.run(setupSql, "setup");
    db.run(inOneTransaction(MIGRATION), "scan feedback migration");
    db.run(behaviorSql, "behavior");
  });

  it("lets two scans at once take only the calls that are left", { timeout: 120_000 }, async () => {
    const db = await startPostgres("pgscanfeedback2-");
    stops.push(db.stop);
    db.run(setupSql, "setup");
    db.run(inOneTransaction(MIGRATION), "scan feedback migration");
    const results = await db.runAtOnce(Array.from({ length: 8 }, () => "set role service_role; select public.count_cardsight_call(date '2026-12-01', 5);"));
    const counts = results.map((result) => Number(result.stdout.trim().split("\n").pop())).sort((a, b) => a - b);
    if (results.some((result) => result.status !== 0)) throw new Error(results.map((result) => result.stderr).join("\n"));
    if (JSON.stringify(counts) !== JSON.stringify([-1, -1, -1, 1, 2, 3, 4, 5])) throw new Error(`counts: ${counts.join(",")}`);
  });

  it("runs twice without error", { timeout: 120_000 }, async () => {
    const db = await startPostgres("pgscanfeedback3-");
    stops.push(db.stop);
    db.run(setupSql, "setup");
    db.run(inOneTransaction(MIGRATION), "scan feedback migration");
    db.run(inOneTransaction(MIGRATION), "scan feedback migration again");
  });
});
