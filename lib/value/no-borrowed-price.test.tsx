import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ImageConfigContext } from "next/dist/shared/lib/image-config-context.shared-runtime";
import { imageConfigDefault } from "next/dist/shared/lib/image-config";
import { CollectionGrid } from "@/components/collection-grid";
import { ProfileCardGrid } from "@/components/profile-card-grid";
import nextConfig from "@/next.config";
import { tilePriceSlot } from "@/lib/collection/grid";
import { messagePreviewPriceLabel } from "@/lib/offers/open-to-offers";
import { summarize } from "@/lib/portfolio";
import { spotLabel } from "@/lib/profile/spotlight";
import type { PublicCard } from "@/lib/social/types";
import type { SportsCard } from "@/lib/types";
import {
  cardPagePrice,
  feedChipPrice,
  NO_SALES_YET_LABEL,
  resolvePriceRead,
  tilePriceText,
} from "@/lib/value/price-fallback";
import type { CardValueResult, CardValueSimilar } from "@/lib/value/types";

// The sales here are from fall 2026. The clock stands still at that time, so neither the 90-day
// rule nor a new year changes what these tests expect.
mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-10-22T12:00:00.000Z") });

/** The same card in another grade. Its sales are not this card's value. */
const PSA_10_COPY: CardValueSimilar = {
  href: "/u/maya/cards/psa10",
  detail: "Silver · PSA 10",
  priceText: "$90.00–$120.00 from 3 sales",
  reason: "grade",
};

const OWN_SALES: CardValueResult = { status: "ok", median: 120, low: 90, high: 150, nSales: 5, matchedAt: null };

const ONE_SALE: CardValueResult = {
  status: "ok",
  median: 40,
  low: 40,
  high: 40,
  nSales: 1,
  matchedAt: null,
  sales: [{ price: 40, soldAt: "2026-10-02T00:00:00.000Z" }],
  similar: PSA_10_COPY,
};

/** No sales of its own. Another collector's PSA 10 has three. */
const SIMILAR_ONLY: CardValueResult = {
  status: "no_sales",
  median: null,
  low: null,
  high: null,
  nSales: 0,
  matchedAt: null,
  sales: [],
  similar: PSA_10_COPY,
};

const NO_SALES: CardValueResult = {
  status: "no_sales",
  median: null,
  low: null,
  high: null,
  nSales: 0,
  matchedAt: null,
  sales: [],
  similar: null,
};

const CREATED = "2024-01-01T00:00:00.000Z";

function owned(id: string, partial: Partial<SportsCard> = {}): SportsCard {
  return {
    id,
    playerName: "Sample Player",
    year: 2018,
    yearLabel: "2018",
    setBrand: "Prizm",
    setIsCustom: false,
    cardNumber: "280",
    noNumber: false,
    grade: "Raw",
    parallel: "Silver",
    parallelIsCustom: false,
    serialRun: null,
    serialNo: null,
    isRookie: false,
    isAuto: false,
    isRelic: false,
    conditionType: "raw",
    gradeQualifier: "",
    certNumber: "",
    sport: "Basketball",
    purchasePrice: 50,
    purchaseDate: "2024-01-01",
    estimatedSellPrice: 0,
    sellPrice: null,
    sellDate: null,
    notes: "",
    photoDataUrl: null,
    accent: "#7c5cff",
    createdAt: CREATED,
    updatedAt: CREATED,
    ...partial,
  };
}

function shared(id: string): PublicCard {
  return {
    id,
    playerName: "Sample Player",
    year: 2018,
    setBrand: "Prizm",
    cardNumber: "280",
    sport: "Basketball",
    photoDataUrl: null,
    accent: "#7c3aed",
    estimatedSellPrice: 0,
    createdAt: CREATED,
    parallel: "Silver",
    conditionType: "raw",
  };
}

function withImages(node: ReturnType<typeof createElement>): string {
  return renderToStaticMarkup(
    createElement(ImageConfigContext.Provider, { value: { ...imageConfigDefault, ...nextConfig.images } }, node),
  );
}

function tiles(html: string): string[] {
  return html.split("data-tile=").slice(1);
}

/** What a tile, chip or preview says for a stored value. */
function small(value: CardValueResult | null) {
  const read = resolvePriceRead({ value, createdAt: CREATED });
  return { read, tile: tilePriceText(read, true), chip: feedChipPrice(read).text };
}

const BORROWED = /Similar|PSA 10|\$90|\$120|\$/;

describe("a tile, chip or preview never shows a similar card's sales as the value", () => {
  it("shows the card's own value as before", () => {
    const { read, tile, chip } = small(OWN_SALES);
    assert.equal(read.kind, "estimate");
    assert.equal(tile, "Est. $120");
    assert.equal(chip, "$120.00");

    const one = small(ONE_SALE);
    assert.equal(one.read.kind, "last_sale");
    assert.equal(one.chip, "Last sold $40.00 on Oct 2");
    assert.doesNotMatch(one.chip, /PSA 10/);
  });

  it("says No sales yet when only a similar card has sales", () => {
    const { read, tile, chip } = small(SIMILAR_ONLY);
    assert.equal(read.kind, "none");
    assert.equal(tile, NO_SALES_YET_LABEL);
    assert.equal(chip, "No sales yet");
    assert.doesNotMatch(tile, BORROWED);
    assert.doesNotMatch(chip, BORROWED);
  });

  it("says No sales yet when there are no sales at all", () => {
    assert.equal(small(NO_SALES).tile, "No sales yet");
    assert.equal(small(NO_SALES).chip, "No sales yet");
    assert.equal(small(null).tile, "No sales yet");
  });

  it("cannot be handed a similar card as the value", () => {
    const passed = resolvePriceRead({
      value: NO_SALES,
      createdAt: CREATED,
      // @ts-expect-error a similar card is not an input to the price
      similar: PSA_10_COPY,
    });
    assert.equal(passed.kind, "none");
  });

  it("matches the card page for the same card", () => {
    for (const value of [OWN_SALES, ONE_SALE, SIMILAR_ONLY, NO_SALES]) {
      const page = cardPagePrice({ value, createdAt: CREATED, exactSales: value.sales, similar: value.similar });
      assert.deepEqual(small(value).read, page.read);
      assert.equal(small(value).chip, feedChipPrice(page.read).text);
    }
    // The page keeps the similar card as a labelled line beside the value, never in it.
    const page = cardPagePrice({ value: SIMILAR_ONLY, exactSales: [], similar: PSA_10_COPY });
    assert.equal(page.read.kind, "none");
    assert.equal(page.aside, PSA_10_COPY);
  });

  it("keeps No sales yet quiet in the tile's price slot, never set like a price", () => {
    assert.deepEqual(tilePriceSlot(NO_SALES_YET_LABEL), { text: "No sales yet", muted: true });
    assert.deepEqual(tilePriceSlot("Est. $120.00"), { text: "Est. $120.00", muted: false });
  });
});

describe("collection tiles", () => {
  const cards = [owned("own"), owned("borrowed"), owned("none")];
  const values = new Map([
    ["own", OWN_SALES],
    ["borrowed", SIMILAR_ONLY],
    ["none", NO_SALES],
  ]);
  const html = withImages(
    createElement(CollectionGrid, { cards, values, valuesLoading: false, valuesFailed: false }),
  );
  const [own, borrowed, none] = tiles(html);

  it("shows a value on the card with its own sales", () => {
    assert.match(own, /data-price="">\$120</);
  });

  it("shows No sales yet, with no dollar, on the card with only similar sales", () => {
    assert.match(borrowed, /data-no-value=""[^>]*>No sales yet</);
    assert.doesNotMatch(borrowed, /data-price/);
    assert.doesNotMatch(borrowed, BORROWED);
    assert.match(borrowed, /aria-label="[^"]*No sales yet"/);
  });

  it("shows No sales yet on the card with no sales", () => {
    assert.match(none, /data-no-value=""[^>]*>No sales yet</);
    assert.doesNotMatch(none, /\$/);
  });
});

describe("profile tiles", () => {
  const html = withImages(
    createElement(ProfileCardGrid, {
      cards: [shared("own"), shared("borrowed"), shared("none")],
      username: "maya",
      values: new Map([
        ["own", OWN_SALES],
        ["borrowed", SIMILAR_ONLY],
        ["none", NO_SALES],
      ]),
    }),
  );
  const [own, borrowed, none] = tiles(html);

  it("shows the estimate, and No sales yet where a similar card is all there is", () => {
    assert.match(own, /data-price="">Est\. \$120</);
    assert.match(borrowed, /data-no-value=""[^>]*>No sales yet</);
    assert.doesNotMatch(borrowed, BORROWED);
    assert.match(none, /data-no-value=""[^>]*>No sales yet</);
  });
});

describe("previews", () => {
  it("says No sales yet in a message preview", () => {
    assert.equal(messagePreviewPriceLabel(OWN_SALES, CREATED), "Est. $120");
    assert.equal(messagePreviewPriceLabel(SIMILAR_ONLY, CREATED), "No sales yet");
    assert.equal(messagePreviewPriceLabel(NO_SALES, CREATED), "No sales yet");
  });

  it("puts no price on the profile spotlight for a card with only similar sales", () => {
    const card = shared("borrowed");
    assert.equal(spotLabel(card, resolvePriceRead({ value: OWN_SALES })).price, "Est. $120");
    assert.equal(spotLabel(card, resolvePriceRead({ value: SIMILAR_ONLY })).price, null);
  });
});

describe("collection totals", () => {
  it("count only cards with their own sales", () => {
    const cards = [owned("own"), owned("borrowed"), owned("none")];
    const values = new Map([
      ["own", OWN_SALES],
      ["borrowed", SIMILAR_ONLY],
      ["none", NO_SALES],
    ]);
    const totals = summarize(cards, values);
    assert.equal(totals.estimatedValue, 120);
    assert.equal(totals.withoutValueCount, 2);
    assert.equal(totals.pricedCount, 1);
    assert.equal(totals.unrealizedProfit, 70);
    assert.deepEqual(summarize([owned("borrowed")], values).estimatedValue, 0);
  });
});
