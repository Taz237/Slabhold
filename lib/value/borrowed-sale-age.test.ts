import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { describe, it } from "node:test";
import { pathToFileURL } from "node:url";
import { buildQueryKey } from "@/lib/comps/query-key";
import type { SoldCompCard } from "@/lib/comps/types";
import { pickSimilarOffer } from "@/lib/value/price-fallback";
import { BORROWED_SALE_MAX_AGE_DAYS, type CachedCompRow } from "@/lib/value/price-batch";
import type { PriceContext } from "@/lib/value/price-context";

/**
 * Fix 6: a sale borrowed from another card's saved batch counts only for 90 days.
 * The card's own batch is not part of that limit. Dates are fixed so the clock
 * never decides the result. Titles are made up; nothing is fetched.
 */

const nodeRequire = createRequire(import.meta.url);
const serverOnlyEmpty = pathToFileURL(
  nodeRequire.resolve("server-only").replace(/index\.js$/, "empty.js"),
).href;

type ResolveHook = (
  specifier: string,
  context: object,
  nextResolve: (specifier: string, context: object) => { url: string },
) => { url: string; shortCircuit?: boolean };

const registerHooks = (
  nodeRequire("node:module") as { registerHooks?: (hooks: { resolve: ResolveHook }) => void }
).registerHooks;

if (!registerHooks) {
  throw new Error("node:module registerHooks is required to import server-only modules in tests");
}

const hookFlag = "__slabholdBorrowedSaleAgeHook";
if (!(globalThis as Record<string, unknown>)[hookFlag]) {
  (globalThis as Record<string, unknown>)[hookFlag] = true;
  registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === "server-only") return { url: serverOnlyEmpty, shortCircuit: true };
      return nextResolve(specifier, context);
    },
  });
}

const NOW = new Date("2026-12-14T15:30:00.000Z");
const DAY_MS = 24 * 60 * 60 * 1000;
/** A sale this old still counts. One millisecond older does not. */
const EXACTLY_90 = new Date(NOW.getTime() - 90 * DAY_MS).toISOString();
const PAST_90 = new Date(NOW.getTime() - 90 * DAY_MS - 1).toISOString();
const FRESH = new Date(NOW.getTime() - 10 * DAY_MS).toISOString();
const OLD = new Date(NOW.getTime() - 200 * DAY_MS).toISOString();
const FETCHED = "2026-12-14T12:00:00.000Z";

const RAW_TITLE = "2011 Slabhold Casey Hold Pink #12";
const GRADED_TITLE = "2011 Slabhold Casey Hold Pink #12 PSA 10";

const CARD: SoldCompCard = {
  id: "card-own",
  playerName: "Casey Hold",
  year: 2011,
  yearLabel: "2011",
  setBrand: "Slabhold",
  cardNumber: "12",
  parallel: "Pink",
  conditionType: "raw",
  grade: "Raw",
};

type PublicRow = {
  id: string;
  user_id: string;
  player: string;
  year: number;
  year_label: string;
  set: string;
  set_name: string;
  grade: string;
  grader?: string | null;
  parallel: string;
  card_number: string;
  condition_type: "raw" | "graded";
};

type CacheRow = CachedCompRow & { query_key: string };

function publicRow(partial: Pick<PublicRow, "id" | "user_id" | "condition_type"> & Partial<PublicRow>): PublicRow {
  return {
    player: CARD.playerName,
    year: CARD.year,
    year_label: CARD.yearLabel ?? "2011",
    set: CARD.setBrand,
    set_name: CARD.setBrand,
    grade: partial.condition_type === "graded" ? "10" : "Raw",
    grader: partial.condition_type === "graded" ? "PSA" : null,
    parallel: CARD.parallel ?? "Pink",
    card_number: CARD.cardNumber ?? "12",
    ...partial,
  };
}

function cacheRow(
  queryKey: string,
  itemId: string,
  price: number,
  soldAt: string | null,
  extra?: Partial<CachedCompRow>,
): CacheRow {
  return {
    query_key: queryKey,
    item_id: itemId,
    title: extra?.grader ? GRADED_TITLE : RAW_TITLE,
    price,
    currency: "USD",
    sold_at: soldAt,
    grader: null,
    grade: null,
    url: "",
    fetched_at: FETCHED,
    ...extra,
  };
}

function fakeDb(
  publicRows: readonly PublicRow[],
  cacheRows: readonly CacheRow[],
  profiles: readonly { id: string; username: string }[] = [],
  flags: readonly { card_id: string; user_id: string; item_id: string }[] = [],
) {
  return {
    from(table: string) {
      let keys: string[] | null = null;
      const builder = {
        select() {
          return builder;
        },
        ilike() {
          return builder;
        },
        gte() {
          return builder;
        },
        lte() {
          return builder;
        },
        eq() {
          return builder;
        },
        order() {
          return builder;
        },
        limit() {
          return builder;
        },
        in(column: string, values: readonly string[]) {
          if (column === "query_key" || column === "id" || column === "card_id") keys = [...values];
          return builder;
        },
        then(
          resolve: (value: { data: unknown; error: null }) => unknown,
          reject?: (reason: unknown) => unknown,
        ) {
          let data: unknown[] = [];
          if (table === "public_cards") data = [...publicRows];
          else if (table === "sold_comps_cache") {
            data = cacheRows.filter((row) => !keys || keys.includes(row.query_key));
          }           else if (table === "profiles") {
            data = profiles.filter((row) => !keys || keys.includes(row.id));
          } else if (table === "comp_flags") {
            data = flags.filter((row) => !keys || keys.includes(row.card_id));
          }
          return Promise.resolve({ data, error: null }).then(resolve, reject);
        },
      };
      return builder;
    },
  };
}

async function copyKey(row: PublicRow): Promise<string> {
  const { publicCardQueryKey } = await import("@/lib/comps/public");
  return publicCardQueryKey(row);
}

async function read(
  publicRows: readonly PublicRow[],
  cacheRows: readonly CacheRow[],
  profiles: readonly { id: string; username: string }[] = [],
  flags: readonly { card_id: string; user_id: string; item_id: string }[] = [],
): Promise<PriceContext> {
  const { readPriceContext } = await import("@/lib/value/price-context");
  return readPriceContext(CARD, "user-1", fakeDb(publicRows, cacheRows, profiles, flags), NOW);
}

function prices(context: PriceContext): number[] {
  return context.sales.map((sale) => sale.price).sort((a, b) => a - b);
}

describe("borrowed sales older than 90 days", () => {
  it("drops an old copy sale and keeps a fresh one, and this card's own old sale steps aside for it", async () => {
    const ownKey = buildQueryKey(CARD);
    const copy = publicRow({ id: "card-copy", user_id: "user-2", condition_type: "raw" });
    const key = await copyKey(copy);
    const context = await read(
      [copy],
      [
        cacheRow(ownKey, "own-old", 42, OLD),
        cacheRow(ownKey, "own-undated", 11, null),
        cacheRow(key, "copy-old", 99, OLD),
        cacheRow(key, "copy-fresh", 40, FRESH),
      ],
    );
    assert.deepEqual(prices(context), [11, 40]);
  });

  it("keeps a borrowed sale exactly 90 days old and drops one a moment older", async () => {
    const ownKey = buildQueryKey(CARD);
    const copy = publicRow({ id: "card-copy", user_id: "user-2", condition_type: "raw" });
    const key = await copyKey(copy);
    const context = await read(
      [copy],
      [
        cacheRow(ownKey, "own", 42, FRESH),
        cacheRow(key, "edge", 55, EXACTLY_90),
        cacheRow(key, "over", 77, PAST_90),
      ],
    );
    assert.equal(BORROWED_SALE_MAX_AGE_DAYS, 90);
    const got = prices(context);
    assert.equal(got.includes(55), true, "a sale exactly 90 days old still counts");
    assert.equal(got.includes(77), false, "a sale 90 days and 1 millisecond old does not count");
    assert.deepEqual(got, [42, 55]);
  });

  it("drops a borrowed sale with a missing or unreadable sold date", async () => {
    const ownKey = buildQueryKey(CARD);
    const copy = publicRow({ id: "card-copy", user_id: "user-2", condition_type: "raw" });
    const key = await copyKey(copy);
    const context = await read(
      [copy],
      [
        cacheRow(ownKey, "own", 42, FRESH),
        cacheRow(key, "missing", 33, null),
        cacheRow(key, "blank", 34, "   "),
        cacheRow(key, "bad", 22, "not-a-date"),
        cacheRow(key, "fresh", 40, FRESH),
      ],
    );
    assert.deepEqual(prices(context), [40, 42]);
  });

  it("lets a copy with only old sales add nothing, and keeps this card's own sale", async () => {
    const ownKey = buildQueryKey(CARD);
    const copy = publicRow({ id: "card-copy", user_id: "user-2", condition_type: "raw" });
    const key = await copyKey(copy);
    const context = await read(
      [copy],
      [
        cacheRow(ownKey, "own-old", 42, OLD),
        cacheRow(key, "copy-old", 99, OLD),
        cacheRow(key, "copy-missing", 33, null),
      ],
    );
    assert.deepEqual(prices(context), [42]);
  });

  it("still drops a flagged fresh copy sale and still keeps one row when the item id matches", async () => {
    const ownKey = buildQueryKey(CARD);
    const copy = publicRow({ id: "card-copy", user_id: "user-2", condition_type: "raw" });
    const key = await copyKey(copy);
    const context = await read(
      [copy],
      [
        cacheRow(ownKey, "same", 42, FRESH),
        cacheRow(key, "same", 42, FRESH),
        cacheRow(key, "flagged", 44, FRESH),
        cacheRow(key, "copy-old", 99, OLD),
      ],
      [],
      [{ card_id: "card-own", user_id: "user-1", item_id: "flagged" }],
    );
    assert.deepEqual(prices(context), [42]);
  });

  it("drops an old cousin sale and does not offer a cousin that has only old sales", async () => {
    const ownKey = buildQueryKey(CARD);
    const stale = publicRow({ id: "card-stale", user_id: "user-2", condition_type: "graded" });
    const mixed = publicRow({ id: "card-mixed", user_id: "user-3", condition_type: "graded" });
    const staleKey = await copyKey(stale);
    const mixedKey = await copyKey(mixed);
    const graded = { grader: "PSA", grade: "10" };
    const context = await read(
      [stale, mixed],
      [
        cacheRow(ownKey, "own", 42, FRESH),
        cacheRow(staleKey, "stale-old", 18, OLD, graded),
        cacheRow(mixedKey, "mixed-old", 61, OLD, graded),
        cacheRow(mixedKey, "mixed-fresh", 70, FRESH, graded),
      ],
      [
        { id: "user-2", username: "stale_cards" },
        { id: "user-3", username: "mixed_cards" },
      ],
    );
    assert.deepEqual(prices(context), [42]);
    assert.deepEqual(
      context.cousins.map((cousin) => ({
        id: cousin.id,
        prices: cousin.sales.map((sale) => sale.price).sort((a, b) => a - b),
      })),
      [{ id: "card-mixed", prices: [70] }],
    );
    const offer = pickSimilarOffer(CARD, context.cousins);
    assert.equal(offer?.href.endsWith("/cards/card-mixed"), true);
    assert.equal(offer?.priceText.includes("61"), false);
    assert.equal(offer?.priceText.includes("18"), false);
    assert.match(offer?.priceText ?? "", /\$70\.00/);
  });
});
