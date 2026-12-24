import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadSocialSnapshot } from "./remote";

/** Any query chain resolves to no rows. Records which tables were read. */
function fakeClient(session: { user: { id: string; email: string } } | null, muted: string[] = []) {
  const tables: string[] = [];
  const empty = { data: [], error: null, count: 0 };
  const chain = (): unknown =>
    new Proxy(function () {}, {
      get(_target, prop) {
        if (prop === "then") return (resolve: (value: unknown) => void) => resolve(empty);
        return () => chain();
      },
      apply: () => chain(),
    });
  const client = {
    auth: { getSession: async () => ({ data: { session } }) },
    from(table: string) {
      tables.push(table);
      return chain();
    },
    rpc: (name: string, args?: { apply_mute?: boolean }) =>
      name === "hidden_author_ids"
        ? Promise.resolve({ data: args?.apply_mute ? muted : [], error: null })
        : chain(),
    storage: { from: () => chain() },
  };
  return { client: client as unknown as SupabaseClient, tables };
}

describe("guest snapshot", () => {
  it("skips inbox reads for a visitor with no session", async () => {
    const { client, tables } = fakeClient(null);
    const snapshot = await loadSocialSnapshot(client);
    assert.equal(snapshot.user, null);
    assert.deepEqual(snapshot.notifications, []);
    assert.deepEqual(snapshot.messages, []);
    for (const table of ["notifications", "messages", "blocks", "mutes"]) {
      assert.equal(tables.includes(table), false, table);
    }
    for (const table of ["posts", "reposts"]) {
      assert.ok(tables.includes(table), table);
    }
    // Replies are read for loaded posts only; with no posts, none at all.
    assert.equal(tables.includes("comments"), false);
    // A visitor has no follow edges of their own, and nobody to read profiles for.
    assert.equal(tables.includes("follows"), false);
    // Public cards are read per screen, never as the whole table.
    assert.equal(tables.includes("public_cards"), false);
  });

  it("reads the feed once when nobody is muted, and again without the muted when someone is", async () => {
    const me = { user: { id: "11111111-1111-4111-8111-111111111111", email: "a@b.c" } };
    const count = (tables: string[], table: string) => tables.filter((name) => name === table).length;
    const plain = fakeClient(me);
    await loadSocialSnapshot(plain.client);
    assert.equal(count(plain.tables, "posts"), 1);
    assert.equal(count(plain.tables, "reposts"), 1);
    const muting = fakeClient(me, ["22222222-2222-4222-8222-222222222222"]);
    await loadSocialSnapshot(muting.client);
    assert.equal(count(muting.tables, "posts"), 2);
    assert.equal(count(muting.tables, "reposts"), 2);
  });

  it("still reads the inbox for a signed-in reader", async () => {
    const { client, tables } = fakeClient({ user: { id: "11111111-1111-4111-8111-111111111111", email: "a@b.c" } });
    await loadSocialSnapshot(client);
    for (const table of ["notifications", "messages", "blocks", "mutes"]) {
      assert.ok(tables.includes(table), table);
    }
  });
});
