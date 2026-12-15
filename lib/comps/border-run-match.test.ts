import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import { loadProductData, type ProductRecord } from "@/lib/cards/product-data";
import { withProductList } from "./known-run";
import { titleMatchesCard, type MatchCard } from "./match";

/**
 * Pricing fix 8: two rules in the shared matcher, so the scanner sheet and the card page count the
 * same sales for a paper "… Border" parallel.
 *  1. A title may leave "Border" out ("Sky Blue /499" is the Sky Blue Border /499), unless another
 *     parallel on the card's list reads the same without it at that run (Blue Pattern /150).
 *  2. A title that prints the card's exact run counts whatever color it names, when the checklist
 *     prints no other parallel of the card at that run ("Pink/Red /299" is the Fuchsia Border /299).
 * The titles are made up; the checklist is the bundled product data. Nothing is fetched.
 */

let products: readonly ProductRecord[] = [];
before(async () => {
  products = await loadProductData();
});

function miller(yearLabel: "2024" | "2025", parallel: string, serialRun: number | null, sport: string | null = "Baseball"): MatchCard {
  return withProductList(
    {
      ...(sport ? { sport } : {}),
      playerName: "Aidan Miller",
      year: Number(yearLabel),
      yearLabel,
      setBrand: "Bowman",
      cardNumber: "BP-27",
      parallel,
      serialRun,
      conditionType: "raw",
      grade: "Raw",
    },
    products,
  );
}

const counts = (card: MatchCard, title: string) => titleMatchesCard(title, card);

describe("rule 1: a title may leave 'Border' out", () => {
  it("counts 'Sky Blue /499' for the 2025 Sky Blue Border /499", () => {
    const card = miller("2025", "Sky Blue Border", 499);
    assert.equal(counts(card, "2025 Bowman 1st Aidan Miller Sky Blue /499 BP-27"), true);
    assert.equal(counts(card, "2025 Bowman 1st Aidan Miller Sky Blue Border /499 BP-27"), true);
  });

  it("never counts another print run", () => {
    const card = miller("2025", "Sky Blue Border", 499);
    assert.equal(counts(card, "2025 Bowman 1st Aidan Miller Sky Blue /399 BP-27"), false);
  });

  it("never counts another parallel's name at its own run", () => {
    assert.equal(counts(miller("2025", "Blue Border", 150), "2025 Bowman 1st Aidan Miller Sky Blue /499 BP-27"), false);
    assert.equal(counts(miller("2025", "Sky Blue Border", 499), "2025 Bowman 1st Aidan Miller Blue /150 BP-27"), false);
  });

  it("a run two parallels share: 'Blue /150' is never the 2024 Blue Border /150 (Blue Pattern is /150 too)", () => {
    const card = miller("2024", "Blue Border", 150);
    assert.equal(counts(card, "2024 Bowman Aidan Miller Blue /150 BP-27"), false);
    assert.equal(counts(card, "2024 Bowman Aidan Miller Blue Border /150 BP-27"), true);
    assert.equal(counts(card, "2024 Bowman Aidan Miller Blue Pattern /150 BP-27"), false);
  });

  it("the 2025 Blue Border /150: 'Blue /150' counts (Blue Pattern Border is /125), plain 'Blue' with no run doesn't", () => {
    const card = miller("2025", "Blue Border", 150);
    assert.equal(counts(card, "2025 Bowman Aidan Miller Blue /150 BP-27"), true);
    assert.equal(counts(card, "2025 Bowman Aidan Miller Blue BP-27"), false);
    assert.equal(counts(card, "2025 Bowman Aidan Miller Blue Pattern /125 BP-27"), false);
  });

  it("with no sport saved, every Bowman list counts: 2025-26 Bowman Basketball has Blue Refractor /150, so 'Blue /150' stays out", () => {
    const card = miller("2025", "Blue Border", 150, null);
    assert.equal(counts(card, "2025 Bowman Aidan Miller Blue /150 BP-27"), false);
    assert.equal(counts(card, "2025 Bowman Aidan Miller Blue Border /150 BP-27"), true);
  });
});

describe("rule 2: the only parallel at a print run", () => {
  it("counts 'Pink/Red /299' for the 2024 Fuchsia Border /299, the only paper /299", () => {
    const card = miller("2024", "Fuchsia Border", 299);
    assert.equal(card.runUnique, true);
    assert.equal(counts(card, "2024 Bowman 1st Aidan Miller Pink/Red /299 BP-27"), true);
    assert.equal(counts(card, "2024 Bowman Paper Prospects Aidan Miller Pink/Red 101/299 #BP-27"), true);
    assert.equal(counts(card, "2024 Bowman 1st Aidan Miller Fuchsia /299 BP-27"), true);
  });

  it("never counts a different print run", () => {
    const card = miller("2024", "Fuchsia Border", 299);
    assert.equal(counts(card, "2024 Bowman 1st Aidan Miller Pink/Red /250 BP-27"), false);
    assert.equal(counts(card, "2024 Bowman 1st Aidan Miller Purple /250 BP-27"), false);
  });

  it("never counts a run two parallels share", () => {
    // 2024 Blue Border and Blue Pattern are both /150; Green Border and Green Pattern both /99.
    const blue = miller("2024", "Blue Border", 150);
    assert.notEqual(blue.runUnique, true);
    assert.equal(counts(blue, "2024 Bowman 1st Aidan Miller Pink /150 BP-27"), false);
    const green = miller("2024", "Green Border", 99);
    assert.notEqual(green.runUnique, true);
    assert.equal(counts(green, "2024 Bowman 1st Aidan Miller Teal /99 BP-27"), false);
  });

  it("never counts another color with no print run", () => {
    const card = miller("2024", "Fuchsia Border", 299);
    assert.equal(counts(card, "2024 Bowman 1st Aidan Miller Pink/Red BP-27"), false);
  });

  it("never without the checklist: no list, no rule", () => {
    const card: MatchCard = { ...miller("2024", "Fuchsia Border", 299), runUnique: undefined, otherParallels: undefined };
    assert.equal(counts(card, "2024 Bowman 1st Aidan Miller Pink/Red /299 BP-27"), false);
  });
});

describe("Base and a colored parallel stay apart", () => {
  it("a Base card never takes a colored sale, numbered or not", () => {
    const base = miller("2024", "Base", null);
    assert.equal(counts(base, "2024 Bowman 1st Aidan Miller Pink/Red /299 BP-27"), false);
    assert.equal(counts(base, "2024 Bowman 1st Aidan Miller Fuchsia /299 BP-27"), false);
    assert.equal(counts(miller("2025", "Base", null), "2025 Bowman 1st Aidan Miller Sky Blue /499 BP-27"), false);
    assert.equal(counts(base, "2024 Bowman 1st Aidan Miller BP-27 Phillies"), true);
  });

  it("a colored parallel never takes a Base sale", () => {
    assert.equal(counts(miller("2024", "Fuchsia Border", 299), "2024 Bowman 1st Aidan Miller BP-27 Phillies"), false);
    assert.equal(counts(miller("2025", "Sky Blue Border", 499), "2025 Bowman 1st Aidan Miller BP-27 Phillies"), false);
  });
});
