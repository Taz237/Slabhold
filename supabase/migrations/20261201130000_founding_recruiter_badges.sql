-- UNAPPLIED. Needs review before running.
-- Do not run supabase db push. Do not apply this with the Supabase CLI.
--
-- Founding collector and Recruiter badges.
--
-- public.user_badges only stores a category its user_badges_category check
-- lists. This file replaces that check with the same list plus two values:
--
--   'founding-collector'  One badge, stored at tier 'legendary'. An account
--                         made before Feb 1, 2027 (12 AM ET) earns it with its
--                         first card. The app reads the join time from
--                         auth.users.created_at with the service role, never
--                         from profiles.created_at.
--   'recruiter'           Accepted invites: rows in public.invites for the
--                         inviter. 1 is 'bronze', 5 is 'gold', 25 is
--                         'legendary'.
--
-- That is the whole change. This file adds:
--   - no table, column, function, trigger, policy, index or grant;
--   - no badge rows. Badges are still inserted one user at a time by the app's
--     badge check (lib/badges/load.ts) with the service role, the first time
--     each account opens the app after this runs. Nothing is backfilled here.
--
-- public.profiles is not touched: no column, no grant, no RLS change. (A new
-- profiles column would need its own column grant,
-- "grant select (col) on public.profiles to anon, authenticated", and never a
-- table-wide grant select on profiles. None is needed here.)
--
-- public.invites is not touched either. The Invites board and the profile's
-- "Invited 5 collectors" line count its rows on the server with the service
-- role; clients can still read only the rows they are part of.
--
-- The existing rules on user_badges stay as they are: RLS, the two policies,
-- select for anon and authenticated, update (seen_at) only for authenticated,
-- no client insert or delete, and the tier check. The pin trigger
-- (private.enforce_pinned_badges) matches "category:tier" against
-- user_badges, so the new badges can be pinned once earned with no change.
--
-- Until this runs:
--   - the app's badge check writes the two new categories in their own
--     statement, apart from the other badges. That statement is refused by the
--     old check and nothing else is affected: every other badge still stores;
--   - nobody holds or sees a Founding collector or Recruiter badge. The
--     Invites board and the profile line do not depend on this file.
--
-- Locks: dropping and adding a check takes ACCESS EXCLUSIVE on user_badges
-- for the length of one scan of the table. Every existing row already passes
-- the new check (it only adds values). lock_timeout stops this from queueing
-- behind a long transaction; if it times out, run it again.
--
-- Safe to run twice: the drop is "if exists" and the add follows it in the
-- same transaction.
--
-- To undo: no row may hold a new category first.
--   delete from public.user_badges where category in ('founding-collector', 'recruiter');
--   then restore the check with the first eight values below.

begin;

set local lock_timeout = '5s';

alter table public.user_badges
  drop constraint if exists user_badges_category;

alter table public.user_badges
  add constraint user_badges_category check (
    category in (
      'collector',
      'streak',
      'rainbow-chaser',
      'slab-king',
      'voice-of-the-hobby',
      'following',
      'leaderboard',
      'limited',
      'recruiter',
      'founding-collector'
    )
  );

commit;
