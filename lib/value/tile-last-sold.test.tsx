import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ImageConfigContext } from "next/dist/shared/lib/image-config-context.shared-runtime";
import { imageConfigDefault } from "next/dist/shared/lib/image-config";
import { valueHeadline } from "@/components/card-page/value-head";
import { CollectionGrid } from "@/components/collection-grid";
import { PostCardTile } from "@/components/post-card-tile";
import { ProfileCardGrid } from "@/components/profile-card-grid";
import nextConfig from "@/next.config";
import { messagePreviewPriceLabel } from "@/lib/offers/open-to-offers";
import { spotLabel } from "@/lib/profile/spotlight";
import type { PublicCard } from "@/lib/social/types";
import type { SportsCard } from "@/lib/types";
import {
  cardPagePrice,
  feedChipPrice,
  resolvePriceRead,
  shortLastSold,
  tilePriceName,
  tilePriceText,
} from "@/lib/value/price-fallback";
import type { CardValueResult } from "@/lib/value/types";

const CREATED = "2024-01-01T00:00:00.000Z";
const FULL = "Last sold $38.00 on Dec 2";
const SHORT = "$38 · Dec 2";

function oneSale(price: number, soldAt: string | null = "2026-12-02T00:00:00.000Z"): CardValueResult {
  return { status: "ok", median: price, low: price, high: price, nSales: 1, matchedAt: null, sales: [{ price, soldAt }] };
}

const ESTIMATE: CardValueResult = { status: "ok", median: 412, low: 380, high: 450, nSales: 6, matchedAt: null };
const TWO_SALES: CardValueResult = {
  status: "ok",
  median: 17.5,
  low: 10,
  high: 25,
  nSales: 2,
  matchedAt: null,
  sales: [
    { price: 10, soldAt: "2026-11-01T00:00:00.000Z" },
    { price: 25, soldAt: "2026-12-01T00:00:00.000Z" },
  ],
};
const NO_SALES: CardValueResult = { status: "no_sales", median: null, low: null, high: null, nSales: 0, matchedAt: null, sales: [] };

function read(value: CardValueResult) {
  return resolvePriceRead({ value, createdAt: CREATED });
}

function owned(id: string): SportsCard {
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

describe("a last sale, short enough for a tile", () => {
  it("reads as the price and the day", () => {
    assert.equal(shortLastSold(FULL), SHORT);
    assert.equal(shortLastSold("Last sold $38.50 on Dec 2"), "$38.50 · Dec 2");
    assert.equal(shortLastSold("Last sold $1,234.00 on Oct 12"), "$1,234 · Oct 12");
    assert.equal(shortLastSold("Last sold $0.99 on Jan 3"), "$0.99 · Jan 3");
  });

  it("leaves everything else alone", () => {
    // No day: a bare price would read as the value, so the words stay.
    assert.equal(shortLastSold("Last sold $38.00"), null);
    assert.equal(shortLastSold("$412.00"), null);
    assert.equal(shortLastSold("$10.00–$25.00 from 2 sales"), null);
    assert.equal(shortLastSold("No sales found yet"), null);
  });

  it("is what a tile shows for one dated sale", () => {
    const last = read(oneSale(38));
    assert.equal(last.kind, "last_sale");
    assert.equal(tilePriceText(last), SHORT);
    assert.equal(tilePriceText(last, true), SHORT);
    assert.doesNotMatch(tilePriceText(last, true), /Est\./);
    assert.equal(tilePriceText(read(oneSale(38, null))), "Last sold $38.00");
  });

  it("keeps the full wording for the accessible name", () => {
    assert.equal(tilePriceName(read(oneSale(38))), FULL);
    assert.equal(tilePriceName(read(ESTIMATE), true), "Est. $412.00");
    assert.equal(tilePriceName(read(NO_SALES)), "No sales yet");
  });

  it("does not change an estimate, a range or No sales yet", () => {
    assert.equal(tilePriceText(read(ESTIMATE)), "$412.00");
    assert.equal(tilePriceText(read(ESTIMATE), true), "Est. $412.00");
    assert.equal(tilePriceText(read(TWO_SALES)), "$10.00–$25.00 from 2 sales");
    assert.equal(tilePriceText(read(NO_SALES)), "No sales yet");
  });
});

describe("the card page keeps the full wording", () => {
  it("still says Last sold, the price and the day", () => {
    const value = oneSale(38);
    const page = cardPagePrice({ value, createdAt: CREATED, exactSales: value.sales });
    assert.equal(page.read.text, FULL);
    assert.deepEqual(valueHeadline(page.read), { label: "Last sold", price: "$38.00", note: "Dec 2" });
  });

  it("share text and link previews keep it too", () => {
    assert.equal(feedChipPrice(read(oneSale(38))).text, FULL);
  });
});

describe("tiles at 390px", () => {
  it("shows the short line on a Collection tile, and reads the full one aloud", () => {
    const html = withImages(
      createElement(CollectionGrid, {
        cards: [owned("c1")],
        values: new Map([["c1", oneSale(38)]]),
        valuesLoading: false,
        valuesFailed: false,
      }),
    );
    assert.match(html, /data-price="">\$38 · Dec 2</);
    assert.doesNotMatch(html, />Last sold/);
    assert.match(html, /aria-label="Sample Player 2018 Prizm, Raw, Last sold \$38\.00 on Dec 2"/);
  });

  it("shows the short line on a profile tile, and reads the full one aloud", () => {
    const html = withImages(
      createElement(ProfileCardGrid, {
        cards: [shared("c1")],
        username: "maya",
        values: new Map([["c1", oneSale(38)]]),
      }),
    );
    assert.match(html, /data-price="">\$38 · Dec 2</);
    assert.match(html, /aria-label="Sample Player 2018 Prizm, Raw, Last sold \$38\.00 on Dec 2"/);
  });

  it("a post's card tile reads the full wording aloud when it is given", () => {
    const html = withImages(
      createElement(PostCardTile, {
        card: shared("c1"),
        href: "/cards/c1",
        priceText: SHORT,
        priceName: FULL,
        soldHref: null,
      }),
    );
    assert.match(html, /data-price="">\$38 · Dec 2</);
    assert.match(html, /aria-label="Sample Player 2018 Prizm, Raw, Last sold \$38\.00 on Dec 2"/);
  });
});

describe("previews", () => {
  it("uses the short line in a message preview", () => {
    assert.equal(messagePreviewPriceLabel(oneSale(38), CREATED), SHORT);
    assert.equal(messagePreviewPriceLabel(ESTIMATE, CREATED), "Est. $412.00");
  });

  it("uses the short line on the profile spotlight", () => {
    assert.equal(spotLabel(shared("c1"), read(oneSale(38))).price, SHORT);
    assert.equal(spotLabel(shared("c1"), read(oneSale(38, null))).price, "Last sold $38.00");
    assert.equal(spotLabel(shared("c1"), read(ESTIMATE)).price, "Est. $412.00");
  });
});
