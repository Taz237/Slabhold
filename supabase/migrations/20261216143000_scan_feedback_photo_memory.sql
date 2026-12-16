-- NOT APPLIED. Needs review before running.
-- UNAPPLIED. Needs review before running.
--
-- QA: no begin/commit here (the apply wrapper owns the transaction); lock_timeout stays local to it.
set local lock_timeout = '5s';
-- Do not `supabase db push` this, and do not apply it with the Supabase CLI.
--
-- Photo memory on public.scan_feedback (created by 20261215120000_scan_feedback.sql).
-- Additive only. Existing rows are not rewritten: the new columns stay null.
-- The app works without this. Until it is applied, a confirmation is saved with the
-- fingerprint only, and a scan does not line photos up.
--
-- public.scan_feedback.photo_features
--   Corners of a 200px thumbnail: width, height, count, then count times x, y, angle
--   and a 32-byte descriptor. At most 7,606 bytes. Null when the phone did not send one.
-- public.scan_feedback.photo_color
--   16 by 16 RGB grid of that thumbnail. Exactly 768 bytes.
-- public.scan_feedback.feature_version
--   1 for this layout. Null together with the other two, or all three are set.
--
-- public.list_scan_photo_memory(p_player, p_limit)
--   Featured rows for one player, or the newest rows when no player was read.
--   At most 80. Card fields and the record only: no user id, no row id, no fingerprint.
--
-- public.trim_scan_photo_memory()
--   After a row gains a record: keep 3 records for that card (player, year, set, number,
--   parallel) and 20,000 in the table. Older records are cleared. The row, the confirmed
--   card, and the fingerprint stay.
--
-- Undo (drops the record, never the confirmation):
--   drop trigger if exists scan_feedback_photo_memory_trim on public.scan_feedback;
--   drop function if exists public.trim_scan_photo_memory();
--   drop function if exists public.list_scan_photo_memory(text, int);
--   drop index if exists public.scan_feedback_photo_memory_recent_idx;
--   drop index if exists public.scan_feedback_photo_memory_player_idx;
--   drop index if exists public.scan_feedback_photo_memory_identity_idx;
--   alter table public.scan_feedback drop constraint if exists scan_feedback_photo_memory_shape;
--   alter table public.scan_feedback
--     drop column if exists photo_features,
--     drop column if exists photo_color,
--     drop column if exists feature_version;

alter table public.scan_feedback
  add column if not exists photo_features bytea,
  add column if not exists photo_color bytea,
  add column if not exists feature_version smallint;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'scan_feedback_photo_memory_shape'
      and conrelid = 'public.scan_feedback'::regclass
  ) then
    alter table public.scan_feedback
      add constraint scan_feedback_photo_memory_shape check (
        (photo_features is null and photo_color is null and feature_version is null)
        or (
          photo_features is not null
          and photo_color is not null
          and feature_version = 1
          and octet_length(photo_features) between 462 and 7606
          and octet_length(photo_color) = 768
        )
      );
  end if;
end $$;

-- Only rows that actually hold a record. The fingerprint index is unchanged.
create index if not exists scan_feedback_photo_memory_recent_idx
  on public.scan_feedback (created_at desc)
  where photo_features is not null;

create index if not exists scan_feedback_photo_memory_player_idx
  on public.scan_feedback (lower(player_name), created_at desc)
  where photo_features is not null;

create index if not exists scan_feedback_photo_memory_identity_idx
  on public.scan_feedback (player_name, year_label, set_brand, card_number, parallel, created_at desc)
  where photo_features is not null;

-- The cap clears records. It must not be able to change the confirmed card.
grant update (photo_features, photo_color, feature_version) on public.scan_feedback to service_role;

create or replace function public.trim_scan_photo_memory()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.photo_features is null then
    return null;
  end if;

  update public.scan_feedback as older
  set photo_features = null, photo_color = null, feature_version = null
  where older.id in (
    select id
    from public.scan_feedback
    where photo_features is not null
      and player_name = new.player_name
      and year_label = new.year_label
      and set_brand = new.set_brand
      and card_number = new.card_number
      and parallel = new.parallel
    order by created_at desc, id desc
    offset 3
  );

  update public.scan_feedback as older
  set photo_features = null, photo_color = null, feature_version = null
  where older.id in (
    select id
    from public.scan_feedback
    where photo_features is not null
    order by created_at desc, id desc
    offset 20000
  );

  return null;
end;
$$;

drop trigger if exists scan_feedback_photo_memory_trim on public.scan_feedback;
create trigger scan_feedback_photo_memory_trim
  after insert or update of photo_features on public.scan_feedback
  for each row
  when (new.photo_features is not null)
  execute function public.trim_scan_photo_memory();

revoke all on function public.trim_scan_photo_memory() from public, anon, authenticated;

create or replace function public.list_scan_photo_memory(p_player text, p_limit int)
returns table (
  player_name text,
  sport text,
  year_label text,
  set_brand text,
  card_number text,
  parallel text,
  feature_version smallint,
  photo_features bytea,
  photo_color bytea
)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    f.player_name,
    f.sport,
    f.year_label,
    f.set_brand,
    f.card_number,
    f.parallel,
    f.feature_version,
    f.photo_features,
    f.photo_color
  from public.scan_feedback f
  where f.photo_features is not null
    and f.feature_version = 1
    and (
      nullif(btrim(coalesce(p_player, '')), '') is null
      or lower(f.player_name) = lower(left(btrim(p_player), 80))
    )
  order by f.created_at desc, f.id desc
  limit least(greatest(coalesce(p_limit, 0), 0), 80);
$$;

revoke all on function public.list_scan_photo_memory(text, int) from public, anon, authenticated;
grant execute on function public.list_scan_photo_memory(text, int) to service_role;
