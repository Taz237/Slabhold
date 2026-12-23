import "@/lib/test/server-only-stub";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loadProductData } from "@/lib/cards/product-data";
import { trawlRow } from "@/lib/test/fake-comps-backend";
import { readPriceCard } from "./read-card";
import { asLookupCard } from "./lookup-card";
import { PRICE_CASES } from "./price-bakeoff-fixtures";
import { sharedCompValue } from "./shared-value";
import { middleFifty } from "./stats";
import type { SoldCompCard } from "./types";

/**
 * The price test (npx tsx --test lib/comps/price-bakeoff.test.ts). Every sale of the right card should
 * count, and no other card's ever should. A missed sale is open: the price stands on fewer sales. A
 * wrong one is a wrong price. The bar is 0 wrong, and MISSED can only go down.
 */
const MISSED = 0;

function grading(title: string): { grader: string | null; grade: string | null } {
  const found = title.match(/\b(PSA|SGC|BGS)\b\D{0,10}(\d+(?:\.\d)?)/);
  return { grader: found?.[1] ?? null, grade: found?.[2] ?? null };
}

async function run(product: boolean) {
  const data = product ? await loadProductData() : null;
  let right = 0;
  const missed: string[] = [];
  const wrong: string[] = [];
  let priced = 0;
  for (const item of PRICE_CASES) {
    const card: SoldCompCard = { id: item.name, ...item.card };
    const match = product ? (await readPriceCard(card, data)).match : asLookupCard(card);
    const all = [...item.yes.map((row) => [...row, true] as const), ...[...item.no, ...(product ? (item.noByList ?? []) : [])].map((row) => [...row, false] as const)];
    const kept = new Set(sharedCompValue(match, all.map(([title, price], index) => trawlRow(`${index}`, title, price, (index % 28) + 1, grading(title)))).sales.map((sale) => Number(sale.itemId)));
    all.forEach(([title, , yes], index) => {
      if (yes && kept.has(index)) right += 1;
      else if (yes) missed.push(`${item.name}: ${title}`);
      else if (kept.has(index)) wrong.push(`${item.name}: ${title}`);
    });
    const want = middleFifty(item.yes.map(([, price]) => price)).median;
    const got = middleFifty(all.filter((_, index) => kept.has(index)).map(([, price]) => price)).median;
    if (kept.size && got === want) priced += 1;
  }
  return { right, missed, wrong, priced, sales: right + missed.length };
}

describe("price bake-off", () => {
  for (const product of [true, false]) {
    it(product ? "with the product lists, as the app runs" : "without them", async () => {
      const score = await run(product);
      console.log(`# Price test${product ? "" : " (no product lists)"}: ${score.right} of ${score.sales} sales right, ${score.missed.length} open, ${score.wrong.length} wrong · exact price on ${score.priced} of ${PRICE_CASES.length} cards`);
      for (const line of score.missed) console.log(`#   open: ${line}`);
      for (const line of score.wrong) console.log(`#   WRONG: ${line}`);
      assert.deepEqual(score.wrong, []);
      if (product) assert.ok(score.missed.length <= MISSED, `${score.missed.length} missed`);
    });
  }
});
