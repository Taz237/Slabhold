import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { describe, it } from "node:test";
import { pathToFileURL } from "node:url";
import { buildQueryKey } from "@/lib/comps/query-key";
import { filterPriceOutliers } from "@/lib/comps/stats";
import type { SoldCompCard } from "@/lib/comps/types";
import { fallbackSales, type CachedCompRow } from "@/lib/value/price-batch";
import type { PriceContext } from "@/lib/value/price-context";

/**
 * Fix 7: saved and borrowed batches get the same price-outlier pass as a
 * fresh answer, after title matching. Each batch has one wild high and one
 * wild low sale. Dates are fixed; titles are made up; nothing is fetched.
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

const hookFlag = "__slabholdBorrowedOutlierHook";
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
const FRESH = new Date(NOW.getTime() - 10 * DAY_MS).toISOString();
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

const CLEAN = [100, 104, 108, 112, 116, 120];
const WILD_LOW = 9;
const WILD_HIGH = 950;

function batch(queryKey: string, prefix: string, prices: readonly number[]): CacheRow[] {
  return prices.map((price, index) => cacheRow(queryKey, `${prefix}-${index}`, price, FRESH));
}

describe("saved and borrowed sales get the price-outlier pass", () => {
  it("drops a wild high and a wild low sale from this card's own saved batch", async () => {
    const ownKey = buildQueryKey(CARD);
    const context = await read([], batch(ownKey, "own", [WILD_LOW, ...CLEAN, WILD_HIGH]));
    assert.deepEqual(prices(context), CLEAN);
  });

  it("drops a wild high and a wild low sale from a borrowed copy's batch", async () => {
    const ownKey = buildQueryKey(CARD);
    const copy = publicRow({ id: "card-copy", user_id: "user-2", condition_type: "raw" });
    const key = await copyKey(copy);
    const context = await read(
      [copy],
      [cacheRow(ownKey, "own", 110, FRESH), ...batch(key, "copy", [WILD_LOW, ...CLEAN, WILD_HIGH])],
    );
    assert.deepEqual(prices(context), [...CLEAN, 110].sort((a, b) => a - b));
  });

  it("drops a wild high and a wild low sale from a similar card's batch", async () => {
    const ownKey = buildQueryKey(CARD);
    const cousin = publicRow({ id: "card-graded", user_id: "user-3", condition_type: "graded" });
    const key = await copyKey(cousin);
    const graded = { grader: "PSA", grade: "10" };
    const context = await read(
      [cousin],
      [
        cacheRow(ownKey, "own", 42, FRESH),
        ...[WILD_LOW, ...CLEAN, WILD_HIGH].map((price, index) =>
          cacheRow(key, `cousin-${index}`, price, FRESH, graded),
        ),
      ],
      [{ id: "user-3", username: "graded_cards" }],
    );
    assert.deepEqual(
      context.cousins.map((item) => item.sales.map((sale) => sale.price).sort((a, b) => a - b)),
      [CLEAN],
    );
  });

  it("fallbackSales runs the pass before the owner's flags, like the card page", () => {
    const rows = batch("any-key", "row", [WILD_LOW, ...CLEAN, WILD_HIGH]);
    const kept = fallbackSales(CARD, rows, new Set(["row-1"]));
    assert.deepEqual(
      kept.map((sale) => sale.price).sort((a, b) => a - b),
      CLEAN.slice(1),
    );
  });

  it("leaves a small saved batch exactly as the existing pass does", async () => {
    const ownKey = buildQueryKey(CARD);
    const expected = filterPriceOutliers([{ price: 100 }, { price: 900 }]).map((sale) => sale.price);
    const context = await read([], batch(ownKey, "own", [100, 900]));
    assert.deepEqual(prices(context), expected);
    assert.deepEqual(prices(context), [100, 900]);
  });
});
