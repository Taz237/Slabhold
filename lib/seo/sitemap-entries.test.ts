import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildSitemapEntries,
  readSitemapSource,
  SITEMAP_URL_LIMIT,
  type SitemapCard,
  type SitemapProfile,
} from "./sitemap-entries";

const ORIGIN = "https://slabhold.app";

const real: SitemapProfile = { id: "u1", username: "cardguy" };
const qa: SitemapProfile = { id: "u2", username: "qa_tester" };
const review: SitemapProfile = { id: "u3", username: "slabhold_review" };
const flagged: SitemapProfile = { id: "u4", username: "looksreal", isTest: true };

function card(id: string, userId: string, isPublic: boolean | null = true): SitemapCard {
  return { id, userId, isPublic, updatedAt: "2026-11-01T00:00:00Z" };
}

function urls(profiles: SitemapProfile[], cards: SitemapCard[], limit?: number) {
  return buildSitemapEntries({ origin: ORIGIN, profiles, cards, limit }).map((entry) => entry.url);
}

describe("sitemap entries", () => {
  it("lists the landing page and the leaderboard first", () => {
    const list = urls([], []);
    assert.deepEqual(list.slice(0, 2), [`${ORIGIN}/`, `${ORIGIN}/leaderboard`]);
  });

  it("lists a real collector's profile, collection and public card", () => {
    const list = urls([real], [card("c1", "u1")]);
    assert.ok(list.includes(`${ORIGIN}/u/cardguy`));
    assert.ok(list.includes(`${ORIGIN}/u/cardguy/collection`));
    assert.ok(list.includes(`${ORIGIN}/u/cardguy/cards/c1`));
  });

  it("never lists a private card", () => {
    const list = urls(
      [real],
      [card("public1", "u1", true), card("private1", "u1", false), card("unknown1", "u1", null)],
    );
    assert.ok(list.some((url) => url.endsWith("/cards/public1")));
    assert.equal(list.some((url) => url.includes("private1")), false);
    assert.equal(list.some((url) => url.includes("unknown1")), false);
  });

  it("has no collection page for a collector with only private cards", () => {
    const list = urls([real], [card("private1", "u1", false)]);
    assert.ok(list.includes(`${ORIGIN}/u/cardguy`));
    assert.equal(list.includes(`${ORIGIN}/u/cardguy/collection`), false);
  });

  it("leaves out test, QA and review accounts and their cards", () => {
    const list = urls(
      [real, qa, review, flagged],
      [card("c1", "u1"), card("c2", "u2"), card("c3", "u3"), card("c4", "u4")],
    );
    for (const hidden of ["qa_tester", "slabhold_review", "looksreal", "c2", "c3", "c4"]) {
      assert.equal(list.some((url) => url.includes(hidden)), false, hidden);
    }
    assert.ok(list.includes(`${ORIGIN}/u/cardguy/cards/c1`));
  });

  it("leaves out a card whose owner is not known", () => {
    const list = urls([real], [card("orphan", "nobody")]);
    assert.equal(list.some((url) => url.includes("orphan")), false);
  });

  it("lists a player page once for players on listed public cards", () => {
    const list = urls(
      [real],
      [
        { ...card("c1", "u1"), player: "Malik Nabers", sport: "Football" },
        { ...card("c2", "u1"), player: "Malik Nabers", sport: "Football" },
      ],
    );
    assert.equal(list.filter((url) => url === `${ORIGIN}/p/malik-nabers`).length, 1);
  });

  it("has no player page from a private card or a test account's card", () => {
    const list = urls(
      [real, qa],
      [
        { ...card("c1", "u1", false), player: "Malik Nabers", sport: "Football" },
        { ...card("c2", "u2"), player: "Jayden Daniels", sport: "Football" },
        { ...card("c3", "u1"), player: "", sport: "Football" },
      ],
    );
    assert.equal(list.some((url) => url.includes("/p/")), false);
  });

  it("caps the list at 5,000 URLs", () => {
    assert.equal(SITEMAP_URL_LIMIT, 5000);
    const cards = Array.from({ length: 6000 }, (_, index) => card(`c${index}`, "u1"));
    const list = urls([real], cards);
    assert.equal(list.length, 5000);
    assert.equal(new Set(list).size, 5000);
    assert.equal(urls([real], cards, 10).length, 10);
  });
});

type Row = Record<string, unknown>;

/** Tiny stand-in for the Supabase reader: one table, paged with range(). */
function fakeClient(tables: Record<string, Row[]>, failSelect?: (table: string, columns: string) => boolean) {
  const calls: { table: string; columns: string }[] = [];
  return {
    calls,
    from(table: string) {
      let columns = "";
      const query = {
        select(value: string) {
          columns = value;
          calls.push({ table, columns });
          return query;
        },
        order() {
          return query;
        },
        range(from: number, to: number) {
          if (failSelect?.(table, columns)) {
            return Promise.resolve({ data: null, error: { message: `column ${columns} does not exist` } });
          }
          return Promise.resolve({ data: (tables[table] ?? []).slice(from, to + 1), error: null });
        },
      };
      return query;
    },
  };
}

describe("sitemap source read", () => {
  it("reads cards only from public_cards and keeps the public flag", async () => {
    const client = fakeClient({
      profiles: [{ id: "u1", username: "cardguy", is_test: false }],
      public_cards: [
        { id: "c1", user_id: "u1", is_public: true, updated_at: "2026-11-01T00:00:00Z" },
        { id: "c2", user_id: "u1", is_public: false, updated_at: null },
      ],
    });
    const source = await readSitemapSource(client);
    assert.equal(client.calls.some((call) => call.table === "cards"), false);
    assert.deepEqual(source.profiles, [{ id: "u1", username: "cardguy", isTest: false }]);
    assert.equal(source.cards.length, 2);
    assert.ok(client.calls.some((call) => call.table === "public_cards" && call.columns.includes("player")));
    const list = buildSitemapEntries({ origin: ORIGIN, ...source }).map((entry) => entry.url);
    assert.ok(list.includes(`${ORIGIN}/u/cardguy/cards/c1`));
    assert.equal(list.some((url) => url.includes("c2")), false);
  });

  it("still reads handles when profiles has no is_test column", async () => {
    const client = fakeClient(
      { profiles: [{ id: "u2", username: "qa_tester" }, { id: "u1", username: "cardguy" }], public_cards: [] },
      (table, columns) => table === "profiles" && columns.includes("is_test"),
    );
    const source = await readSitemapSource(client);
    assert.equal(source.profiles.length, 2);
    const list = buildSitemapEntries({ origin: ORIGIN, ...source }).map((entry) => entry.url);
    assert.ok(list.includes(`${ORIGIN}/u/cardguy`));
    assert.equal(list.some((url) => url.includes("qa_tester")), false);
  });

  it("returns nothing when there is no client or a read fails", async () => {
    assert.deepEqual(await readSitemapSource(null), { profiles: [], cards: [] });
    const client = fakeClient({}, () => true);
    assert.deepEqual(await readSitemapSource(client), { profiles: [], cards: [] });
  });
});
