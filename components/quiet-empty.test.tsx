import "@/lib/test/server-only-stub";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CollectionGrid } from "@/components/collection-grid";
import { NoSalesYet } from "@/components/card-page/no-sales-yet";
import { PostCardTile, postCardFacts } from "@/components/post-card-tile";
import { ProfileCardGrid } from "@/components/profile-card-grid";
import { slabRows } from "@/lib/collection/grid";
import type { PublicCard } from "@/lib/social/types";
import type { SportsCard } from "@/lib/types";

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");

const card = (id: string, extra: Partial<PublicCard> = {}): PublicCard => ({
  id,
  playerName: "Fixture Player",
  year: 2024,
  setBrand: "Prizm",
  cardNumber: "12",
  sport: "Football",
  photoDataUrl: null,
  accent: "#7C3AED",
  estimatedSellPrice: 0,
  conditionType: "raw",
  ...extra,
});
const slab = (id: string) => card(id, { conditionType: "graded", grade: "PSA 10" });
const post = (one: PublicCard, priceText: string | null) =>
  renderToStaticMarkup(createElement(PostCardTile, { card: one, href: "/cards/c1", priceText, priceName: priceText }));

describe("Card rows with no empty band", () => {
  it("knows which rows hold a slab, for one to four columns", () => {
    // raw raw | raw slab | raw
    const kinds = ["card", "card", "card", "slab", "card"] as const;
    assert.deepEqual(kinds.map((_, index) => slabRows(kinds, index)), ["4", "4", "2 4", "1 2 3 4", "3"]);
    assert.equal(slabRows(["card", "card", "card"], 1), "");
  });

  it("marks each tile's row on Collection and on a profile's cards", () => {
    const cards = [card("a"), card("b"), card("c"), slab("d")];
    const rows = (html: string) => [...html.matchAll(/data-slab-row="([^"]*)"/g)].map((match) => match[1]);
    const own = renderToStaticMarkup(
      createElement(CollectionGrid, {
        cards: cards.map((one) => ({ ...one, createdAt: "2026-01-01T00:00:00Z", gradeQualifier: "", certNumber: "", purchasePrice: null })) as unknown as SportsCard[],
        values: new Map(),
        valuesLoading: false,
        valuesFailed: false,
      }),
    );
    assert.deepEqual(rows(own), ["4", "4", "2 4", "1 2 3 4"]);
    const theirs = renderToStaticMarkup(createElement(ProfileCardGrid, { cards, username: "sample", values: new Map() }));
    assert.deepEqual(rows(theirs), ["4", "4", "2 4", "1 2 3 4"]);
    for (const html of [own, theirs]) assert.match(html, /<ul class="[^"]*\bart-grid\b/);
  });

  it("draws a raw card's box to its photo, and as tall as the slab beside it in a slab's row", () => {
    const css = read("app/globals.css");
    assert.match(css, /\.art-grid > li \{\s*--art-tall: 1\.4;/);
    assert.match(css, /\.art-grid \[data-kind="card"\],\s*\.art-grid \[data-art-box\] \{\s*aspect-ratio: 1 \/ var\(--art-tall\);/);
    for (const columns of [1, 2, 3, 4]) {
      assert.match(css, new RegExp(`\\.art-grid > \\[data-slab-row~="${columns}"\\]`), `${columns} columns`);
    }
    // The lock and Add photo sit on the art's corner, so their box follows it.
    for (const file of ["components/card-tile.tsx", "components/card-visibility.tsx"]) assert.match(read(file), /data-art-box=""/, file);
  });
});

describe("No sales, said once or not at all", () => {
  it("a post's card shows its own details instead of No sales yet, with no search link", () => {
    const html = post(card("c1", { parallel: "Silver" }), "No sales yet");
    assert.doesNotMatch(html, /No sales|No value|Search recent sales|ebay/i);
    assert.match(html, /data-price-strip="facts"/);
    assert.match(html, /Silver · #12/);
  });

  it("falls back to View card when there is nothing to add", () => {
    assert.match(post(card("c1", { cardNumber: "—" }), "No sales yet"), /data-price-strip="facts"[\s\S]*View card/);
  });

  it("lists parallel, number and grade, and leaves out Base", () => {
    assert.deepEqual(postCardFacts(card("a", { parallel: "Base" })), ["#12"]);
    assert.deepEqual(postCardFacts(card("a", { parallel: "Silver", conditionType: "graded", grade: "PSA 10" })), ["Silver", "#12", "PSA 10"]);
    assert.deepEqual(postCardFacts(card("a", { cardNumber: "" })), []);
  });

  it("keeps the strip's height for every answer, so a post never jumps", () => {
    const height = (html: string) => /data-price-strip="[^"]*" class="[^"]*\b(min-h-\d+)\b/.exec(html)?.[1];
    const all = ["…", "$412.00", "No sales yet", "Value updating"].map((text) => height(post(card("c1"), text)));
    assert.ok(all[0]);
    assert.equal(new Set(all).size, 1);
  });

  it("still says Value updating, and a real price stays a price", () => {
    assert.match(post(card("c1"), "Value updating"), /Value updating/);
    assert.match(post(card("c1"), "$412.00"), /data-price-strip="price"/);
  });

  it("a card page says it in one place", () => {
    const html = renderToStaticMarkup(createElement(NoSalesYet, { text: "No sales found yet", ebayHref: "https://example.com/x", similar: null }));
    assert.equal(html.match(/No sales/g)?.length, 1);
    assert.equal(html.match(/Search recent sales/g)?.length, 1);
    assert.doesNotMatch(html, /\$0/);
    for (const file of ["components/card-detail.tsx", "components/public-card-view.tsx"]) {
      assert.match(read(file), /<NoSalesYet\b/, file);
      assert.doesNotMatch(read(file), /No sales to show/, file);
    }
    // The owner's page drops the empty list, and the empty Value box in its menu.
    assert.match(read("components/card-detail.tsx"), /collapsePrices && flags\.hidden\.length === 0 \? null/);
  });

  it("a quoted post leaves it out too", () => {
    assert.match(read("components/quoted-post-embed.tsx"), /chip\.none \? null : chip\.text/);
    assert.doesNotMatch(read("components/quoted-post-embed.tsx"), /EbaySoldLink/);
  });
});
