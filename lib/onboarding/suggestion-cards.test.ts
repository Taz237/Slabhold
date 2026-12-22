import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { groupSuggestionCards, loadSuggestionCards, withCardsFirst } from "./suggestion-cards";

const row = (id: string, user_id: string, image_url: string | null = `https://x/${id}.jpg`) => ({ id, user_id, image_url });

/** Records the read; answers with `rows` or an error. */
function fakeSupabase(answer: { data?: unknown; error?: unknown }) {
  const calls: [string, ...unknown[]][] = [];
  const query: Record<string, unknown> = {};
  for (const name of ["select", "in", "not", "order"]) query[name] = (...args: unknown[]) => (calls.push([name, ...args]), query);
  query.limit = async (...args: unknown[]) => (calls.push(["limit", ...args]), { data: answer.data ?? null, error: answer.error ?? null });
  return { calls, client: { from: (table: string) => (calls.push(["from", table]), query) } as never };
}

describe("cards under suggested collectors", () => {
  it("keeps the four newest photographed cards for each collector", () => {
    const grouped = groupSuggestionCards([row("1", "a"), row("2", "b"), row("3", "a"), row("4", "a", " "), row("5", "a"), row("6", "a"), row("7", "a"), row("8", "b", null)]);
    assert.deepEqual(grouped.get("a")?.map((card) => card.id), ["1", "3", "5", "6"]);
    assert.deepEqual(grouped.get("b")?.map((card) => card.id), ["2"]);
  });

  it("reads public cards only, once for the whole list", async () => {
    const { calls, client } = fakeSupabase({ data: [row("1", "a")] });
    const found = await loadSuggestionCards(client, ["a", "b"]);
    assert.equal(found.get("a")?.length, 1);
    assert.deepEqual(calls.filter(([name]) => name === "from"), [["from", "public_cards"]]);
    assert.deepEqual(calls.find(([name]) => name === "in"), ["in", "user_id", ["a", "b"]]);
  });

  it("reads nothing for an empty list, and a failed read just means no cards", async () => {
    const empty = fakeSupabase({});
    assert.equal((await loadSuggestionCards(empty.client, [])).size, 0);
    assert.equal(empty.calls.length, 0);
    assert.equal((await loadSuggestionCards(fakeSupabase({ error: { message: "no" } }).client, ["a"])).size, 0);
  });

  it("puts collectors with cards first and keeps our order otherwise", () => {
    const people = ["a", "b", "c", "d"].map((userId) => ({ userId }));
    const cards = groupSuggestionCards([row("1", "d"), row("2", "b")]);
    assert.deepEqual(withCardsFirst(people, cards).map((person) => person.userId), ["b", "d", "a", "c"]);
  });
});
