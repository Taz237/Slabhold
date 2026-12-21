import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isUsd, usdListing } from "./currency";

describe("isUsd", () => {
  it("is US dollars in any case or spacing, and when missing or blank", () => {
    for (const label of ["$", "USD", "usd", "US $", "US$", " us  $ ", "US\u00a0$", "", "  ", null, undefined]) {
      assert.equal(isUsd(label), true, JSON.stringify(label));
    }
  });

  it("is nothing else, including a label we don't recognize", () => {
    for (const label of ["AU $", "AU$", "A$", "AUD", "C $", "CA$", "CAD", "£", "GBP", "EUR", "€", "¥", "MX$", "$ AUD", "dollars", "?", 0, 16.25, {}]) {
      assert.equal(isUsd(label), false, JSON.stringify(label));
    }
  });
});

describe("usdListing", () => {
  const sale = (sale_price: number, date_sold: string, currency?: string | null) => ({ sale_price, date_sold, currency });

  it("returns a US listing untouched", () => {
    const listing = { currency: "$", sale_price: 10, date_sold: "2026-10-01", details: { sales: [sale(10, "2026-10-01", "USD")] } };
    assert.equal(usdListing(listing), listing);
  });

  it("is null when either label is not US dollars", () => {
    assert.equal(usdListing({ currency: "AU $", details: { sales: [sale(10, "2026-10-01", "$")] } }), null);
    assert.equal(usdListing({ currency: "$", details: { sales: [sale(10, "2026-10-01", "AU $")] } }), null);
  });

  it("keeps the US sales of a listing that sold more than once, headed by the newest", () => {
    const listing = {
      currency: "$",
      sale_price: 60,
      date_sold: "2026-10-09",
      details: { sales: [sale(60, "2026-10-09", "AU $"), sale(40, "2026-10-01", "$"), sale(41, "2026-10-04")] },
    };
    const kept = usdListing(listing);
    assert.equal(kept?.sale_price, 41);
    assert.equal(kept?.date_sold, "2026-10-04");
    assert.equal(kept?.details.sales.length, 2);
  });
});
