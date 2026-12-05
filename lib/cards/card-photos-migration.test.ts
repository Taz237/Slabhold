import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

const sql = readFileSync(join(process.cwd(), "supabase/migrations/20261204190000_card_photos.sql"), "utf8");
/** The SQL without its comments. */
const code = sql
  .split("\n")
  .filter((line) => !line.trim().startsWith("--"))
  .join("\n")
  .toLowerCase();

describe("card_photos migration (applied to prod)", () => {
  it("opens with the applied-to-prod header and the no-db-push line", () => {
    const [first, second] = sql.split("\n");
    assert.equal(first, "-- Applied to prod 2026-12-04 (QA Guard QG-9 fixes)");
    assert.match(second, /^-- Do not run supabase db push\./);
    assert.match(sql, /Who can do what/);
  });

  it("creates the table as specified", () => {
    assert.match(code, /create table if not exists public\.card_photos/);
    assert.match(code, /id uuid primary key default gen_random_uuid\(\)/);
    assert.match(code, /card_id uuid not null references public\.cards \(id\) on delete cascade/);
    assert.match(code, /user_id uuid not null references auth\.users \(id\) on delete cascade/);
    assert.match(code, /url text not null/);
    assert.match(code, /label in \('back', 'corners', 'other'\)/);
    assert.match(code, /position smallint not null default 0/);
    assert.match(code, /created_at timestamptz not null default now\(\)/);
    assert.match(code, /on public\.card_photos \(card_id, position\)/);
    assert.match(code, /comment on table public\.card_photos is/);
  });

  it("turns RLS on: the owner writes, anyone reads a public unsold card's photos", () => {
    assert.match(code, /alter table public\.card_photos enable row level security/);
    assert.equal(code.split("create policy").length - 1, 5);
    assert.match(code, /auth\.uid\(\)\) = user_id/);
    assert.match(code, /is_public = true\s+and c\.sold_at is null/);
    assert.match(code, /grant select on table public\.card_photos to anon, authenticated/);
    assert.match(code, /grant insert, delete on table public\.card_photos to authenticated/);
    assert.match(code, /grant update \(label, position\) on table public\.card_photos to authenticated/);
    assert.doesNotMatch(code, /grant (insert|update|delete|all)[^;]*to[^;]*anon/);
  });

  it("refuses a 5th photo for one card with a trigger on insert and on a moved row", () => {
    assert.match(code, /before insert or update of card_id, user_id on public\.card_photos/);
    assert.match(code, />= 4/);
    assert.match(code, /up to 4 extra photos/);
  });

  it("carries the QA Guard fixes that are on prod", () => {
    // One photo per place in a card's row, and a quick lookup by owner.
    assert.match(code, /create unique index if not exists card_photos_card_position_idx\s+on public\.card_photos \(card_id, position\)/);
    assert.match(code, /create index if not exists card_photos_user_id_idx on public\.card_photos \(user_id\)/);
    assert.match(code, /constraint card_photos_position check \(position between 0 and 1000\)/);
    // No transaction wrapper.
    assert.doesNotMatch(code, /^\s*begin;\s*$/m);
    assert.doesNotMatch(code, /^\s*commit;\s*$/m);
    // Nobody can call the trigger function directly.
    assert.match(code, /function private\.card_photos_enforce_limit\(\)\s+returns trigger\s+language plpgsql\s+security definer\s+set search_path = ''/);
    assert.match(code, /revoke all on function private\.card_photos_enforce_limit\(\) from public, anon, authenticated;/);
    assert.doesNotMatch(code, /grant execute on function private\.card_photos_enforce_limit\(\)/);
    // The card must belong to the row's owner.
    assert.match(code, /where c\.id = new\.card_id and c\.user_id = new\.user_id/);
    assert.match(code, /new row violates row-level security policy for table "card_photos"'\s+using errcode = '42501'/);
    // The cap runs on insert, or when a row moves to another card.
    assert.match(code, /if tg_op = 'insert' or new\.card_id is distinct from old\.card_id then/);
    assert.match(code, /using errcode = '23514'/);
    // On insert the database picks the next free place.
    assert.match(
      code,
      /if tg_op = 'insert' then\s+new\.position := coalesce\(\s*\(select max\(p\.position\) \+ 1 from public\.card_photos p where p\.card_id = new\.card_id\),\s*0\s*\);/,
    );
  });

  it("only takes a url in the owner's own card-photos folder", () => {
    assert.match(code, /url !~ '\\\.\\\.'/);
    assert.match(code, /lower\(url\) ~/);
    assert.match(code, /\^https:\/\/knuwflptobyutrauxblj\\\.supabase\\\.co\/storage\/v1\/object\/public\/card-photos\//);
    assert.match(code, /lower\(user_id::text\)/);
    assert.match(code, /\\\.\(jpg\|png\|webp\)\$/);
  });

  it("leaves the cards table and the public_cards view alone", () => {
    assert.doesNotMatch(code, /public_cards/);
    assert.doesNotMatch(code, /alter table public\.cards\b/);
    assert.doesNotMatch(code, /on public\.cards\b/);
    assert.doesNotMatch(code, /(update|insert into|delete from)\s+public\.cards\b/);
    assert.doesNotMatch(code, /storage\.objects/);
  });
});
