import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import { loadProductData, type ProductRecord } from "@/lib/cards/product-data";
import { cardSales } from "./card-sales";
import { withProductList } from "./known-run";
import { titleMatchesCard, titleNamesOtherYear, titleSerialRuns, type MatchCard } from "./match";
import type { TrawlSoldResult } from "./types";

/**
 * Pricing fix 11: a sold title that leaves out the year OR the set (not both) counts again, on the
 * card's own number, with every other check as before. Plus the "Border" rule needing the product
 * list, and no "only parallel at its run" rule on a /1. Every card and title here is made up, and
 * nothing is fetched.
 */

let products: readonly ProductRecord[] = [];
before(async () => {
  products = await loadProductData();
});

let ids = 0;
function listing(title: string, price: number, grade: [string, string] | null = null): TrawlSoldResult {
  ids += 1;
  return {
    title,
    sale_price: price,
    shipping_price: null,
    currency: "USD",
    condition: grade ? "Graded" : "Ungraded",
    condition_raw: null,
    date_sold: "2026-11-10T18:00:00.000Z",
    buying_format: "Auction",
    item_id: `fix11-${ids}`,
    item_link: "",
    image_url: null,
    details: { grading: grade ? { graded: true, grader: grade[0], grade: grade[1], condition: null } : { graded: false, grader: null, grade: null, condition: null } },
  };
}

const NACUA: MatchCard = {
  playerName: "Puka Nacua",
  year: 2023,
  yearLabel: "2023",
  setBrand: "Donruss Optic",
  cardNumber: "238",
  parallel: "Stars",
  conditionType: "graded",
  grade: "PSA 10",
  sport: "Football",
};

const MILLER: MatchCard = {
  playerName: "Aidan Miller",
  year: 2024,
  yearLabel: "2024",
  setBrand: "Bowman",
  cardNumber: "BP-27",
  parallel: "Fuchsia Border",
  serialRun: 299,
  conditionType: "raw",
  grade: "Raw",
  sport: "Baseball",
};

/** A plain base card with no list: only the year and set rule is in play. */
const PLAIN: MatchCard = {
  playerName: "Jane Example",
  year: 2022,
  yearLabel: "2022",
  setBrand: "Panini Prizm",
  cardNumber: "77",
  conditionType: "graded",
  grade: "PSA 10",
};

describe("(a) a title missing the year or the set, not both, counts", () => {
  it("Puka Nacua Optic Stars #238 PSA 10: the '2023 Optic …' title with no 'Donruss' counts on the card page", async () => {
    const card = withProductList(NACUA, products);
    assert.equal(titleMatchesCard("Puka Nacua 2023 Optic Rated Rookie Stars #238 PSA 10 GEM MINT", card), true);
    const priced = cardSales(card, [
      listing("2023 Donruss Optic Puka Nacua Stars Prizm #238 RC PSA 10", 410, ["PSA", "10"]),
      listing("Puka Nacua 2023 Optic Rated Rookie Stars #238 PSA 10 GEM MINT", 430, ["PSA", "10"]),
      listing("2023 Panini Donruss Optic Puka Nacua RC Stars #238 PSA 10", 420, ["PSA", "10"]),
    ]);
    assert.equal(priced.count, 3);
  });

  it("Aidan Miller Bowman BP-27 Fuchsia Border /299: the year-less 'Bowman 1st Paper Pink/Red #'d …/299' title counts", () => {
    const card = withProductList(MILLER, products);
    assert.equal(titleMatchesCard("Aidan Miller Bowman 1st Paper Pink/Red #'d 232/299 Phillies BP-27", { ...card, runUnique: true }), true);
    assert.equal(titleMatchesCard("Aidan Miller Bowman 1st Paper Fuchsia /299 BP-27", card), true);
    // A title that names another set or another year is still out.
    assert.equal(titleMatchesCard("2024 Topps Aidan Miller BP-27 Pink /299", { ...card, runUnique: true }), false);
    assert.equal(titleMatchesCard("2023 Bowman Aidan Miller Fuchsia /299 BP-27", card), false);
  });

  it("'#'d 232/299' is copy 232 of /299, never a /232 run", () => {
    assert.deepEqual(titleSerialRuns("Aidan Miller Bowman 1st Paper Pink/Red #'d 232/299 BP-27"), [299]);
    assert.deepEqual(titleSerialRuns("Aidan Miller Bowman #'d to 299 BP-27"), [299]);
    assert.deepEqual([...new Set(titleSerialRuns("Aidan Miller Bowman numbered /299 BP-27"))], [299]);
  });

  it("a set-less title and a year-less title both count for a plain card", () => {
    assert.equal(titleMatchesCard("2022 Jane Example #77 PSA 10", PLAIN), true);
    assert.equal(titleMatchesCard("Prizm Jane Example #77 PSA 10", PLAIN), true);
    assert.equal(titleMatchesCard("Panini Prizm Jane Example #77 PSA 10", PLAIN), true);
  });
});

describe("(a) wrong cards stay out", () => {
  const out = (title: string, card: MatchCard = PLAIN) => assert.equal(titleMatchesCard(title, card), false, title);

  it("another card number, player, grade or parallel", () => {
    out("Prizm Jane Example #78 PSA 10");
    out("2022 Joan Sample #77 PSA 10");
    out("Prizm Jane Example #77 PSA 9", { ...PLAIN, grade: "Raw", conditionType: "raw" });
    out("2022 Jane Example #77 Silver PSA 10");
    out("Prizm Jane Example #77 Gold /10 PSA 10");
  });

  it("a title missing both the year and the set", () => {
    out("Jane Example #77 PSA 10");
    out("Jane Example 77 Rookie PSA 10");
  });

  it("a title missing the year or the set with no card number", () => {
    out("Prizm Jane Example Rookie PSA 10");
    out("2022 Jane Example Rookie PSA 10");
  });

  it("a card with no number saved needs the year and the set", () => {
    const numberless = { ...PLAIN, cardNumber: undefined, noNumber: true };
    assert.equal(titleMatchesCard("2022 Panini Prizm Jane Example PSA 10", numberless), true);
    out("Prizm Jane Example PSA 10", numberless);
    out("2022 Jane Example PSA 10", numberless);
  });

  it("a set-less title that names another set", () => {
    out("2022 Panini Mosaic Jane Example #77 PSA 10");
    out("2022 Donruss Jane Example #77 PSA 10");
    // A near spelling of the set ("Prizms" for Prizm) could be any set: out when the set is missing.
    out("2022 Prizms Jane Example #77 PSA 10");
  });

  it("an Optic Stars title with Prizm but no Optic is never the Optic finish", async () => {
    out("2023 Prizm Puka Nacua #238 Stars RC PSA 10", withProductList(NACUA, products));
  });

  it("a title that names another year is that year's card, not one missing its year", () => {
    out("2023 Prizm Jane Example #77 PSA 10");
    out("Prizm Jane Example '23 #77 PSA 10");
    assert.equal(titleNamesOtherYear("Prizm Jane Example #77 /2024", PLAIN), false, "a serial is not a year");
    assert.equal(titleNamesOtherYear("Prizm 2022-23 Jane Example #77", { ...PLAIN, yearLabel: "2022-23" }), false);
    assert.equal(titleNamesOtherYear("Prizm 2023-24 Jane Example #77", { ...PLAIN, yearLabel: "2022-23" }), true);
    assert.equal(titleNamesOtherYear("Prizm 2023 Jane Example #77", { ...PLAIN, yearLabel: "2022-23" }), true, "the second year alone could be the next season's card");
  });
});

describe("(b) 'Border' may be skipped only once the product list was read", () => {
  const card = (parallel: string, run: number, list: readonly ProductRecord[] | null) =>
    withProductList({ ...MILLER, parallel, serialRun: run, yearLabel: "2025", year: 2025 }, list);

  it("the same title counts with the list (no rival) and not with none", () => {
    const title = "2025 Bowman 1st Aidan Miller Sky Blue /499 BP-27";
    assert.equal(titleMatchesCard(title, card("Sky Blue Border", 499, products)), true);
    assert.equal(titleMatchesCard(title, card("Sky Blue Border", 499, null)), false);
    // The full name still counts with no list.
    assert.equal(titleMatchesCard("2025 Bowman 1st Aidan Miller Sky Blue Border /499 BP-27", card("Sky Blue Border", 499, null)), true);
  });

  it("Blue Border /150 beside Blue Pattern /150: 'Blue /150' is never the Blue Border", () => {
    const blue = withProductList({ ...MILLER, parallel: "Blue Border", serialRun: 150 }, products);
    assert.equal(titleMatchesCard("2024 Bowman 1st Aidan Miller Blue /150 BP-27", blue), false);
    assert.equal(titleMatchesCard("2024 Bowman 1st Aidan Miller Blue Border /150 BP-27", blue), true);
  });
});

describe("(c) a /1 is never named by its run alone", () => {
  const LIST: ProductRecord[] = [
    {
      sport: "Baseball",
      yearLabel: "2030",
      product: "Starlight",
      manufacturer: "Example",
      parallels: [
        { subset: "Base", name: "Base", serialRun: null },
        { subset: "Base", name: "Gold Glow", serialRun: 50 },
        { subset: "Base", name: "Superfractor", serialRun: 1 },
      ],
    },
  ];
  const SUPER: MatchCard = {
    playerName: "Jane Example",
    year: 2030,
    yearLabel: "2030",
    setBrand: "Starlight",
    cardNumber: "12",
    parallel: "Superfractor",
    serialRun: 1,
    conditionType: "raw",
    grade: "Raw",
    sport: "Baseball",
  };

  it("the list prints no other /1, and a 1/1 title naming another color is still out", () => {
    const card = withProductList(SUPER, LIST);
    assert.equal(card.runUnique, undefined);
    assert.equal(titleMatchesCard("2030 Starlight Jane Example #12 Red 1/1", card), false);
    assert.equal(titleMatchesCard("2030 Starlight Jane Example #12 Superfractor 1/1", card), true);
  });

  it("a run above 1 keeps the rule", () => {
    const gold = withProductList({ ...SUPER, parallel: "Gold Glow", serialRun: 50 }, LIST);
    assert.equal(gold.runUnique, true);
  });
});
