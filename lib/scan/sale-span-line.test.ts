import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { filterPriceOutliers } from "@/lib/comps/stats";
import { scanSaleSpanLabel, summarizeSales, type ScanCompResult } from "@/lib/scan/comp";

/**
 * Fix 10 on the scanner sheet: "Based on 12 sales, Sep 1 to Dec 1" counts and
 * dates every sale the value was worked out from, not just the 10 listed.
 * Prices and dates are made up; nothing is fetched.
 */

type Ok = Extract<ScanCompResult, { status: "ok" }>;

function ok(result: ScanCompResult): Ok {
  assert.equal(result.status, "ok");
  return result as Ok;
}

describe("scanner sheet: sale count and dates", () => {
  it("dates all the sales priced, past the 10 listed", () => {
    const sales = [
      { price: 50, soldAt: "2026-09-01T00:00:00.000Z" },
      { price: 51, soldAt: "2026-09-08T00:00:00.000Z" },
      ...Array.from({ length: 10 }, (_, index) => ({
        price: 52 + index,
        soldAt: `2026-11-${String(index + 20).padStart(2, "0")}T00:00:00.000Z`,
      })),
      { price: 60, soldAt: "2026-12-01T00:00:00.000Z" },
    ];
    const result = ok(summarizeSales(sales, { asOf: null, source: "live" }));
    assert.equal(result.nSales, 13);
    assert.equal(result.sales.length, 10);
    assert.equal(scanSaleSpanLabel(result), "13 sales, Sep 1 to Dec 1");
  });

  it("leaves a wild price out of the count and the dates", () => {
    const result = ok(
      // Pricing fix 8: summarizeSales takes sales already through the one outlier pass.
      summarizeSales(
        filterPriceOutliers([
          { price: 40, soldAt: "2026-10-01" },
          { price: 42, soldAt: "2026-10-15" },
          { price: 44, soldAt: "2026-11-01" },
          { price: 46, soldAt: "2026-11-20" },
          // Far above the rest and the newest: the outlier pass drops it.
          { price: 900, soldAt: "2026-12-10" },
        ]),
        { asOf: null, source: "live" },
      ),
    );
    assert.equal(result.nSales, 4);
    assert.equal(scanSaleSpanLabel(result), "4 sales, Oct 1 to Nov 20");
  });

  it("counts an undated sale and dates the range from the dated ones", () => {
    const result = ok(
      summarizeSales(
        [
          { price: 40, soldAt: null },
          { price: 42, soldAt: "2025-11-30" },
          { price: 44, soldAt: "2026-12-01" },
        ],
        { asOf: null, source: "live" },
      ),
    );
    assert.equal(scanSaleSpanLabel(result), "3 sales, Nov 30, 2025 to Dec 1");
  });

  it("an older result with no range dates only a full list", () => {
    const base: Ok = {
      status: "ok",
      sales: [
        { priceCents: 4000, soldAt: "2026-12-01" },
        { priceCents: 4100, soldAt: "2026-12-01" },
        { priceCents: 4200, soldAt: "2026-12-01" },
      ],
      nSales: 3,
      medianCents: 4100,
      lowCents: 4000,
      highCents: 4200,
      trend: null,
      asOf: null,
      source: "sold-cache",
    };
    assert.equal(scanSaleSpanLabel(base), "3 sales, Dec 1");
    assert.equal(scanSaleSpanLabel({ ...base, nSales: 14 }), "14 sales");
  });
});
