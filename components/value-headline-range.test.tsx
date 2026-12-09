import "@/lib/test/server-only-stub";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { addDays } from "@/lib/chart/range";
import { latestSale, type ChartSale } from "@/lib/chart/sales";
import { snapshotDateInNewYork } from "@/lib/collection/totals-shared";
import { valueFromShownSales } from "@/lib/comps/shared-value";
import type { CompListing } from "@/lib/types";

// 1990 Skybox Michael Jordan #41 PSA 6: 46 sales, median $16.38, middle half
// $14.99 to $19.99, and the newest sale is $24.50.
const PRICES = [
  12.0, 12.5, 12.99, 13.25, 13.5, 13.75, 13.99, 14.0, 14.25, 14.5, 14.75,
  14.99, 14.99,
  15.0, 15.25, 15.5, 15.5, 15.75, 15.99, 16.0, 16.0, 16.2,
  16.25, 16.51,
  16.75, 17.0, 17.25, 17.5, 17.99, 18.25, 18.5, 19.0, 19.5,
  19.99, 19.99,
  20.0, 20.5, 21.0, 21.5, 21.99, 22.0, 22.5, 23.0, 23.5, 24.0, 24.5,
];
const LAST = 24.5;
const today = snapshotDateInNewYork();
const lastDate = addDays(today, -1);

const sales: ChartSale[] = PRICES.map((price, index) => ({
  id: `mj-${index}`,
  price,
  // The $24.50 sale is the newest. Every other sale is older.
  date: price === LAST ? lastDate : addDays(today, -(2 + index)),
  grade: "PSA 6",
  source: "eBay",
}));

const comps = sales.map((sale) => ({
  id: sale.id,
  itemId: sale.id,
  title: "1990 Skybox Michael Jordan #41 PSA 6",
  soldPrice: sale.price,
  soldDate: sale.date,
  condition: "PSA 6",
  platform: "eBay",
  url: "https://example.com",
})) as unknown as CompListing[];

describe("Estimated value: the headline sits inside its Low/High bar", () => {
  it("prices the 46 sales at median $16.38, Low $14.99, High $19.99", () => {
    const value = valueFromShownSales(comps);
    assert.equal(value.nSales, 46);
    assert.equal(value.median, 16.38);
    assert.equal(value.low, 14.99);
    assert.equal(value.high, 19.99);
  });
  it("finds the newest sale by date", () => {
    assert.equal(latestSale(sales)?.price, 24.5);
    assert.equal(latestSale([]), null);
  });
});
