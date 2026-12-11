import "@/lib/test/server-only-stub";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loadProductData } from "@/lib/cards/product-data";
import { withProductList } from "@/lib/comps/known-run";
import { buildSoldSearchPlan, buildSoldSearchQuery, titleMatchesCard, type MatchCard } from "@/lib/comps/match";
import { MAX_TRAWL_CALLS_PER_REFRESH, runSoldSearch, TRAWL_PAGE_SIZE, type SoldSearchFetch } from "@/lib/comps/sold-search";
import type { TrawlSoldResult } from "@/lib/comps/types";

/** The card from the report: a raw 2026-27 Topps Labaron Philon Jr. #277 Gold Sandglitter /50. */
const PHILON: MatchCard = {
  playerName: "Labaron Philon Jr.",
  year: 2026,
  yearLabel: "2026-27",
  setBrand: "Topps",
  cardNumber: "277",
  parallel: "Sandglitter Gold",
  serialRun: 50,
  sport: "Basketball",
};

async function philon(): Promise<MatchCard> {
  return withProductList(PHILON, await loadProductData());
}

/** Real ways sellers title this exact card. */
const EXACT = [
  "2026-27 Topps Labaron Philon Jr. #277 Gold Sandglitter /50",
  "2026-27 Topps Basketball Labaron Philon Jr #277 Sandglitter Gold 12/50 RC",
  "2026-27 Topps Labaron Philon Jr 277 Gold Sand Glitter 12/50 Rookie",
  "2026-27 Topps Labaron Philon 277 Gold Sand Glitter /50 RC Pelicans",
  "2026 Topps Labaron Philon Jr. RC #277 Gold Sand Glitter 33/50",
  "LaBaron Philon Jr 2026-27 Topps Sand-Glitter Gold #277 #d /50",
  "2026-27 Topps NBA Philon Jr. Gold Sandglitter Rookie #277 07/50",
  "2026-27 Topps Philon #277 Gold SandGlitter 41/50 RC",
  // A real sold title (Nov 21, 2026): the parallel misspelled, no card number, only the serial.
  "2026-27 Topps Basketball LaBaron Philon Jr. Gold Sandglitttter Rookie Card #50/50",
];

/**
 * A real sold title (Nov 20, 2026): #277 and Gold /50, never "Sandglitter". The checklist has five
 * Gold /50 parallels for this card (Gold Rainbow, Gold Sandglitter, Gold Holo Foil, Gold Diamante,
 * Season Tip Off Gold Foil), so the color and the run do not point to one: it stays dropped.
 */
const GOLD_50_NO_NAME = "2026-27 Topps Labaron Philon Jr Gold / 50 RC Rookie SP #277";

/** Close, but another card. */
const NEAR_MISSES = [
  "2026-27 Topps Labaron Philon Jr. #277 Black Sandglitter 5/10",
  "2026-27 Topps Labaron Philon Jr. #277 Black /10",
  "2026-27 Topps Labaron Philon Jr. #277 Sand Glitter RC",
  "2026-27 Topps Labaron Philon Jr. #277 Orange Sand Glitter /25",
  "2026-27 Topps Labaron Philon Jr. #277 Gold Rainbow Foil /50",
  "2026-27 Topps Labaron Philon Jr. #277 Gold /50",
  "2026-27 Topps Labaron Philon Jr. #277 RC Base",
  "2026-27 Topps Labaron Philon Jr. #277 RC",
  "2026-27 Topps Labaron Philon Jr. #277 Gold Sand Glitter /50 PSA 10",
  "2026-27 Topps Labaron Philon Jr. #277 Gold Sand Glitter /50 Lot of 2",
  "2026-27 Topps Labaron Philon Jr. Gold Sand Glitter /50 Lot (2) #277",
  "2026-27 Topps Chrome Labaron Philon Jr. #277 Gold Sand Glitter /50",
  "2026-27 Topps Labaron Philon Jr. #277 Gold Sand Glitter Auto /50",
  "2026-27 Topps Labaron Philon Jr. #277 Gold Sand Glitter 3/25",
  "2026-27 Topps Jeremiah Fears #278 Gold Sand Glitter /50",
  "2025-26 Topps Labaron Philon Jr. #277 Gold Sand Glitter /50",
  "2026-27 Topps Labaron Philon Jr. #277 Target BLACK OUT",
  "2026-27 Topps Labaron Philon Jr. #277 Black 44/75",
  "2026-27 Topps Labaron Philon Jr. #277 Purple Holo Foil /250",
  "2026-27 Topps Labaron Philon Jr. #277 Purple Foil /250",
  "2026-27 Topps Labaron Philon Jr. #277 Rainbow Foil RC",
  "2026-27 Topps Labaron Philon Jr. #277 Gold Rainbow Foil 12/50",
  "2026-27 Topps Labaron Philon Jr. #277 Gold Holo Foil /50",
  "2026-27 Topps Labaron Philon Jr. #277 Gold Diamante /50",
  "2026-27 Topps Labaron Philon Jr. #277 Gold /2026",
  "2026-27 Topps Labaron Philon Jr. #277 Gold Sandglitttter /25",
  // No card number: every part has to match, and no other card number may be in the title.
  "2026-27 Topps Basketball LaBaron Philon Jr. Gold Sandglitter Rookie Card",
  "2026-27 Topps Basketball LaBaron Philon Jr. Gold Rainbow Rookie Card #50/50",
  "2026-27 Topps Basketball LaBaron Philon Jr. Gold Rookie Card #50/50",
  "2026-27 Topps Basketball LaBaron Philon Jr. Black Sandglitttter Rookie Card #10/10",
  "2026-27 Topps Basketball LaBaron Philon Jr. Gold Sandglitter #RC-12 #50/50",
  "2026-27 Topps Basketball Philon Gold Sandglitter Rookie Card #50/50",
  // No "#277", and another number that could be a card number: a bare 3-digit number or a code.
  "2026-27 Topps LaBaron Philon Jr. Gold Sandglitter 278 12/50",
  "2026-27 Topps Basketball LaBaron Philon Jr. Gold Sandglitter RC-19 12/50",
  "2026-27 Topps Basketball LaBaron Philon Jr. Gold Sandglitter 81BR-19 #50/50",
  "2026-27 Topps Basketball LaBaron Philon Jr. Gold Sandglitter Rookie 140 /50",
  "2026-27 Topps Basketball Lot LaBaron Philon Jr. Gold Sandglitter #50/50",
  GOLD_50_NO_NAME,
];

describe("the sold search is wide, the matcher stays strict", () => {
  it("searches with the few words every seller writes", () => {
    assert.equal(buildSoldSearchQuery(PHILON), "2026 Topps Philon 277 Gold");
  });

  it("leaves out the words sellers skip or spell differently", () => {
    const query = buildSoldSearchQuery(PHILON);
    assert.doesNotMatch(query, /#/);
    assert.doesNotMatch(query, /Jr/i);
    assert.doesNotMatch(query, /\/50/);
    assert.doesNotMatch(query, /Sandglitter/i);
    assert.doesNotMatch(query, /Labaron/i);
    assert.doesNotMatch(query, /2026-27/);
  });

  it("keeps the grade for a slab, drops Panini, and keeps a card code whole", () => {
    assert.equal(
      buildSoldSearchQuery({ playerName: "Cooper Flagg", year: 2025, yearLabel: "2025-26", setBrand: "Panini Prizm", cardNumber: "301", parallel: "Silver Prizm", grade: "PSA 10", conditionType: "graded" }),
      "2025 Prizm Flagg 301 Silver PSA 10",
    );
    assert.equal(
      buildSoldSearchQuery({ playerName: "Aidan Miller", year: 2024, setBrand: "Bowman Chrome", cardNumber: "BCP-27", parallel: "Fuchsia Refractor", serialRun: 299 }),
      "2024 Bowman Chrome Miller BCP-27 Fuchsia Refractor",
    );
    assert.equal(
      buildSoldSearchQuery({ playerName: "Darryl Strawberry", year: 1987, setBrand: "Topps", cardNumber: "460", parallel: "Base" }),
      "1987 Topps Strawberry 460",
    );
  });

  it("a parallel with no plain color word searches by its name, with one looser search held back", () => {
    const plain = { ...PHILON, parallel: "Sandglitter", serialRun: null };
    assert.deepEqual(buildSoldSearchPlan(plain), { primary: "2026 Topps Philon 277 Sandglitter", looser: "2026 Topps Philon 277", looserBelow: 1 });
    assert.deepEqual(buildSoldSearchPlan(PHILON), { primary: "2026 Topps Philon 277 Gold", looser: null });
    assert.equal(buildSoldSearchPlan({ ...PHILON, parallel: "Base" }).looser, null);
  });

  it("can find a title with no card number: one looser search without it, for a parallel the checklist backs", async () => {
    const card = await philon();
    assert.equal(card.numberOptional, true);
    assert.deepEqual(buildSoldSearchPlan(card), { primary: "2026 Topps Philon 277 Gold", looser: "2026 Topps Philon Gold", looserBelow: 3 });
    // Gold Rainbow /50 is also an insert parallel (Rookie Code): with no card number it could be either card.
    const rainbow = withProductList({ ...PHILON, parallel: "Gold Rainbow" }, await loadProductData());
    assert.equal(rainbow.numberOptional, undefined);
    assert.equal(buildSoldSearchPlan(rainbow).looser, null);
  });

  it("keeps the whole name when there is no card number to lean on", () => {
    assert.equal(
      buildSoldSearchQuery({ playerName: "Jonathon Brooks", year: 2024, setBrand: "Panini Prizm", noNumber: true, parallel: "Color Blast" }),
      "2024 Prizm Jonathon Brooks Color Blast",
    );
  });
});

describe("the Philon Gold Sandglitter /50: seller spellings", () => {
  it("keeps every real way of writing the card", async () => {
    const card = await philon();
    for (const title of EXACT) assert.equal(titleMatchesCard(title, card), true, title);
  });

  it("still drops every near miss", async () => {
    const card = await philon();
    for (const title of NEAR_MISSES) assert.equal(titleMatchesCard(title, card), false, title);
  });

  it("reads a print run written as 12/50, and never another run", async () => {
    const card = await philon();
    assert.equal(titleMatchesCard("2026-27 Topps Philon #277 Gold Sandglitter 12/50", card), true);
    assert.equal(titleMatchesCard("2026-27 Topps Philon #277 Gold Sandglitter 12/99", card), false);
  });

  it("keeps a title that names Gold Sandglitter and prints no run: the checklist says it is always /50", async () => {
    const card = await philon();
    assert.equal(card.runFromChecklist, true);
    assert.equal(titleMatchesCard("2026-27 Topps Labaron Philon Jr. #277 Gold Sandglitter RC", card), true);
    assert.equal(titleMatchesCard("2026-27 Topps Philon 277 Gold Sand Glitter Rookie Pelicans", card), true);
    // Without the parallel's full name the run cannot stand in for it.
    assert.equal(titleMatchesCard("2026-27 Topps Labaron Philon Jr. #277 Gold RC", card), false);
    // With no checklist for the card, the typed run stays required.
    assert.equal(titleMatchesCard("2026-27 Topps Labaron Philon Jr. #277 Gold Sandglitter RC", PHILON), false);
  });

  it("a color word plus the print run names the parallel only when the checklist has one that fits", async () => {
    const data = await loadProductData();
    // One Blue /500 for this card (Blue Sandglitter; Blue Rainbow is /150): "Blue /500" is it.
    const blue = withProductList({ ...PHILON, parallel: "Blue Sandglitter", serialRun: 500 }, data);
    assert.equal(blue.colorRunUnique, true);
    assert.equal(titleMatchesCard("2026-27 Topps Labaron Philon Jr Blue / 500 RC Rookie SP #277", blue), true);
    assert.equal(titleMatchesCard("2026-27 Topps Labaron Philon Jr #277 Blue 101/500", blue), true);
    assert.equal(titleMatchesCard("2026-27 Topps Labaron Philon Jr #277 Blue RC", blue), false, "no run, no name");
    assert.equal(titleMatchesCard("2026-27 Topps Labaron Philon Jr #277 Blue /150", blue), false, "another run");
    assert.equal(titleMatchesCard("2026-27 Topps Labaron Philon Jr #277 Blue Rainbow /500", blue), false, "names another parallel");
    // Five Gold /50 parallels for this card: "Gold /50" fits more than one.
    const gold = await philon();
    assert.equal(gold.colorRunUnique, undefined);
    assert.equal(titleMatchesCard(GOLD_50_NO_NAME, gold), false);
    // Two Purple /250 (Purple Rainbow, Purple Holo Foil): still dropped.
    const purple = withProductList({ ...PHILON, parallel: "Purple Holo Foil", serialRun: 250 }, data);
    assert.equal(purple.colorRunUnique, undefined);
    assert.equal(titleMatchesCard("2026-27 Topps Labaron Philon Jr #277 Purple /250", purple), false);
    // No checklist for the card: never.
    assert.equal(titleMatchesCard("2026-27 Topps Labaron Philon Jr Blue / 500 RC #277", { ...PHILON, parallel: "Blue Sandglitter", serialRun: 500 }), false);
  });

  it("a title with no card number is dropped when another number in it could be one", async () => {
    const card = await philon();
    const numberless = "2026-27 Topps Basketball LaBaron Philon Jr. Gold Sandglitter Rookie Card";
    // The serial, the year and the run are not card numbers.
    assert.equal(titleMatchesCard(`${numberless} 12/50`, card), true);
    assert.equal(titleMatchesCard(`${numberless} 012/50`, card), true);
    assert.equal(titleMatchesCard(`${numberless} #'d /50`, card), true);
    // Another card number, bare or as a code, is.
    assert.equal(titleMatchesCard("2026-27 Topps LaBaron Philon Jr. Gold Sandglitter 278 12/50", card), false);
    assert.equal(titleMatchesCard(`${numberless} RC-19 12/50`, card), false);
    assert.equal(titleMatchesCard(`${numberless} 81BR-19 12/50`, card), false);
    // The card's own number still counts, bare or with "#".
    assert.equal(titleMatchesCard("2026-27 Topps LaBaron Philon Jr. Gold Sandglitter 277 12/50", card), true);
  });

  it("does not let a dropped Jr. match a different player", async () => {
    const card = await philon();
    assert.equal(titleMatchesCard("2026-27 Topps Derik Queen #277 Gold Sand Glitter /50", card), false);
  });
});

function row(id: string, title: string): TrawlSoldResult {
  return {
    title,
    sale_price: 20,
    shipping_price: null,
    currency: "$",
    condition: "",
    condition_raw: null,
    date_sold: "2026-12-01T00:00:00.000Z",
    buying_format: "",
    item_id: id,
    item_link: `https://example.test/${id}`,
    image_url: null,
  };
}

function fetcher(pages: Record<string, TrawlSoldResult[]>) {
  const calls: { query: string; maxPages: number }[] = [];
  const fetchSold: SoldSearchFetch = async (query, options) => {
    calls.push({ query, maxPages: options.maxPages });
    const results = pages[`${query}|${options.maxPages}`];
    return results ? { ok: true, body: { results } } : { ok: false };
  };
  return { calls, fetchSold };
}

const keptExact = (results: TrawlSoldResult[]) => results.filter((result) => EXACT.includes(result.title)).length;

describe("Trawl calls per refresh", () => {
  it("makes 1 call when the first search finds enough exact sales", async () => {
    const { calls, fetchSold } = fetcher({ "q|1": EXACT.slice(0, 3).map((title, index) => row(`a${index}`, title)) });
    const out = await runSoldSearch({ plan: { primary: "q", looser: "loose" }, fetchSold, kept: keptExact });
    assert.equal(out.ok, true);
    assert.deepEqual(calls, [{ query: "q", maxPages: 1 }]);
  });

  it("makes 1 call when the first page is not full and a looser search cannot help", async () => {
    const { calls, fetchSold } = fetcher({ "q|1": [row("a", EXACT[0])] });
    const out = await runSoldSearch({ plan: { primary: "q", looser: null }, fetchSold, kept: keptExact });
    assert.equal(out.ok && out.results.length, 1);
    assert.equal(calls.length, 1);
  });

  it("reads a second page only when the first is full and exact sales are still few", async () => {
    const full = Array.from({ length: TRAWL_PAGE_SIZE }, (_unused, index) => row(`n${index}`, NEAR_MISSES[0]));
    const deeper = [...full, row("x1", EXACT[0]), row("x2", EXACT[1])];
    const { calls, fetchSold } = fetcher({ "q|1": full, "q|2": deeper });
    const out = await runSoldSearch({ plan: { primary: "q", looser: "loose" }, fetchSold, kept: keptExact });
    assert.deepEqual(calls, [{ query: "q", maxPages: 1 }, { query: "q", maxPages: 2 }]);
    assert.equal(out.ok && out.results.length, TRAWL_PAGE_SIZE + 2);
    assert.equal(out.ok && out.calls, 2);
  });

  it("tries the looser search once, only when nothing matched", async () => {
    const { calls, fetchSold } = fetcher({ "q|1": [row("n", NEAR_MISSES[0])], "loose|1": [row("n", NEAR_MISSES[0]), row("x", EXACT[2])] });
    const out = await runSoldSearch({ plan: { primary: "q", looser: "loose" }, fetchSold, kept: keptExact });
    assert.deepEqual(calls, [{ query: "q", maxPages: 1 }, { query: "loose", maxPages: 1 }]);
    assert.deepEqual(out.ok && out.results.map((result) => result.item_id), ["n", "x"]);
  });

  it("a search without the card number runs when fewer than 3 exact sales were found", async () => {
    const plan = { primary: "q", looser: "loose", looserBelow: 3 };
    const { calls, fetchSold } = fetcher({ "q|1": [row("a", EXACT[0]), row("b", EXACT[1])], "loose|1": [row("a", EXACT[0]), row("c", EXACT[8])] });
    const out = await runSoldSearch({ plan, fetchSold, kept: keptExact });
    assert.deepEqual(calls, [{ query: "q", maxPages: 1 }, { query: "loose", maxPages: 1 }]);
    assert.deepEqual(out.ok && out.results.map((result) => result.item_id), ["a", "b", "c"]);

    const enough = fetcher({ "q|1": EXACT.slice(0, 3).map((title, index) => row(`a${index}`, title)) });
    await runSoldSearch({ plan, fetchSold: enough.fetchSold, kept: keptExact });
    assert.equal(enough.calls.length, 1);
  });

  it("does not try the looser search when one or two exact sales were found", async () => {
    const { calls, fetchSold } = fetcher({ "q|1": [row("x", EXACT[0])] });
    await runSoldSearch({ plan: { primary: "q", looser: "loose" }, fetchSold, kept: keptExact });
    assert.equal(calls.length, 1);
  });

  it("never makes more than 2 calls, and skips the second when the limit says no", async () => {
    assert.equal(MAX_TRAWL_CALLS_PER_REFRESH, 2);
    const { calls, fetchSold } = fetcher({ "q|1": [], "loose|1": [] });
    await runSoldSearch({ plan: { primary: "q", looser: "loose" }, fetchSold, kept: keptExact });
    assert.equal(calls.length, 2);

    const held = fetcher({ "q|1": [], "loose|1": [row("x", EXACT[0])] });
    const out = await runSoldSearch({ plan: { primary: "q", looser: "loose" }, fetchSold: held.fetchSold, kept: keptExact, allowSecond: async () => false });
    assert.equal(held.calls.length, 1);
    assert.equal(out.ok && out.results.length, 0);
  });

  it("keeps the first results when the second call fails, and fails when the first does", async () => {
    const { fetchSold } = fetcher({ "q|1": [row("n", NEAR_MISSES[0])] });
    const out = await runSoldSearch({ plan: { primary: "q", looser: "loose" }, fetchSold, kept: keptExact });
    assert.equal(out.ok && out.results.length, 1);
    const none = await runSoldSearch({ plan: { primary: "missing", looser: null }, fetchSold, kept: keptExact });
    assert.equal(none.ok, false);
  });
});
