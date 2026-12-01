import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { invitedCountVisible, inviteesWithACard, qualifiedInviteCount, readInvitedCount } from "./qualified";

type Row = Record<string, unknown>;
type Tables = { profiles: Row[]; invites: Row[]; cards: Row[] };

/** A tiny stand-in for the service-role client: the three tables, and the calls these reads make. */
function fakeClient(tables: Tables, options: { failOn?: keyof Tables } = {}) {
  const reads: string[] = [];
  const client = {
    from(table: keyof Tables) {
      reads.push(table);
      let rows = [...tables[table]];
      const result = () =>
        options.failOn === table ? { data: null, error: { message: `${table} is down` } } : { data: rows, error: null };
      const query = {
        select: () => query,
        eq(column: string, value: unknown) {
          rows = rows.filter((row) => row[column] === value);
          return query;
        },
        order: () => query,
        range: (from: number, to: number) => {
          rows = rows.slice(from, to + 1);
          return Promise.resolve(result());
        },
        limit(count: number) {
          rows = rows.slice(0, count);
          return Promise.resolve(result());
        },
        maybeSingle() {
          const out = result();
          return Promise.resolve({ data: out.data ? (out.data[0] ?? null) : null, error: out.error });
        },
      };
      return query;
    },
  };
  return { client: client as unknown as SupabaseClient, reads };
}

const ADA = "ada-id";
const BO = "bo-id";

function profile(id: string, username: string, extra: Row = {}): Row {
  return { id, username, is_test: false, leaderboard_opt_in: false, ...extra };
}

/** Ada invited five. Three of them added a card; g3 added two. */
function tables(extra: Partial<Tables> = {}): Tables {
  return {
    profiles: [profile(ADA, "ada", { leaderboard_opt_in: true }), profile(BO, "bo")],
    invites: [
      { id: "i1", inviter_id: ADA, invitee_id: "g1" },
      { id: "i2", inviter_id: ADA, invitee_id: "g2" },
      { id: "i3", inviter_id: ADA, invitee_id: "g3" },
      { id: "i4", inviter_id: ADA, invitee_id: "g4" },
      { id: "i5", inviter_id: ADA, invitee_id: "g5" },
      { id: "i6", inviter_id: BO, invitee_id: "h1" },
      { id: "i7", inviter_id: BO, invitee_id: "h2" },
    ],
    cards: [
      { id: "c1", user_id: "g1" },
      { id: "c2", user_id: "g3" },
      { id: "c3", user_id: "g3" },
      { id: "c4", user_id: "g5" },
      { id: "c5", user_id: "h1" },
      { id: "c6", user_id: ADA },
    ],
    ...extra,
  };
}

describe("invites that count: the invited collector added a card", () => {
  it("counts only invited collectors with at least one card", async () => {
    const { client } = fakeClient(tables());
    assert.equal(await qualifiedInviteCount(client, ADA), 3, "g2 and g4 never added a card");
    assert.equal(await qualifiedInviteCount(client, BO), 1);
  });

  it("counts a collector once, however many cards they added", async () => {
    const { client } = fakeClient(tables());
    assert.deepEqual([...(await inviteesWithACard(client, ["g3", "g3", "g2", ""]))], ["g3"]);
  });

  it("is 0 for throwaway signups that added nothing, and for nobody invited", async () => {
    const { client } = fakeClient(tables({ cards: [] }));
    assert.equal(await qualifiedInviteCount(client, ADA), 0);
    assert.equal(await qualifiedInviteCount(client, "nobody"), 0);
    assert.equal(await qualifiedInviteCount(client, ""), 0);
  });

  it("never counts the inviter's own cards", async () => {
    const own = tables();
    own.invites.push({ id: "i8", inviter_id: ADA, invitee_id: ADA });
    assert.equal(await qualifiedInviteCount(fakeClient(own).client, ADA), 3);
  });

  it("throws when a read fails, so a failed read is never a count", async () => {
    await assert.rejects(qualifiedInviteCount(fakeClient(tables(), { failOn: "invites" }).client, ADA));
    await assert.rejects(qualifiedInviteCount(fakeClient(tables(), { failOn: "cards" }).client, ADA));
  });

  it("is what the badge check, the board and the profile all read", () => {
    const badges = readFileSync(join(process.cwd(), "lib/badges/load.ts"), "utf8");
    assert.match(badges, /return await qualifiedInviteCount\(admin, userId\);/);
    assert.doesNotMatch(badges, /\.from\("invites"\)/, "no raw invites count left in the badge check");
    const board = readFileSync(join(process.cwd(), "lib/leaderboard/load.ts"), "utf8");
    assert.match(board, /usersWithACard\(admin, invites\.map\(\(invite\) => invite\.inviteeId\)\)/);
    assert.match(board, /optedIn, inviteesWithCard, month, now/);
  });
});

describe("who sees a profile's invited count", () => {
  it("shows an opted-in collector's count to another collector and to a signed-out visitor", async () => {
    const { client } = fakeClient(tables());
    assert.deepEqual(await readInvitedCount(client, { username: "ada" }, BO), { username: "ada", count: 3 });
    assert.deepEqual(await readInvitedCount(client, { username: "ada" }, null), { username: "ada", count: 3 });
    assert.deepEqual(await readInvitedCount(client, { username: "Ada" }, null), { username: "ada", count: 3 });
  });

  it("hides an opted-out collector's count from another collector", async () => {
    const { client, reads } = fakeClient(tables());
    assert.equal(await readInvitedCount(client, { username: "bo" }, ADA), null);
    assert.deepEqual(reads, ["profiles"], "the hidden count is never read");
  });

  it("hides an opted-out collector's count from a signed-out visitor", async () => {
    const { client, reads } = fakeClient(tables());
    assert.equal(await readInvitedCount(client, { username: "bo" }, null), null);
    assert.deepEqual(reads, ["profiles"]);
  });

  it("always shows the owner their own count, opted in or not", async () => {
    const { client } = fakeClient(tables());
    assert.deepEqual(await readInvitedCount(client, { userId: BO }, BO), { username: "bo", count: 1 }, "own profile page");
    assert.deepEqual(await readInvitedCount(client, { username: "bo" }, BO), { username: "bo", count: 1 }, "own public page");
    assert.deepEqual(await readInvitedCount(client, { userId: ADA }, ADA), { username: "ada", count: 3 });
  });

  it("treats a missing or null opt-in as off", async () => {
    const data = tables();
    data.profiles = [{ id: ADA, username: "ada", is_test: false, leaderboard_opt_in: null }, { id: BO, username: "bo" }];
    const { client } = fakeClient(data);
    assert.equal(await readInvitedCount(client, { username: "ada" }, null), null);
    assert.equal(await readInvitedCount(client, { username: "bo" }, null), null);
  });

  it("decides from the rule alone", () => {
    assert.equal(invitedCountVisible({ optedIn: true, ownerId: ADA, viewerId: null }), true);
    assert.equal(invitedCountVisible({ optedIn: true, ownerId: ADA, viewerId: BO }), true);
    assert.equal(invitedCountVisible({ optedIn: false, ownerId: ADA, viewerId: BO }), false);
    assert.equal(invitedCountVisible({ optedIn: false, ownerId: ADA, viewerId: null }), false);
    assert.equal(invitedCountVisible({ optedIn: false, ownerId: ADA, viewerId: undefined }), false);
    assert.equal(invitedCountVisible({ optedIn: false, ownerId: ADA, viewerId: "" }), false);
    assert.equal(invitedCountVisible({ optedIn: false, ownerId: ADA, viewerId: ADA }), true);
    assert.equal(invitedCountVisible({ optedIn: true, ownerId: "", viewerId: "" }), false);
  });

  it("shows nothing for a test or review account, even to its owner and even opted in", async () => {
    const data = tables();
    data.profiles = [
      profile("t1", "qa_fixture", { leaderboard_opt_in: true }),
      profile("t2", "flagged", { is_test: true, leaderboard_opt_in: true }),
      profile("t3", "slabhold_review", { leaderboard_opt_in: true }),
    ];
    const { client } = fakeClient(data);
    assert.equal(await readInvitedCount(client, { username: "qa_fixture" }, null), null);
    assert.equal(await readInvitedCount(client, { userId: "t2" }, "t2"), null);
    assert.equal(await readInvitedCount(client, { username: "slabhold_review" }, null), null);
  });

  it("shows nothing for an unknown profile, a signed-out own page, or a failed read", async () => {
    const { client } = fakeClient(tables());
    assert.equal(await readInvitedCount(client, { username: "nobody" }, null), null);
    assert.equal(await readInvitedCount(client, { username: "" }, null), null);
    assert.equal(await readInvitedCount(client, { userId: null }, null), null);
    assert.equal(await readInvitedCount(fakeClient(tables(), { failOn: "profiles" }).client, { username: "ada" }, null), null);
    assert.equal(await readInvitedCount(fakeClient(tables(), { failOn: "invites" }).client, { username: "ada" }, null), null);
    assert.equal(await readInvitedCount(fakeClient(tables(), { failOn: "cards" }).client, { username: "ada" }, null), null);
  });

  it("returns the count and the handle only, never who was invited", async () => {
    const { client } = fakeClient(tables());
    const result = await readInvitedCount(client, { username: "ada" }, null);
    assert.deepEqual(Object.keys(result ?? {}).sort(), ["count", "username"]);
  });

  it("is read on the server with the session's viewer, on both profile pages", () => {
    const loader = readFileSync(join(process.cwd(), "lib/invites/profile-count.ts"), "utf8");
    assert.match(loader, /^import "server-only";/);
    assert.match(loader, /return readInvitedCount\(admin, target, viewerId\);/);
    const other = readFileSync(join(process.cwd(), "app/(app)/u/[username]/page.tsx"), "utf8");
    assert.match(other, /getAuthUserId\(\)/);
    assert.match(other, /loadInvitedCount\(\{ username \}, viewerId\)/);
    const own = readFileSync(join(process.cwd(), "app/(app)/profile/page.tsx"), "utf8");
    assert.match(own, /const viewerId = await getAuthUserId\(\);/);
    assert.match(own, /loadInvitedCount\(\{ userId: viewerId \}, viewerId\)/);
  });
});
