import "@/lib/test/server-only-stub";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { publicCardQueryKey } from "@/lib/comps/public";
import { buildQueryKey } from "@/lib/comps/query-key";
import type { SoldCompCard } from "@/lib/comps/types";

/**
 * A card's price read looks at the player's other public cards. Only the same
 * card, or one close enough to offer beside it, can count, so only those are
 * read, and the reads that don't need each other run together.
 */
const NOW = new Date("2026-12-28T00:00:00.000Z");
const CARD: SoldCompCard = {
  id: "mine", playerName: "Dax Morrow", year: 2024, yearLabel: "2024-25", setBrand: "Panini Prizm", cardNumber: "20", parallel: "Base", conditionType: "raw",
};
const row = (id: string, change: Record<string, unknown> = {}) => ({
  id, user_id: `owner-${id}`, player: "Dax Morrow", year: 2024, year_label: "2024-25", set: "Panini Prizm", set_name: "Panini Prizm",
  grade: null, grader: null, parallel: "Base", card_number: "20", serial_run: null, is_auto: false, is_relic: false, condition_type: "raw", grade_qualifier: null, ...change,
});
const COPY = row("copy");
const LAST_YEAR = row("last-year", { year: 2023, year_label: "2023-24" });
const OTHERS = [row("silver", { parallel: "Silver" }), row("other-number", { card_number: "21" }), row("other-set", { set: "Donruss", set_name: "Donruss" })];

const sale = (key: string, id: string, price: number, season = "2024-25") => ({
  query_key: key, item_id: id, title: `${season} Panini Prizm Dax Morrow #20`, price, currency: "USD", sold_at: "2026-12-20T00:00:00.000Z",
  grader: null, grade: null, url: "", fetched_at: "2026-12-21T00:00:00.000Z",
});

function database(related: readonly ReturnType<typeof row>[]) {
  const reads: { table: string; values: string[] }[] = [];
  let open = 0;
  let together = 0;
  const saved = [
    sale(buildQueryKey(CARD), "own", 10),
    ...related.map((item, index) => sale(publicCardQueryKey(item), item.id, 11 + index, item.year_label)),
  ];
  const tables: Record<string, Record<string, unknown>[]> = {
    public_cards: [...related], sold_comps_cache: saved, comp_flags: [], profiles: related.map((item) => ({ id: item.user_id, username: item.id.replace("-", "_") })),
  };
  const db = {
    from(table: string) {
      const read = { table, values: [] as string[] };
      let rows = tables[table] ?? [];
      const builder: Record<string, unknown> = {
        in(column: string, values: readonly string[]) {
          read.values = [...values];
          rows = rows.filter((item) => values.includes(String(item[column])));
          return builder;
        },
        then(resolve: (value: unknown) => unknown) {
          reads.push(read);
          open += 1;
          together = Math.max(together, open);
          return new Promise((done) => setTimeout(done, 5)).then(() => {
            open -= 1;
            return resolve({ data: rows, error: null });
          });
        },
      };
      for (const name of ["select", "ilike", "gte", "lte", "order", "limit"]) builder[name] = () => builder;
      return builder;
    },
  };
  return { db, reads, together: () => together };
}

describe("which cards a price read looks at", () => {
  it("reads the same card and a similar one, and nothing for the player's other cards", async () => {
    const { readPriceContext } = await import("./price-context");
    const { db, reads } = database([COPY, LAST_YEAR, ...OTHERS]);
    const context = await readPriceContext(CARD, "me", db, NOW);
    assert.deepEqual(context.sales.map((item) => item.price), [10, 11]);
    assert.deepEqual(context.cousins.map((item) => [item.id, item.username]), [["last-year", "last_year"]]);

    const sold = new Set(reads.filter((read) => read.table === "sold_comps_cache").flatMap((read) => read.values));
    assert.deepEqual(sold, new Set([buildQueryKey(CARD), publicCardQueryKey(COPY), publicCardQueryKey(LAST_YEAR)]));
    assert.deepEqual(reads.find((read) => read.table === "comp_flags")?.values, ["mine", "copy", "last-year"]);
    assert.deepEqual(reads.find((read) => read.table === "profiles")?.values, ["owner-last-year"]);
  });

  it("gives the same answer whether or not the player's other cards exist", async () => {
    const { readPriceContext } = await import("./price-context");
    const crowded = await readPriceContext(CARD, "me", database([COPY, LAST_YEAR, ...OTHERS]).db, NOW);
    assert.deepEqual(crowded, await readPriceContext(CARD, "me", database([COPY, LAST_YEAR]).db, NOW));
  });

  it("asks for sales, flags and names together, after the one read they depend on", async () => {
    const { readPriceContext } = await import("./price-context");
    const { db, reads, together } = database([COPY, LAST_YEAR]);
    await readPriceContext(CARD, "me", db, NOW);
    assert.equal(reads[0]?.table, "public_cards");
    assert.equal(together(), reads.length - 1);
  });
});
