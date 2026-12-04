-- Applied to prod 2026-12-04 (QA Guard QG-9 fixes)
-- Do not run supabase db push. Do not apply this with the Supabase CLI.
--
-- Extra photos for a card: the back, corner close-ups, anything else.
-- public.cards keeps its one main photo (image_url). This adds up to 4 more
-- per card, in their own table. The files live in the existing card-photos
-- bucket, in the owner's own folder: card-photos/<user_id>/<uuid>.jpg.
--
-- Table
--   public.card_photos  one row per extra photo: which card, whose it is,
--                       the file's url, an optional label (back, corners,
--                       other) and its place in the row (position).
--
-- Who can do what
--   - The owner of a card can read, add, relabel, reorder and remove that
--     card's extra photos. "Owner" means the row's user_id is the signed-in
--     user AND the card belongs to them.
--   - The owner can change only label and position. The card, the owner and
--     the url of a row can't be changed: remove the photo and add a new one.
--   - Anyone, signed in or not, can read the extra photos of a card that is
--     public (is_public = true) and not sold through a deal (sold_at is null).
--     That is the same rule the public_cards view uses.
--   - Nobody else can read or write anything. Signed-out visitors can't write.
--   - A card can have at most 4 extra photos. A trigger refuses the 5th.
--   - A url is accepted only when it is a jpg, png or webp in the owner's own
--     folder of our card-photos storage. No other site, no "..".
--   - Deleting a card, or the account, deletes these rows with it. The files
--     are removed by the app (and account delete already empties the folder).
--
-- What this does NOT change
--   The cards table, the public_cards view and the storage policies are left
--   exactly as they are. Owners can already upload to and delete from their
--   own card-photos folder (20261019250000 and 20261019260000).
--
-- One helper function
--   The cards table is owner-only under RLS, so a visitor's policy can't look
--   at it directly. private.card_photos_card_is_shown answers one yes/no
--   question, "is this card public and unsold?", which public_cards already
--   answers for everyone. It returns nothing else about the card.
--
-- Safe to run twice.

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- Table
-- ---------------------------------------------------------------------------

create table if not exists public.card_photos (
  id uuid primary key default gen_random_uuid(),
  card_id uuid not null references public.cards (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  url text not null,
  label text null,
  position smallint not null default 0,
  created_at timestamptz not null default now(),
  constraint card_photos_label check (label in ('back', 'corners', 'other')),
  constraint card_photos_position check (position between 0 and 1000),
  -- Our storage only, in the owner's own folder. Same idea as mail_day_photo_ok.
  constraint card_photos_url check (
    url !~ '\.\.'
    and lower(url) ~ (
      '^https://knuwflptobyutrauxblj\.supabase\.co/storage/v1/object/public/card-photos/'
      || lower(user_id::text)
      || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$'
    )
  )
);

create unique index if not exists card_photos_card_position_idx
  on public.card_photos (card_id, position);

create index if not exists card_photos_user_id_idx on public.card_photos (user_id);

comment on table public.card_photos is
  'Extra photos of a card (back, corners, other), up to 4 per card. The main photo stays on cards.image_url. Files are in the card-photos bucket, in the owner''s folder.';

-- ---------------------------------------------------------------------------
-- Is the card public and unsold? (for the visitor policy)
-- ---------------------------------------------------------------------------

create schema if not exists private;

create or replace function private.card_photos_card_is_shown(card uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.cards c
    where c.id = card
      and c.is_public = true
      and c.sold_at is null
  );
$$;

revoke all on function private.card_photos_card_is_shown(uuid) from public;
grant execute on function private.card_photos_card_is_shown(uuid) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- RLS and grants
-- ---------------------------------------------------------------------------

alter table public.card_photos enable row level security;

revoke all on table public.card_photos from public, anon, authenticated;

grant select on table public.card_photos to anon, authenticated;
grant insert, delete on table public.card_photos to authenticated;
-- Only the label and the order can be edited.
grant update (label, position) on table public.card_photos to authenticated;

drop policy if exists "Owners read their card photos" on public.card_photos;
create policy "Owners read their card photos" on public.card_photos
  for select
  to authenticated
  using (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.cards c
      where c.id = card_photos.card_id and c.user_id = (select auth.uid())
    )
  );

drop policy if exists "Anyone reads photos of public unsold cards" on public.card_photos;
create policy "Anyone reads photos of public unsold cards" on public.card_photos
  for select
  to anon, authenticated
  using (private.card_photos_card_is_shown(card_id));

drop policy if exists "Owners add photos to their own cards" on public.card_photos;
create policy "Owners add photos to their own cards" on public.card_photos
  for insert
  to authenticated
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.cards c
      where c.id = card_photos.card_id and c.user_id = (select auth.uid())
    )
  );

drop policy if exists "Owners edit their card photos" on public.card_photos;
create policy "Owners edit their card photos" on public.card_photos
  for update
  to authenticated
  using (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.cards c
      where c.id = card_photos.card_id and c.user_id = (select auth.uid())
    )
  )
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.cards c
      where c.id = card_photos.card_id and c.user_id = (select auth.uid())
    )
  );

drop policy if exists "Owners remove their card photos" on public.card_photos;
create policy "Owners remove their card photos" on public.card_photos
  for delete
  to authenticated
  using (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.cards c
      where c.id = card_photos.card_id and c.user_id = (select auth.uid())
    )
  );

-- ---------------------------------------------------------------------------
-- At most 4 extra photos per card
-- ---------------------------------------------------------------------------

create or replace function private.card_photos_enforce_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- The card must belong to the row's owner.
  if not exists (
    select 1 from public.cards c
    where c.id = new.card_id and c.user_id = new.user_id
  ) then
    raise exception 'new row violates row-level security policy for table "card_photos"'
      using errcode = '42501';
  end if;

  if tg_op = 'INSERT' or new.card_id is distinct from old.card_id then
    -- One add at a time per card, so two at once can't both slip in as the 4th.
    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended('card_photos:' || new.card_id::text, 0)
    );
    if tg_op = 'INSERT' then
      new.position := coalesce(
        (select max(p.position) + 1 from public.card_photos p where p.card_id = new.card_id),
        0
      );
    end if;
    if (select count(*) from public.card_photos p where p.card_id = new.card_id) >= 4 then
      raise exception 'A card can have up to 4 extra photos'
        using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function private.card_photos_enforce_limit() from public, anon, authenticated;

drop trigger if exists card_photos_enforce_limit on public.card_photos;
create trigger card_photos_enforce_limit
  before insert or update of card_id, user_id on public.card_photos
  for each row
  execute function private.card_photos_enforce_limit();
