import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loadProductData } from "@/lib/cards/product-data";
import { withProductList } from "./known-run";
import { titleMatchesCard, type MatchCard } from "./match";

/**
 * Fix 5 (docs/pricing-deep-dive.md): a parallel with an everyday-word name (Stars, Holo) lost real
 * sales when the seller added the product's own finish word: "Stars Prizm" on a Donruss Optic
 * Stars read as the Prizm set, so the card showed no sales. The finish word and standard labels
 * (Rated Rookie, RC) are kept; another parallel or color is still dropped.
 * The titles are modeled on how sellers word these cards, not copied from real listings.
 */

const nacua = (parallel: string): MatchCard => ({
  playerName: "Puka Nacua",
  year: 2023,
  yearLabel: "2023",
  setBrand: "Donruss Optic",
  cardNumber: "238",
  parallel,
  conditionType: "graded",
  grade: "PSA 10",
  sport: "Football",
  isRookie: true,
});

/** The card as the card page and refresh read it: with its own product list. */
const listed = async (parallel: string) => withProductList(nacua(parallel), await loadProductData());

/**
 * Kept with the product list, as the card page, refresh and scanner sheet read the card. With no
 * list the matcher stays strict: it can't tell "Stars" from another parallel's name.
 */
const keeps = (parallel: string, title: string) =>
  it(`${parallel} keeps "${title}"`, async () => {
    assert.equal(titleMatchesCard(title, await listed(parallel)), true);
  });
/** Dropped with the product list and with none. */
const drops = (parallel: string, title: string) =>
  it(`${parallel} drops "${title}"`, async () => {
    assert.equal(titleMatchesCard(title, await listed(parallel)), false, "with the product list");
    assert.equal(titleMatchesCard(title, nacua(parallel)), false, "with no product list");
  });
/** "Stars" is on the Optic list, not on the general parallel word list: only the list can name it. */
const dropsListed = (parallel: string, title: string) =>
  it(`${parallel} drops "${title}" (product list)`, async () => {
    assert.equal(titleMatchesCard(title, await listed(parallel)), false);
  });

describe("an Optic Stars keeps titles that add the product's finish word or a rookie label", () => {
  keeps("Stars", "2023 Donruss Optic Puka Nacua #238 Stars Prizm Rated Rookie RC PSA 10");
  keeps("Stars", "2023 Panini Donruss Optic Puka Nacua Rated Rookie Stars #238 PSA 10 Gem Mint");
  keeps("Stars", "2023 Donruss Optic Rated Rookie Stars Prizm Puka Nacua #238 Rams PSA 10");
  keeps("Stars", "2023 Donruss Optic Puka Nacua #238 Stars Rated Rookie Prizm RC PSA 10");
  keeps("Stars", "2023 Donruss Optic Puka Nacua #238 Stars Holo Rookie PSA 10");
  keeps("Stars", "2023 Donruss Optic Puka Nacua #238 RR Stars Prizms RC PSA 10");
});

describe("an Optic Stars still drops another parallel or color", () => {
  drops("Stars", "2023 Donruss Optic Puka Nacua #238 Stars Pink Prizm RC PSA 10");
  drops("Stars", "2023 Donruss Optic Puka Nacua #238 Red Stars Prizm RC PSA 10");
  drops("Stars", "2023 Donruss Optic Puka Nacua #238 Purple Stars Rated Rookie PSA 10");
  drops("Stars", "2023 Donruss Optic Puka Nacua #238 Stars Gold Prizm /10 RC PSA 10");
  drops("Stars", "2023 Donruss Optic Puka Nacua #238 Holo Prizm Rated Rookie RC PSA 10");
  drops("Stars", "2023 Donruss Optic Puka Nacua #238 Rated Rookie Prizm RC PSA 10");
  drops("Stars", "2023 Donruss Optic Puka Nacua #238 Wave Prizm /300 RC PSA 10");
  drops("Stars", "2023 Prizm Puka Nacua #238 Stars RC PSA 10");
});

describe("an Optic Holo keeps the finish word and drops other parallels", () => {
  keeps("Holo", "2023 Donruss Optic Puka Nacua #238 Holo Prizm RC PSA 10");
  keeps("Holo", "2023 Donruss Optic Puka Nacua #238 Holo Rated Rookie Prizm RC PSA 10");
  keeps("Holo", "2023 Donruss Optic Rated Rookie Puka Nacua #238 Holo PSA 10");

  drops("Holo", "2023 Donruss Optic Puka Nacua #238 Holo Gold Prizm /10 RC PSA 10");
  drops("Holo", "2023 Donruss Optic Puka Nacua #238 Red Holo RC PSA 10");
  dropsListed("Holo", "2023 Donruss Optic Puka Nacua #238 Stars Holo RC PSA 10");
  drops("Holo", "2023 Donruss Optic Puka Nacua #238 Wave Prizm /300 RC PSA 10");
  drops("Holo", "2023 Donruss Optic Puka Nacua #238 Rated Rookie RC PSA 10");
});

describe("other everyday-word Optic parallels still keep their finish word", () => {
  keeps("Wave", "2023 Donruss Optic Puka Nacua #238 Wave Prizm /300 RC PSA 10");
  keeps("Wave", "2023 Donruss Optic Puka Nacua #238 Wave Rated Rookie Prizm /300 PSA 10");
  drops("Wave", "2023 Donruss Optic Puka Nacua #238 Red Wave Prizm RC PSA 10");
  keeps("Ice", "2023 Donruss Optic Puka Nacua #238 Ice Rated Rookie Prizm RC PSA 10");
  dropsListed("Ice", "2023 Donruss Optic Puka Nacua #238 Ice Stars Prizm RC PSA 10");
});

describe("with no product list the matcher stays strict", () => {
  it("an Optic Stars with no list still drops a finish-word title (open beats wrong)", () => {
    assert.equal(titleMatchesCard("2023 Donruss Optic Puka Nacua #238 Stars Prizm Rated Rookie RC PSA 10", nacua("Stars")), false);
  });
});

describe("an Optic base card does not pick up parallel sales", () => {
  keeps("Base", "2023 Donruss Optic Puka Nacua #238 Rated Rookie RC PSA 10");
  drops("Base", "2023 Donruss Optic Puka Nacua #238 Rated Rookie Prizm RC PSA 10");
  drops("Base", "2023 Donruss Optic Puka Nacua #238 Holo Prizm RC PSA 10");
  drops("Base", "2023 Donruss Optic Puka Nacua #238 Stars Prizm Rated Rookie RC PSA 10");
  drops("Base", "2023 Donruss Optic Puka Nacua #238 Rated Rookie Holo RC PSA 10");
});
