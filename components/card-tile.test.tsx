import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ImageConfigContext } from "next/dist/shared/lib/image-config-context.shared-runtime";
import { imageConfigDefault } from "next/dist/shared/lib/image-config";
import { CardTile } from "@/components/card-tile";
import { PostCardTile, postCardHref } from "@/components/post-card-tile";
import { ProfileCardGrid } from "@/components/profile-card-grid";
import nextConfig from "@/next.config";
import type { PublicCard } from "@/lib/social/types";
import type { CardValueResult } from "@/lib/value/types";

const PHOTO = "https://knuwflptobyutrauxblj.supabase.co/storage/v1/object/public/card-photos/u1/a.jpg";

function card(partial: Partial<PublicCard> = {}): PublicCard {
  return {
    id: "c1",
    playerName: "Luka Dončić",
    year: 2018,
    setBrand: "Prizm",
    cardNumber: "280",
    sport: "Basketball",
    photoDataUrl: null,
    accent: "#7c5cff",
    estimatedSellPrice: 0,
    createdAt: "2024-01-01T00:00:00.000Z",
    ...partial,
  };
}

function ok(median: number): CardValueResult {
  return { status: "ok", median, low: median, high: median, nSales: 5, matchedAt: null };
}

function render(element: ReactElement) {
  return renderToStaticMarkup(
    createElement(
      ImageConfigContext.Provider,
      { value: { ...imageConfigDefault, ...nextConfig.images } },
      element,
    ),
  );
}

function profileGrid(cards: PublicCard[], values = new Map<string, CardValueResult>()) {
  return render(createElement(ProfileCardGrid, { cards, username: "luka77", values }));
}

function postTile(
  partial: Partial<PublicCard> = {},
  extra: { priceText?: string | null; soldHref?: string | null; href?: string; salesLine?: string | null } = {},
) {
  return render(
    createElement(PostCardTile, {
      card: card(partial),
      href: extra.href ?? "/cards/c1",
      priceText: extra.priceText ?? null,
      soldHref: extra.soldHref ?? null,
      salesLine: extra.salesLine,
    }),
  );
}

describe("ProfileCardGrid", () => {
  it("renders slab tiles in the collection grid with profile links and prices", () => {
    const html = profileGrid(
      [card({ conditionType: "graded", grade: "PSA 10", photoDataUrl: PHOTO })],
      new Map([["c1", ok(412)]]),
    );
    assert.match(html, /class="grid grid-cols-2 gap-3 big:grid-cols-1 sm:grid-cols-3 lg:grid-cols-4/);
    assert.match(html, /href="\/u\/luka77\/cards\/c1"/);
    assert.match(html, /data-kind="slab"/);
    assert.match(html, />PSA</);
    assert.match(html, />Luka Dončić</);
    assert.match(html, /2018 · Prizm/);
    assert.match(html, /Est\. \$412\.00/);
    assert.doesNotMatch(html, /h-36/);
  });

  it("dresses raw cards as cards and uses the designed placeholder", () => {
    const html = profileGrid([card({ conditionType: "raw", grade: "Raw" })]);
    assert.match(html, /data-kind="card"/);
    assert.doesNotMatch(html, /data-kind="slab"/);
    assert.match(html, /data-placeholder/);
    assert.doesNotMatch(html, /<img/);
  });

  it("reads the grader column for public cards", () => {
    const html = profileGrid([card({ conditionType: "graded", grader: "BGS", grade: "9.5" })]);
    assert.match(html, /data-tone="bgs"/);
    assert.match(html, />9\.5</);
  });

  it("keeps the eBay sold link outside the tile link when there is no price", () => {
    const html = profileGrid([card()], new Map([["c1", { ...ok(0), status: "no_sales", median: null } as CardValueResult]]));
    const link = html.match(/<a[^>]*href="\/u\/luka77[^"]*"[\s\S]*?<\/a>/)?.[0] ?? "";
    assert.ok(link);
    assert.doesNotMatch(link, /ebay\.com/);
    assert.match(html, /href="https:\/\/www\.ebay\.com[^"]*"/);
  });

  it("never shows the owner's needs-details dot or an add-photo link", () => {
    const html = profileGrid([card({ cardNumber: "" })]);
    assert.doesNotMatch(html, /bg-amber-400/);
    assert.doesNotMatch(html, /\/edit"/);
  });

  it("shows the RC tag and the open to offers badge", () => {
    const html = profileGrid([card({ isRookie: true, openToOffers: true })]);
    assert.match(html, />RC</);
    assert.match(html, /Open to offers/i);
  });
});

describe("PostCardTile", () => {
  it("renders a centered, capped slab tile with the price and link", () => {
    const html = postTile(
      { conditionType: "graded", grade: "SGC 9.5", photoDataUrl: PHOTO },
      { priceText: "$412.00", href: "/u/luka77/cards/c1" },
    );
    assert.match(html, /mx-auto[^"]*w-\[68%\][^"]*max-w-\[300px\]/);
    assert.match(html, /href="\/u\/luka77\/cards\/c1"/);
    assert.match(html, /data-kind="slab"/);
    assert.match(html, /data-tone="sgc"/);
    assert.match(html, /\$412\.00/);
    assert.match(html, /sizes="300px"/);
    assert.match(html, /loading="lazy"/);
    assert.doesNotMatch(html, /max-h-80/);
  });

  it("dresses raw cards as cards", () => {
    const html = postTile({ conditionType: "raw" });
    assert.match(html, /data-kind="card"/);
    assert.doesNotMatch(html, /data-kind="slab"/);
  });

  it("uses the slab placeholder, not the initials gradient", () => {
    const html = postTile();
    assert.match(html, /data-placeholder/);
    assert.doesNotMatch(html, /grid h-36/);
  });

  it("shows the eBay sold link under the tile", () => {
    const html = postTile({}, { soldHref: "https://www.ebay.com/sch/i.html?q=x" });
    assert.match(html, /<\/a>[\s\S]*href="https:\/\/www\.ebay\.com\/sch\/i\.html\?q=x"/);
  });

  it("shows a skeleton while the price loads, never $0", () => {
    const html = postTile({}, { priceText: "…" });
    assert.match(html, /skeleton-shimmer/);
    assert.doesNotMatch(html, /\$0/);
  });

  it("holds the sold link's line while the price loads, so the link never pushes the post down", () => {
    const line = (html: string) => /<p data-sold-line="[^"]*" class="([^"]*)"/.exec(html)?.[1];
    const pending = postTile({}, { priceText: "…" });
    const linked = postTile({}, { soldHref: "https://www.ebay.com/sch/i.html?q=x" });
    assert.match(pending, /<p data-sold-line="held"[^>]*aria-hidden="true"/);
    assert.match(line(linked) ?? "", /min-h-\[18px\]/);
    assert.equal(line(pending), line(linked));
    assert.doesNotMatch(pending, /ebay\.com/);
  });

  it("adds no empty line under a tile whose price was there from the start", () => {
    assert.doesNotMatch(postTile({}, { priceText: "$412.00" }), /data-sold-line/);
  });
});

describe("390px layout", () => {
  it("keeps long names and prices inside the tile", () => {
    const long = "Giannis Antetokounmpo Milwaukee Signature Rookie Patch Auto";
    const grid = profileGrid([card({ playerName: long, setBrand: long })], new Map([["c1", ok(1234567)]]));
    const name = grid.match(/<p class="([^"]*)">Giannis/)?.[1] ?? "";
    assert.match(name, /\bmin-w-0\b/);
    assert.match(name, /\btruncate\b/);
    assert.match(grid, /<p class="min-w-0 truncate text-sm font-semibold[^"]*" title=/);
    // On a post the name wraps to 2 lines, and the date drops under a price that fills the row.
    const post = postTile({ playerName: long, setBrand: long }, { priceText: "$1,234,567.00 · Dec 2", salesLine: "1 sale" });
    assert.match(post, /<p class="[^"]*\bline-clamp-2\b[^"]*\bbreak-words\b[^"]*">Giannis/);
    assert.match(post, /data-price-strip="price" class="[^"]*\bflex-wrap\b/);
    for (const html of [grid, post]) assert.doesNotMatch(html, /(?<![\w-])(?:w|min-w)-\[\d+px\]/);
    // A card with no sales: "No sales yet" stays inside the tile too, and is not set like a price.
    const none = profileGrid([card({ playerName: long, setBrand: long })]);
    assert.match(none, /<p data-no-value="" class="min-w-0 truncate text-sm font-medium[^"]*">No sales yet<\/p>/);
  });

  it("the collection tile's year and set wrap to 2 lines instead of cutting off (Topps Rookie Code)", () => {
    const html = render(
      createElement(CardTile, {
        card: { ...card({ setBrand: "Topps", year: 2026 }), yearLabel: "2026-27", insertName: "Rookie Code" },
        href: "/cards/c1",
        index: 0,
        priceLabel: null,
      }),
    );
    const caption = html.match(/<p class="([^"]*)">2026-27 · Topps Rookie Code<\/p>/)?.[1] ?? "";
    assert.ok(caption, html);
    assert.match(caption, /\bline-clamp-2\b/);
    assert.match(caption, /\bbreak-words\b/);
    assert.doesNotMatch(caption, /\btruncate\b/);
  });

  it("sizes the post tile by percent with a cap, never a fixed width", () => {
    const html = postTile();
    const outer = html.match(/^<div data-tile="c1" class="([^"]*)"/)?.[1] ?? "";
    assert.match(outer, /\bw-\[68%\]/);
    assert.match(outer, /\bmax-w-\[300px\]/);
  });
});

describe("Post tile size (timeline posts only)", () => {
  const name = (html: string) => html.match(/<p class="([^"]*)">Luka Dončić<\/p>/)?.[1] ?? "";
  const caption = (html: string) => html.match(/<p class="([^"]*)">2018 · Prizm<\/p>/)?.[1] ?? "";
  const price = (html: string) => html.match(/<p data-price="" class="([^"]*)">\$412\.00/)?.[1] ?? "";

  it("draws the post card a little bigger than before: 68% wide, 300px at most (was 60%, 260px)", () => {
    const html = postTile();
    assert.doesNotMatch(html, /w-\[60%\]|max-w-\[260px\]|sizes="260px"/);
    assert.match(html, /^<div data-tile="c1" class="[^"]*\bw-\[68%\][^"]*\bmax-w-\[300px\]/);
  });

  it("puts the caption on one plate: name, then year and set, then the price in its own strip", () => {
    const html = postTile({ isRookie: true }, { priceText: "$412.00", salesLine: "6 sales" });
    assert.match(html, /data-post-caption=""/);
    assert.match(html, /<p class="[^"]*\btext-17\b[^"]*">Luka Dončić<\/p>/);
    assert.match(html, />RC</);
    assert.match(caption(html), /\btext-13\b/);
    assert.match(price(html), /\btext-xl\b/);
    assert.ok(html.indexOf("Luka Dončić</p>") < html.indexOf("2018 · Prizm</p>"));
    assert.ok(html.indexOf("2018 · Prizm</p>") < html.indexOf('data-price=""'));
  });

  it("splits a last sale: the dollar is the price, the date sits with the sale count", () => {
    const html = postTile({}, { priceText: "$874 · Oct 31", salesLine: "1 sale" });
    assert.match(html, /data-price="" class="[^"]*">\$874<\/p>/);
    assert.match(html, /data-tile-sales=""[^>]*>1 sale · Oct 31<\/p>/);
    const range = postTile({}, { priceText: "$10–$25", salesLine: "2 sales" });
    assert.match(range, /data-price="" class="[^"]*">\$10–\$25<\/p>/);
    assert.match(range, /data-tile-sales=""[^>]*>2 sales<\/p>/);
  });

  it("purple is for a real price only: no sales, updating and loading stay neutral", () => {
    const strip = (html: string) => /data-price-strip="([^"]*)" class="([^"]*)"/.exec(html);
    assert.equal(strip(postTile({}, { priceText: "$412.00" }))?.[1], "price");
    assert.match(strip(postTile({}, { priceText: "$412.00" }))?.[2] ?? "", /violet/);
    for (const priceText of ["No sales yet", "Value updating", "…", null]) {
      const html = postTile({}, { priceText });
      assert.equal(strip(html)?.[1], "none", String(priceText));
      assert.doesNotMatch(strip(html)?.[2] ?? "", /violet/);
      assert.doesNotMatch(html, /data-price=""/);
    }
  });

  it("the strip keeps its height while the price loads, so the post never jumps", () => {
    const height = (html: string) => /data-price-strip="[^"]*" class="[^"]*\b(min-h-\d+)\b/.exec(html)?.[1];
    assert.ok(height(postTile({}, { priceText: "…" })));
    assert.equal(height(postTile({}, { priceText: "…" })), height(postTile({}, { priceText: "$412.00" })));
  });

  it("leaves the collection grid's text as it was", () => {
    const html = profileGrid([card()], new Map([["c1", ok(412)]]));
    assert.match(name(html), /\btext-sm\b/);
    assert.match(caption(html), /\btext-xs\b/);
    assert.doesNotMatch(html, /data-post-caption|w-\[68%\]/);
    assert.doesNotMatch(name(html) + caption(html), /text-15|text-13/);
  });

  it("the loading skeleton reserves the same width", async () => {
    const { PostSkeleton } = await import("@/components/post-skeleton");
    assert.match(render(createElement(PostSkeleton, { withCard: true })), /mx-auto mt-4 w-\[68%\] max-w-\[300px\]/);
  });
});

describe("postCardHref", () => {
  it("links your own card to its card page and others to the profile card", () => {
    assert.equal(postCardHref({ cardId: "c1", username: "luka77", owned: true }), "/cards/c1");
    assert.equal(
      postCardHref({ cardId: "c 1", username: "luka77", owned: false }),
      "/u/luka77/cards/c%201",
    );
  });
});
