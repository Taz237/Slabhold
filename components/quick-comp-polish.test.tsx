import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { TRAWL_ATTRIBUTION } from "@/lib/comps/price-basis";
import { CompsList } from "@/components/comps-list";
import { CompCardSkeleton, CompEmpty } from "@/components/comp-basis";
import { SalesChartPending } from "@/components/card-detail-shell";
import { addDays } from "@/lib/chart/range";
import { snapshotDateInNewYork } from "@/lib/collection/totals-shared";
import type { CompListing } from "@/lib/types";

function read(path: string) {
  return readFileSync(join(process.cwd(), path), "utf8");
}

const today = snapshotDateInNewYork();

const comps: CompListing[] = [
  {
    id: "c1",
    itemId: "i1",
    title: "2023 Prizm Sample Rookie PSA 10",
    soldPrice: 36,
    soldDate: addDays(today, -3),
    platform: "eBay",
    condition: "PSA 10",
    shipping: null,
    url: "https://example.test/listing/1",
  },
  {
    id: "c2",
    itemId: "i2",
    title: "2023 Prizm Sample Rookie PSA 10 #12",
    soldPrice: 34,
    soldDate: addDays(today, -9),
    platform: "eBay",
    condition: "PSA 10",
    shipping: null,
    url: "https://example.test/listing/2",
  },
];
describe("quick comp: recent sales rows", () => {
  const rows = renderToStaticMarkup(
    createElement(CompsList, { comps, cardId: "fixture-card", onSelect: () => {}, selectedId: "c2" }),
  );

  it("puts the price before the title", () => {
    assert.ok(rows.indexOf("$36.00") < rows.indexOf("2023 Prizm Sample Rookie PSA 10"));
  });

  it("selects the sale from the whole row and links out with a small ↗", () => {
    assert.match(rows, /aria-pressed="true"/);
    assert.match(rows, /aria-label="Show the \$36\.00 sale from [^"]+ on the chart"/);
    assert.match(rows, /<a [^>]*aria-label="Open the sold listing"[^>]*>|<a [^>]*class="[^"]*hit-44[^"]*"[^>]*aria-label="Open the sold listing"/);
    assert.match(rows, /class="[^"]*hit-44[^"]*"[^>]*aria-label="Open the sold listing"|aria-label="Open the sold listing"[^>]*class="[^"]*hit-44/);
    // Screen readers never hear "eBay" (brand rule: sold prices, not eBay data).
    assert.doesNotMatch(rows, /aria-label="[^"]*eBay/);
    assert.match(rows, /3d/);
  });

  it("marks the selected row with a violet edge", () => {
    assert.match(rows, /data-selected=""[^>]*class="[^"]*bg-violet-500\/10[^"]*"/);
  });
});

describe("quick comp: states", () => {
  it("never shows $0 when there are no sales", () => {
    const empty = renderToStaticMarkup(createElement(CompEmpty, {}));
    assert.match(empty, /No sales yet/);
    assert.match(empty, /We&#x27;ll show a value once this card has a recent sale\./);
    assert.doesNotMatch(empty, /\$0/);
  });

  it("draws the loading skeleton in the final shapes", () => {
    const html = renderToStaticMarkup(createElement(SalesChartPending, {}));
    assert.match(html, /skeleton-shimmer/);
    assert.match(html, /data-skeleton="hero"/);
    assert.match(html, /data-skeleton="plot"/);
    // The plot's skeleton is the plot's height.
    assert.match(html, /height:208px/);
  });
});

describe("quick comp: brand and motion", () => {
  const files = [
    "components/comps-list.tsx",
    "components/comp-basis.tsx",
    "components/card-detail-shell.tsx",
    "components/public-card-view.tsx",
    "components/card-detail.tsx",
    "components/card-page/card-value.tsx",
    "components/card-page/sale-plot.tsx",
    "components/card-page/value-head.tsx",
    "components/card-page/card-stage.tsx",
    "components/card-page/card-stage-frame.tsx",
    "components/card-page/card-heading.tsx",
    "components/card-talk-frame.tsx",
  ];
  it("has no teal or cyan class anywhere in the comp section", () => {
    const markup = [
      renderToStaticMarkup(createElement(CompsList, { comps, onSelect: () => {} })),
      renderToStaticMarkup(createElement(CompEmpty, {})),
      renderToStaticMarkup(createElement(SalesChartPending, {})),
    ].join("\n");
    for (const match of markup.matchAll(/class="([^"]*)"/g)) {
      assert.doesNotMatch(match[1], /teal|cyan/, match[1]);
    }
    for (const file of files) assert.doesNotMatch(read(file), /\b(?:\w+-)?(?:teal|cyan)-\d/, file);
  });

  it("puts every animation behind motion-safe or a reduced-motion rule", () => {
    const css = read("app/globals.css");
    const reduced = [...css.matchAll(/@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/g)]
      .map((block) => block[1])
      .join("\n");
    for (const file of ["components/comps-list.tsx", "components/comp-basis.tsx"]) {
      const source = read(file);
      for (const token of source.match(/[\w:-]*animate-[\w[\]/.-]+/g) ?? []) {
        assert.ok(token.startsWith("motion-safe:"), `${file}: ${token}`);
      }
      for (const name of source.match(/\bcomp-(?:reveal|fade|chip-in|row-in)\b/g) ?? []) {
        assert.match(reduced, new RegExp(`\\.${name}\\b`), `${file}: .${name} needs a reduced-motion rule`);
      }
    }
    assert.match(reduced, /\.skeleton-shimmer/);
  });
});

describe("quick comp: Trawl attribution never drops with live rows on screen", () => {
  it("leaves the comp card's skeleton without the Trawl line", () => {
    // Quick Comp draws the skeleton itself while the chart's chunk loads.
    const html = renderToStaticMarkup(createElement(CompCardSkeleton, {}));
    assert.equal(html.includes(TRAWL_ATTRIBUTION), false);
  });

  it("keeps the line on the sales list until the comp card has drawn live data", () => {
    const view = read("components/public-card-view.tsx");
    assert.match(
      view,
      /const chartShowsAttribution =\s*chartCard && Boolean\(CardValueView\) && !chartFailed && !valueLoading && shownValue\?\.status !== "sample";/,
    );
    assert.match(view, /usingLive && !compsLoading && !authRequired && !chartShowsAttribution/);
    const detail = read("components/card-detail.tsx");
    assert.match(
      detail,
      /usingLive && !compsLoading && !authRequired && !\(showChart && CardValueView && shownValue\?\.status !== "sample"\)/,
    );
  });
});
