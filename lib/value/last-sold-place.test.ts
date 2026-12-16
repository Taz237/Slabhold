import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CardValue } from "@/components/card-page/card-value";
import { valueHeadline } from "@/components/card-page/value-head";
import { cleanedToCompListings } from "@/lib/comps/map";
import type { CleanedSale } from "@/lib/comps/types";
import { summarizeSales } from "@/lib/scan/comp";
import { resolvePriceRead } from "@/lib/value/price-fallback";
import { saleMarketplace, soldBeside } from "@/lib/value/last-sold-place";

const DAY = "2026-11-28T18:00:00.000Z";
const EARLIER = "2026-11-01T18:00:00.000Z";

const cleaned: CleanedSale = {
  itemId: "fixture-1",
  title: "2024 Fixture Player Prizm #1",
  price: 12.64,
  currency: "USD",
  soldAt: DAY,
  grader: null,
  grade: null,
  url: "",
};

describe("last sold marketplace", () => {
  it("shows the marketplace after the date when the sale carries one", () => {
    assert.equal(saleMarketplace({ marketplace: "eBay" }), "eBay");
    assert.equal(soldBeside("Nov 28", "eBay"), "Nov 28 · eBay");
    assert.match(soldBeside("Nov 28", "eBay"), /Nov 28 · eBay$/);

    const read = resolvePriceRead({
      exactSales: [{ price: 12.64, soldAt: DAY, marketplace: "eBay" }],
    });
    assert.match(read.text, /Nov 28/);
    assert.equal(valueHeadline(read)?.note, "Nov 28 · eBay");

    const html = renderToStaticMarkup(
      createElement(CardValue, {
        read: {
          kind: "last_sale",
          text: "Last sold $12.64 on Nov 28",
          isEstimate: false,
          showEbaySold: false,
          marketplace: "eBay",
        },
        count: 1,
        span: { count: 1, first: "2026-11-28", last: "2026-11-28" },
      }),
    );
    assert.match(html, /Nov 28 · eBay/);
    assert.match(html, /Last sold/);
    assert.match(html, /\$12\.64/);
  });

  it("shows the date only when the sale has no marketplace", () => {
    assert.equal(saleMarketplace({}), null);
    assert.equal(saleMarketplace({ marketplace: null }), null);
    assert.equal(saleMarketplace({ marketplace: "  " }), null);
    assert.equal(soldBeside("Nov 28", null), "Nov 28");
    assert.equal(soldBeside("Nov 28"), "Nov 28");
    assert.doesNotMatch(soldBeside("Nov 28"), /·/);

    const read = resolvePriceRead({
      exactSales: [{ price: 12.64, soldAt: DAY }],
    });
    assert.equal(read.text, "Last sold $12.64 on Nov 28");
    assert.equal(valueHeadline(read)?.note, "Nov 28");
    assert.equal(read.kind === "last_sale" ? read.marketplace : "wrong", undefined);

    const html = renderToStaticMarkup(
      createElement(CardValue, {
        read: { kind: "last_sale", text: read.text, isEstimate: false, showEbaySold: false },
        count: 1,
        span: { count: 1, first: "2026-11-28", last: "2026-11-28" },
      }),
    );
    assert.match(html, /Nov 28/);
    assert.doesNotMatch(html, /eBay|Trawl|quick-comp|collections|Recent sold/);
  });

  it("never invents a marketplace from the listing platform or a provider name", () => {
    const listing = cleanedToCompListings([cleaned])[0];
    assert.equal(listing.platform, "eBay");

    const fromPlatform = summarizeSales([{ price: listing.soldPrice, soldAt: listing.soldDate }], {
      asOf: null,
      source: "quick-comp",
    });
    assert.equal(fromPlatform.status, "ok");
    if (fromPlatform.status !== "ok") return;
    assert.equal(fromPlatform.sales[0].marketplace, undefined);
    assert.equal(soldBeside("Nov 28", fromPlatform.sales[0].marketplace), "Nov 28");

    const leaked = { price: 12.64, soldAt: DAY, platform: "eBay", source: "trawl" };
    const fromLeak = summarizeSales([leaked], { asOf: null, source: "collections" });
    assert.equal(fromLeak.status, "ok");
    if (fromLeak.status !== "ok") return;
    assert.equal(fromLeak.sales[0].marketplace, undefined);
    assert.doesNotMatch(soldBeside("Nov 28", fromLeak.sales[0].marketplace), /eBay|Trawl|quick-comp|collections/);

    for (const provider of ["trawl", "quick-comp", "collections", "Recent sold", "EBAY_US"]) {
      const named = summarizeSales([{ price: 12.64, soldAt: DAY, marketplace: provider }], {
        asOf: null,
        source: "live",
      });
      assert.equal(named.status, "ok");
      if (named.status !== "ok") return;
      assert.equal(named.sales[0].marketplace, undefined, provider);
      assert.equal(soldBeside("Nov 28", provider), "Nov 28");
    }

    const sourced = resolvePriceRead({
      exactSales: [{ price: 12.64, soldAt: DAY, source: "eBay" }],
    });
    assert.equal(sourced.text, "Last sold $12.64 on Nov 28");
    assert.equal(valueHeadline(sourced)?.note, "Nov 28");
    assert.doesNotMatch(`${sourced.text} ${valueHeadline(sourced)?.note ?? ""}`, /eBay|Trawl|quick-comp|collections/);
  });

  it("shows only known marketplaces, under their display names", () => {
    const shown: [string, string][] = [
      ["eBay", "eBay"],
      ["ebay", "eBay"],
      ["PWCC", "PWCC"],
      ["goldin", "Goldin"],
      ["Heritage", "Heritage"],
      ["comc", "COMC"],
      ["Fanatics Collect", "Fanatics Collect"],
      ["myslabs", "MySlabs"],
    ];
    for (const [raw, display] of shown) {
      assert.equal(saleMarketplace({ marketplace: raw }), display, raw);
      assert.equal(soldBeside("Nov 28", raw), `Nov 28 · ${display}`);
    }
    assert.equal(soldBeside("Nov 28", "Whatnot"), "Nov 28");
  });

  it("does not show names that every object already has", () => {
    for (const raw of ["constructor", "__proto__", "toString", "hasOwnProperty", "prototype"]) {
      assert.equal(saleMarketplace({ marketplace: raw }), null, raw);
      assert.equal(soldBeside("Nov 28", raw), "Nov 28");
      assert.doesNotMatch(soldBeside("1 sale, Nov 28", raw), /function|native code|\[object Object\]/);
    }
  });

  it("drops hidden characters, over-long names, provider names, and eBay data", () => {
    const hidden = [
      "tr\u200Bawl",
      "via Trawl",
      "quick_comp",
      "QuickComp",
      "\u202E\u202D\u2066",
      "\u0000\u0007\u001F\u007F",
      "e".repeat(300),
      "eBay data",
    ];
    for (const raw of hidden) {
      assert.equal(saleMarketplace({ marketplace: raw }), null, JSON.stringify(raw));
      assert.equal(soldBeside("Nov 28", raw), "Nov 28");
      assert.doesNotMatch(soldBeside("Nov 28", raw), /eBay|Trawl|trawl|QuickComp|quick_comp|PWCC/);
    }
  });

  it("keeps sales newest first and leaves the price alone", () => {
    const result = summarizeSales(
      [
        { price: 10, soldAt: EARLIER },
        { price: 12.64, soldAt: DAY, marketplace: "eBay" },
      ],
      { asOf: null, source: "sold-cache" },
    );
    assert.equal(result.status, "ok");
    if (result.status !== "ok") return;
    assert.deepEqual(
      result.sales.map((sale) => sale.priceCents),
      [1264, 1000],
    );
    assert.equal(result.sales[0].marketplace, "eBay");
    assert.equal(result.sales[1].marketplace, undefined);
    assert.equal(soldBeside("Nov 28", result.sales[0].marketplace), "Nov 28 · eBay");
    assert.equal(soldBeside("Nov 1", result.sales[1].marketplace), "Nov 1");
  });
});
