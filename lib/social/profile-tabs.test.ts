import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { filterOpenToOffers } from "@/lib/offers/open-to-offers";
import { localDeletePost, localPinPost, localUnpinPost, type LocalDb } from "./local-db";
import {
  decidePin,
  decideUnpin,
  pinnedPostIdAfterDelete,
  postHasProfileMedia,
  profileCardsTab,
  profileMediaItems,
  profileReplies,
  profileTabFromQuery,
  visibleReplyParentIds,
  profileWithPin,
  withPinnedFirst,
  type ProfileTabCard,
  PROFILE_TAB_LABELS,
  profileCardsPath,
  profileCardsRedirect,
} from "./profile-tabs";
import { remotePinPost, remoteUnpinPost } from "./remote";
import type { TimelineItem } from "./timeline";
import type { Post, PostComment, Profile } from "./types";

const ME = "me";
const OTHER = "other";

function person(id: string, pinnedPostId: string | null = null): Profile {
  return {
    id,
    email: "",
    username: id,
    displayName: id,
    bio: "",
    avatarDataUrl: null,
    coverDataUrl: null,
    accent: "#7c5cff",
    createdAt: "2026-10-22T00:00:00.000Z",
    pinnedPostId,
  };
}

function post(id: string, authorId: string, extra: Partial<Post> = {}): Post {
  return {
    id,
    authorId,
    body: id,
    imageDataUrl: null,
    card: null,
    quotedPostId: null,
    createdAt: `2026-10-22T00:00:0${id.length}.000Z`,
    ...extra,
  };
}

function item(value: Post, repostedBy: Profile | null = null): TimelineItem {
  return {
    key: repostedBy ? `repost:${repostedBy.id}:${value.id}` : `post:${value.id}`,
    post: value,
    at: value.createdAt,
    repostedBy,
  };
}

function comment(id: string, authorId: string, createdAt: string): PostComment {
  return { id, postId: "parent", authorId, body: `reply ${id}`, createdAt };
}

function db(over: Partial<LocalDb> = {}): LocalDb {
  return {
    users: [{ ...person(ME), passwordHash: "x" }],
    sessionUserId: ME,
    follows: [],
    posts: [post("p1", ME), post("p2", ME), post("px", OTHER)],
    likes: [],
    reposts: [],
    comments: [],
    notifications: [],
    messages: [],
    collections: {},
    ...over,
  };
}

function card(id: string, extra: Partial<ProfileTabCard> = {}): ProfileTabCard {
  return {
    id,
    playerName: id,
    year: 2024,
    setBrand: "Prizm",
    cardNumber: id,
    sport: "Basketball",
    photoDataUrl: null,
    accent: "#7c5cff",
    estimatedSellPrice: 10,
    ownerId: ME,
    ...extra,
  };
}

describe("pin and unpin rules", () => {
  it("pins only your own post and replaces the previous pin", () => {
    const own = decidePin({
      actorId: ME,
      profileId: ME,
      post: { id: "p1", authorId: ME },
    });
    assert.equal(own.ok, true);
    if (!own.ok) return;
    assert.equal(own.pinnedPostId, "p1");

    const foreign = decidePin({
      actorId: ME,
      profileId: ME,
      post: { id: "px", authorId: OTHER },
    });
    assert.deepEqual(foreign, { ok: false, error: "You can only pin your own post." });

    const signedOut = decidePin({
      actorId: null,
      profileId: ME,
      post: { id: "p1", authorId: ME },
    });
    assert.equal(signedOut.ok, false);

    const gone = decidePin({
      actorId: ME,
      profileId: ME,
      post: null,
    });
    assert.equal(gone.ok, false);

    const first = localPinPost(db(), "p1");
    assert.equal(first.error, undefined);
    assert.equal(first.db.users[0]?.pinnedPostId, "p1");
    const second = localPinPost(first.db, "p2");
    assert.equal(second.db.users[0]?.pinnedPostId, "p2");
    assert.equal(localPinPost(second.db, "px").error, "You can only pin your own post.");
    assert.equal(localPinPost(second.db, "px").db.users[0]?.pinnedPostId, "p2");

    const cleared = localUnpinPost(second.db);
    assert.equal(cleared.db.users[0]?.pinnedPostId, null);
    assert.equal(decideUnpin(null, ME).ok, false);
    assert.equal(decideUnpin(OTHER, ME).ok, false);
    assert.equal(
      localUnpinPost({ ...cleared.db, sessionUserId: null }).error,
      "You can only unpin your own profile.",
    );
  });

  it("calls the pin RPCs and does not write the column from the client", async () => {
    const calls: { name: string; args?: unknown }[] = [];
    const supabase = {
      rpc(name: string, args?: unknown) {
        calls.push({ name, args });
        return Promise.resolve({ error: null });
      },
      from() {
        throw new Error("pin must not update profiles from the client");
      },
    } as unknown as SupabaseClient;

    assert.equal((await remotePinPost(supabase, "p1")).error, undefined);
    assert.equal((await remoteUnpinPost(supabase)).error, undefined);
    assert.deepEqual(calls, [
      { name: "pin_post", args: { post_id: "p1" } },
      { name: "unpin_post", args: undefined },
    ]);

    const denied = {
      rpc() {
        return Promise.resolve({ error: { message: "can only pin your own post" } });
      },
    } as unknown as SupabaseClient;
    assert.equal((await remotePinPost(denied, "px")).error, "You can only pin your own post.");
    const hidden = {
      rpc() {
        return Promise.resolve({ error: { code: "42501", message: "can only pin your own post" } });
      },
      from() {
        throw new Error("pin must not update profiles from the client");
      },
    } as unknown as SupabaseClient;
    assert.equal((await remotePinPost(hidden, "p1")).error, "Hidden posts can't be pinned.");
  });

  it("clears the pin when that post is deleted and keeps a different pin", () => {
    assert.equal(pinnedPostIdAfterDelete("p1", "p1"), null);
    assert.equal(pinnedPostIdAfterDelete("p2", "p1"), "p2");
    assert.equal(pinnedPostIdAfterDelete(null, "p1"), null);

    const pinned = localPinPost(db(), "p1");
    const removed = localDeletePost(pinned.db, "p1");
    assert.equal(removed.error, undefined);
    assert.equal(removed.db.posts.some((item) => item.id === "p1"), false);
    assert.equal(removed.db.users[0]?.pinnedPostId, null);

    const otherPin = localPinPost(db(), "p2");
    const removedOther = localDeletePost(otherPin.db, "p1");
    assert.equal(removedOther.db.users[0]?.pinnedPostId, "p2");
  });
});

describe("profile tab filters", () => {
  const me = person(ME);
  const photo = post("photo", ME, { imageDataUrl: "https://example.test/a.jpg", images: ["https://example.test/a.jpg"] });
  const text = post("text", ME);
  const replyPhoto = post("theirs", OTHER, { imageDataUrl: "https://example.test/b.jpg" });
  const items = [
    item(text),
    item(photo),
    item(replyPhoto, me),
  ];

  it("keeps posts, replies, photos, and the older collection link apart", () => {
    assert.equal(profileTabFromQuery(null), "posts");
    assert.equal(profileTabFromQuery("posts"), "posts");
    assert.equal(profileTabFromQuery("replies"), "replies");
    assert.equal(profileTabFromQuery("media"), "media");
    // Cards are no longer a tab: old links read as Posts here and the page sends them to the grid.
    assert.equal(profileTabFromQuery("cards"), "posts");
    assert.equal(profileTabFromQuery("collection"), "posts");
    assert.equal(profileCardsRedirect("cards", "maya"), "/u/maya/cards");
    assert.equal(profileCardsRedirect("collection", "@maya"), "/u/maya/cards");
    assert.equal(profileCardsRedirect("cards", "a/b"), "/u/a%2Fb/cards");
    assert.equal(profileCardsRedirect("media", "maya"), null);
    assert.equal(profileCardsRedirect(null, "maya"), null);
    // /profile?tab=cards waits for the signed-in handle.
    assert.equal(profileCardsRedirect("cards", null), null);
    assert.equal(profileCardsPath("maya"), "/u/maya/cards");
    assert.deepEqual(PROFILE_TAB_LABELS.map((tab) => tab.label), ["Posts", "Replies", "Media"]);

    const replies = profileReplies(
      [
        comment("c1", ME, "2026-10-22T00:00:01.000Z"),
        comment("c2", OTHER, "2026-10-22T00:00:03.000Z"),
        comment("c3", ME, "2026-10-22T00:00:02.000Z"),
      ],
      ME,
    );
    assert.deepEqual(replies.map((reply) => reply.id), ["c3", "c1"]);
    assert.equal(postHasProfileMedia(photo), true);
    assert.equal(postHasProfileMedia(text), false);

    const media = profileMediaItems(items, ME);
    assert.deepEqual(media.map((entry) => entry.post.id), ["photo"]);

    const pinned = withPinnedFirst(items, photo, me);
    assert.equal(pinned[0]?.key, "pinned:photo");
    assert.equal(pinned[0]?.post.id, "photo");
    assert.deepEqual(
      pinned.slice(1).map((entry) => entry.post.id),
      ["text", "theirs"],
    );
    assert.equal(pinned.filter((entry) => entry.post.id === "photo").length, 1);
    assert.equal(withPinnedFirst(items, replyPhoto, me).some((entry) => entry.key.startsWith("pinned:")), false);
  });

  it("drops a reply when its parent is hidden, blocked, or deleted", () => {
    const viewer = "viewer";
    const blocked = "blocked-author";
    const comments: PostComment[] = [
      { id: "c-ok", postId: "p-ok", authorId: ME, body: "visible", createdAt: "2026-10-22T00:00:01.000Z" },
      { id: "c-hidden", postId: "p-hidden", authorId: ME, body: "hidden parent", createdAt: "2026-10-22T00:00:04.000Z" },
      { id: "c-own", postId: "p-own", authorId: ME, body: "own hidden parent", createdAt: "2026-10-22T00:00:03.000Z" },
      { id: "c-blocked", postId: "p-blocked", authorId: ME, body: "blocked parent", createdAt: "2026-10-22T00:00:05.000Z" },
      { id: "c-gone", postId: "p-gone", authorId: ME, body: "deleted parent", createdAt: "2026-10-22T00:00:06.000Z" },
    ];
    const posts = [
      post("p-ok", OTHER),
      post("p-hidden", OTHER, { hiddenAt: "2026-10-22T00:00:00.000Z" }),
      post("p-own", viewer, { hiddenAt: "2026-10-22T00:00:00.000Z" }),
      post("p-blocked", blocked),
    ];
    const replies = profileReplies(comments, ME, {
      posts,
      blockedIds: [blocked],
      viewerId: viewer,
      dropMissing: true,
    });
    assert.deepEqual(replies.map((reply) => reply.id), ["c-own", "c-ok"]);
  });

  it("keeps a photo-only reply on the profile tab", () => {
    const photo = comment("c-photo", ME, "2026-10-22T00:00:02.000Z");
    photo.body = "";
    photo.images = ["https://cdn.example/post-images/me/a.jpg"];
    const blank = comment("c-blank", ME, "2026-10-22T00:00:03.000Z");
    blank.body = "   ";
    const replies = profileReplies([photo, blank], ME);
    assert.deepEqual(replies.map((reply) => reply.id), ["c-photo"]);
    assert.deepEqual(replies[0]?.images, photo.images);
  });

  it("keeps only parent ids the viewer's posts select returns", async () => {
    const seen: { table?: string; columns?: string; ids?: string[] } = {};
    const supabase = {
      from(table: string) {
        seen.table = table;
        return {
          select(columns: string) {
            seen.columns = columns;
            return {
              in(_column: string, ids: string[]) {
                seen.ids = ids;
                return Promise.resolve({
                  data: [{ id: "p-ok" }],
                  error: null,
                });
              },
            };
          },
        };
      },
    };
    const visible = await visibleReplyParentIds(
      supabase as unknown as SupabaseClient,
      ["p-ok", "p-hidden", "p-ok"],
    );
    assert.equal(seen.table, "posts");
    assert.equal(seen.columns, "id");
    assert.deepEqual(seen.ids, ["p-ok", "p-hidden"]);
    assert.deepEqual([...visible], ["p-ok"]);
  });

  it("replacing a pin moves the new post to the front", () => {
    const replaced = profileWithPin([person(ME, "text")], ME, "photo");
    assert.equal(replaced[0]?.pinnedPostId, "photo");
    const shown = withPinnedFirst(items, photo, replaced[0] ?? null);
    assert.equal(shown[0]?.post.id, "photo");
    assert.equal(shown.filter((entry) => entry.post.id === "photo").length, 1);
  });
});

describe("Cards tab privacy", () => {
  it("shows public_cards rows and never a private card to someone else", () => {
    const visible = profileCardsTab({
      ownerId: ME,
      viewerId: OTHER,
      publicCards: [
        card("public"),
        card("private-row", { isPublic: false, playerName: "Secret", cardNumber: "s" }),
        card("theirs", { ownerId: OTHER, playerName: "Other", cardNumber: "o" }),
      ],
      ownBook: [
        card("book-private", { isPublic: false, playerName: "Book", cardNumber: "b" }),
        card("book-public", { isPublic: true, playerName: "Shown", cardNumber: "p" }),
      ],
    });
    assert.deepEqual(visible.map((entry) => entry.id), ["public"]);

    const owner = profileCardsTab({
      ownerId: ME,
      viewerId: ME,
      publicCards: [card("public")],
      ownBook: [
        card("book-private", { isPublic: false, playerName: "Book", cardNumber: "b" }),
        card("book-public", { isPublic: true, playerName: "Shown", cardNumber: "p" }),
      ],
    });
    assert.deepEqual(owner.map((entry) => entry.id), ["public", "book-public"]);

    const offers = filterOpenToOffers(
      owner.map((entry) => ({ ...entry, openToOffers: entry.id === "book-public" })),
      true,
    );
    assert.deepEqual(offers.map((entry) => entry.id), ["book-public"]);
  });
});

describe("profile pin migration", () => {
  const sql = readFileSync(
    join(process.cwd(), "supabase/migrations/20261023003000_profile_pinned_post.sql"),
    "utf8",
  );
  const verify = readFileSync(join(process.cwd(), "scripts/verify-profile-pin.sql"), "utf8");
  const username = readFileSync(
    join(process.cwd(), "supabase/migrations/20261022223000_reserve_profile_usernames.sql"),
    "utf8",
  );

  it("adds the nullable pin, blocks foreign pins, and leaves the username trigger", () => {
    assert.match(sql, /^begin;/m);
    assert.match(sql, /set local lock_timeout = '5s';/);
    assert.match(sql, /^commit;/m);
    assert.match(sql, /add column if not exists pinned_post_id uuid/);
    assert.match(
      sql,
      /foreign key \(pinned_post_id\)\s+references public\.posts \(id\)\s+on delete set null/i,
    );
    assert.match(sql, /before insert or update of pinned_post_id on public\.profiles/);
    assert.match(sql, /public\.posts\.user_id = new\.id\s+and public\.posts\.hidden_at is null\s+for share/);
    assert.match(sql, /if not found then/);
    assert.match(sql, /public\.posts\.user_id = uid\s+and public\.posts\.hidden_at is null/);
    assert.match(sql, /raise exception 'can only pin your own post'\s+using errcode = '42501'/);
    assert.match(sql, /after update of hidden_at on public\.posts/);
    assert.match(sql, /create or replace function private\.clear_pin_when_post_hidden\(\)/);
    assert.match(
      sql,
      /update public\.profiles\s+set pinned_post_id = null\s+where public\.profiles\.pinned_post_id = new\.id/,
    );
    assert.match(
      sql,
      /revoke all on function private\.clear_pin_when_post_hidden\(\) from public, anon, authenticated/,
    );
    assert.doesNotMatch(sql, /pg_catalog\s*\.\s*(coalesce|nullif|greatest|least)\s*\(/i);
    assert.match(sql, /create or replace function public\.pin_post\(post_id uuid\)/);
    assert.match(sql, /create or replace function public\.unpin_post\(\)/);
    assert.match(sql, /security definer/);
    assert.match(sql, /set search_path = ''/);
    assert.match(sql, /revoke all on function public\.pin_post\(uuid\) from public, anon, authenticated/);
    assert.match(sql, /revoke all on function public\.unpin_post\(\) from public, anon, authenticated/);
    assert.match(sql, /grant execute on function public\.pin_post\(uuid\) to authenticated/);
    assert.match(sql, /grant execute on function public\.unpin_post\(\) to authenticated/);
    assert.doesNotMatch(sql, /grant execute on function public\.pin_post\(uuid\) to anon/);
    assert.doesNotMatch(sql, /grant execute on function public\.unpin_post\(\) to anon/);
    assert.match(sql, /profiles_reserve_username must stay on public\.profiles/);
    assert.doesNotMatch(sql, /drop trigger if exists profiles_reserve_username/);
    assert.doesNotMatch(sql, /enforce_reserved_username/);
    assert.doesNotMatch(sql, /create policy "Users update own profile"/i);
    assert.match(username, /create trigger profiles_reserve_username/);
    assert.match(username, /before insert or update of username on public\.profiles/);
  });

  it("ships a read-only verify script", () => {
    const schema = readFileSync(join(process.cwd(), "supabase/schema.sql"), "utf8");
    assert.match(verify, /profiles\.pinned_post_id/);
    assert.match(verify, /profiles_reserve_username/);
    assert.match(verify, /profiles_enforce_own_pin/);
    assert.match(verify, /has_function_privilege\('anon'/);
    assert.match(verify, /on delete set null/);
    assert.equal(verify.match(/= '\{search_path=""\}'/g)?.length, 4);
    assert.match(verify, /enforce_own_pinned_post/);
    assert.match(verify, /hidden_at is null/);
    assert.match(verify, /pg_catalog\\s\*\\\.\\s\*\(coalesce\|nullif\|greatest\|least\)\\s\*\\\(/);
    assert.match(verify, /private\.enforce_own_pinned_post\(\)/);
    assert.match(verify, /private\.clear_pin_when_post_hidden\(\)/);
    assert.match(verify, /before insert or update of pinned_post_id/);
    assert.match(verify, /t\.tgenabled/);
    assert.match(verify, /in \('O', 'A'\)/);
    assert.match(verify, /after update of hidden_at/);
    assert.match(verify, /for share/);
    assert.match(verify, /regexp_replace/);
    assert.match(verify, /hidden_tgtype = 17/);
    assert.match(verify, /private\.clear_pin_when_post_hidden\(\)/);
    assert.match(verify, /relrowsecurity/);
    assert.match(schema, /public\.posts\.user_id = new\.id\s+and public\.posts\.hidden_at is null\s+for share/);
    assert.match(schema, /public\.posts\.user_id = uid\s+and public\.posts\.hidden_at is null/);
    assert.match(schema, /after update of hidden_at on public\.posts/);
    assert.match(
      schema,
      /revoke all on function private\.clear_pin_when_post_hidden\(\) from public, anon, authenticated/,
    );
    assert.doesNotMatch(verify, /^\s*(insert|update|delete|truncate|drop|alter|grant|revoke)\b/im);
  });
});

describe("profile pin menu and tabs", () => {
  it("pins from your own post menu and filters the profile", () => {
    const tweet = readFileSync(join(process.cwd(), "components/tweet.tsx"), "utf8");
    const menu = tweet.slice(tweet.indexOf("function PostMenu"), tweet.indexOf("export function Engagement"));
    assert.match(menu, /Pin to profile/);
    assert.match(menu, /Unpin/);
    assert.match(menu, /pinPost\(post\.id\)/);
    assert.match(menu, /unpinPost\(\)/);
    const ownMenu = menu.slice(menu.indexOf("open && mine"));
    assert.match(ownMenu, /Pin to profile/);
    assert.match(ownMenu, /post\.hiddenAt \? null/);
    const safety = menu.slice(0, menu.indexOf("open && mine"));
    assert.doesNotMatch(safety, /Pin to profile/);

    const profile = readFileSync(join(process.cwd(), "components/profile-view.tsx"), "utf8");
    assert.match(profile, /PROFILE_TAB_LABELS/);
    // Three tabs: Posts, Replies, Media. The underline is a third wide.
    assert.match(profile, /grid-cols-3/);
    assert.doesNotMatch(profile, /grid-cols-4/);
    assert.match(profile, /data-profile-underline=""[\s\S]{0,120}w-1\/3/);
    assert.doesNotMatch(profile, /setTab\("cards"\)|tab === "cards"/);
    assert.match(profile, /overflow-x-hidden/);
    assert.match(profile, /min-w-0/);
    assert.match(profile, /withPinnedFirst/);
    assert.match(profile, /profileMediaItems/);
    // The cards read lives in one hook, shared by the profile's carousel and the cards page.
    const cardsHook = readFileSync(join(process.cwd(), "components/profile/use-profile-cards.ts"), "utf8");
    assert.match(cardsHook, /profileCardsTab/);
    assert.match(cardsHook, /loadProfilePublicCards/);
    assert.match(profile, /useProfileCards\(profile\)/);
    const cardsPage = readFileSync(join(process.cwd(), "components/profile/profile-cards-view.tsx"), "utf8");
    assert.match(cardsPage, /useProfileCards\(profile\)/);
    assert.match(cardsPage, /<OpenToOffersFilter/);
    assert.match(cardsPage, /<ProfileCardGrid cards=\{shownCollection\} username=\{profile\.username\} values=\{cardValues\} \/>/);
    assert.doesNotMatch(profile, /OpenToOffersFilter|ProfileCardGrid/);
    // No badge row and no share box on the profile. Old Cards-tab links go to the grid.
    assert.doesNotMatch(profile, /ProfileBadgeStrip|ShareCollectionCard|badgeView/);
    assert.match(profile, /const cardsRedirect = profileCardsRedirect\(searchParams\.get\("tab"\), username \?\? user\?\.username\);/);
    assert.match(profile, /if \(cardsRedirect\) router\.replace\(cardsRedirect\);/);
    // `shown` is `ready`, or the profile's own first read (lib/social/screen-first.ts).
    assert.match(profile, /if \(!shown \|\| cardsRedirect\) return <ProfileSkeleton \/>;/);
    // The Cards count in the header is a link to the grid.
    assert.match(profile, /<Link\s+href=\{profileCardsPath\(profile\.username\)\}[\s\S]{0,700}\{cardCount === 1 \? "Card" : "Cards"\}/);
    // The profile routes no longer read badges on the server.
    for (const page of ["app/(app)/profile/page.tsx", "app/(app)/u/[username]/page.tsx"]) {
      const source = readFileSync(join(process.cwd(), page), "utf8");
      assert.doesNotMatch(source, /loadProfileBadges|badges=/, page);
      assert.match(source, /loadProfileCardCount/, page);
    }
    // The tab's rows are their own chunk.
    const panel = readFileSync(join(process.cwd(), "components/profile/profile-panel.tsx"), "utf8");
    assert.match(panel, /pinned=\{item\.key\.startsWith\("pinned:"\)\}/);
    assert.doesNotMatch(panel, /from\("cards"\)|overflow-x-auto|w-max/);
    assert.match(profile, /known\.hiddenAt/);
    assert.match(tweet, />\s*Pinned\s*</);
    assert.doesNotMatch(profile, /from\("cards"\)/);
    assert.doesNotMatch(profile, /overflow-x-auto/);
    assert.doesNotMatch(profile, /w-max/);
    assert.match(cardsPage, /isOwn && cardsReady && collection\.length === 0/);
    assert.match(
      cardsPage,
      /Cards are private by default\.[\s\S]{0,240}mark a card public to show it here\./,
    );
  });
});
