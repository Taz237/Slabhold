import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ValueHead } from "@/components/card-page/value-head";
import { valueHeadline } from "@/components/card-page/value-head";
import { priceReadSpan, resolvePriceRead } from "@/lib/value/price-fallback";
import { publicValueLine } from "@/lib/value/public-value-line";
import { saleSpanLabel } from "@/lib/value/sale-span";

const DAY = "2026-11-28T18:00:00.000Z";

describe("signed-out public card last sold", () => {
  it("shows Nov 28 · eBay when a span would have dropped the note", () => {
    const sale = { price: 12.64, soldAt: DAY, marketplace: "eBay" };
    const read = resolvePriceRead({ exactSales: [sale] });
    const span = priceReadSpan({ exactSales: [sale] }, read);
    assert.equal(saleSpanLabel(span), "1 sale, Nov 28");

    const line = publicValueLine({
      sample: false,
      priceRead: read,
      note: valueHeadline(read)?.note,
      spanLabel: saleSpanLabel(span),
      count: span?.count ?? 1,
      rough: false,
    });
    assert.equal(line, "1 sale, Nov 28 · eBay");

    const html = renderToStaticMarkup(
      createElement(ValueHead, { headline: valueHeadline(read), line }),
    );
    assert.match(html, /Nov 28 · eBay/);
    assert.match(html, /Last sold/);
    assert.match(html, /\$12\.64/);
  });

  it("keeps the date and shows no marketplace when the sale has none", () => {
    const sale = { price: 12.64, soldAt: DAY };
    const read = resolvePriceRead({ exactSales: [sale] });
    const span = priceReadSpan({ exactSales: [sale] }, read);
    const line = publicValueLine({
      sample: false,
      priceRead: read,
      note: valueHeadline(read)?.note,
      spanLabel: saleSpanLabel(span),
      count: span?.count ?? 1,
      rough: false,
    });
    assert.match(line, /Nov 28/);
    assert.doesNotMatch(line, /eBay|Trawl|quick_comp|QuickComp/);
  });
});
