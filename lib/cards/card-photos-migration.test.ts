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

describe("card_photos migration (unapplied)", () => {
  it("opens with the UNAPPLIED header and the no-db-push line", () => {
    const [first, second] = sql.split("\n");
    assert.equal(first, "-- UNAPPLIED. Needs review before running.");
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

  it("refuses a 5th photo for one card with a before-insert trigger", () => {
    assert.match(code, /before insert on public\.card_photos/);
    assert.match(code, />= 4/);
    assert.match(code, /up to 4 extra photos/);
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
