import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { SportsCard } from "@/lib/types";
import { earlyCards } from "./early-cards";

const client = (userId: string | null) =>
  ({ auth: { getSession: async () => ({ data: { session: userId ? { user: { id: userId } } : null } }) } }) as unknown as SupabaseClient;
const card = { id: "card-1" } as SportsCard;

describe("the collection read that starts with the app", () => {
  it("reads the session's own cards once, and hands them over once", async () => {
    const reads: string[] = [];
    const early = earlyCards(async () => client("me"), async (_client, id) => (reads.push(id), [card]));
    early.start();
    early.start();
    assert.deepEqual(await early.take("me"), [card]);
    assert.equal(await early.take("me"), null, "the next read is a fresh one");
    early.start();
    assert.equal(await early.take("me"), null);
    assert.deepEqual(reads, ["me"]);
  });

  it("never hands one account's cards to another", async () => {
    const early = earlyCards(async () => client("someone-else"), async () => [card]);
    early.start();
    assert.equal(await early.take("me"), null);
  });

  it("gives nothing when it was not started, nobody is signed in, or the read fails", async () => {
    assert.equal(await earlyCards(async () => client("me"), async () => [card]).take("me"), null);
    const out = earlyCards(async () => client(null), async () => assert.fail("no session, no read"));
    out.start();
    assert.equal(await out.take("me"), null);
    const failed = earlyCards(async () => client("me"), async () => Promise.reject(new Error("offline")));
    failed.start();
    assert.equal(await failed.take("me"), null);
  });

  it("is thrown away once a card changes, so a card added early is never lost", async () => {
    const early = earlyCards(async () => client("me"), async () => [card]);
    early.start();
    early.drop();
    assert.equal(await early.take("me"), null);
  });

  it("starts from the provider before the feed is ready, only with a session on this device", () => {
    const provider = readFileSync(join(process.cwd(), "components/collection-provider.tsx"), "utf8");
    assert.match(provider, /if \(sessionHinted\(\)\) early\.start\(\);/);
    assert.equal(provider.match(/early\.drop\(\);/g)?.length, 3, "add, edit and remove");
    assert.match(provider, /\(await early\.take\(userId\)\) \?\? loadUserCards\(client, userId\)/);
  });
});
