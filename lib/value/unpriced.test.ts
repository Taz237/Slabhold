import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SportsCard } from "@/lib/types";
import type { CardValueResult } from "./types";
import { unpricedCollection, unpricedReason } from "./unpriced";

const card = (id: string, edit: Partial<SportsCard> = {}) =>
  ({ id, playerName: "Jordan Love", year: 2020, yearLabel: "", setBrand: "Prizm", cardNumber: "302", noNumber: false, grade: "PSA 10", conditionType: "graded", parallel: "Base", serialRun: null, isAuto: false, ...edit }) as SportsCard;
const value = (edit: Partial<CardValueResult> = {}): CardValueResult => ({ status: "no_sales", median: null, low: null, high: null, nSales: 0, matchedAt: "2026-12-20T00:00:00Z", ...edit });

describe("why a card has no price", () => {
  it("says no recent sales only when it was really looked up", () => {
    assert.equal(unpricedReason(card("a"), value()), "none");
    assert.equal(unpricedReason(card("a"), undefined), "checking");
    assert.equal(unpricedReason(card("a"), value({ matchedAt: null })), "checking");
    assert.equal(unpricedReason(card("a"), value({ status: "unavailable" })), "checking");
  });

  it("knows a missing detail, no card number, and a sale too thin to price on", () => {
    assert.equal(unpricedReason(card("a", { cardNumber: "" }), value({ matchedAt: null })), "details");
    assert.equal(unpricedReason(card("a", { cardNumber: "", noNumber: true }), undefined), "number");
    assert.equal(unpricedReason(card("a", { cardNumber: "", noNumber: true }), value()), "number", "also when it was looked up back when it had one");
    const insert = { cardNumber: "", noNumber: true, setBrand: "Prizm Color Blast", parallel: "Color Blast", insertName: "Color Blast" };
    assert.equal(unpricedReason(card("a", insert), value()), "none", "a named insert is looked up without one");
    assert.equal(unpricedReason(card("a", insert), undefined), "checking");
    assert.equal(unpricedReason(card("a", { isAuto: true }), value({ status: "ok", median: 3, nSales: 1 })), "few");
    assert.equal(unpricedReason(card("a"), value({ status: "ok", median: 30, nSales: 3 })), null);
  });
});

describe("the words for a collection with no prices", () => {
  it("leads with what they can fix", () => {
    const got = unpricedCollection([card("a", { cardNumber: "" }), card("b")], new Map([["b", value()]]));
    assert.equal(got?.line, "1 of 2 cards needs a detail");
    assert.match(got?.detail ?? "", /marked Needs/);
  });

  it("only says we keep checking about cards that are checked", () => {
    assert.match(unpricedCollection([card("a")], new Map([["a", value()]]))?.detail ?? "", /We keep checking/);
    for (const cards of [[card("a", { noNumber: true, cardNumber: "" })], [card("a")]]) {
      const got = unpricedCollection(cards, new Map());
      assert.doesNotMatch(`${got?.line} ${got?.detail}`, /No recent sales|keep checking/);
    }
  });

  it("is nothing with no cards, or once one has a price", () => {
    assert.equal(unpricedCollection([], new Map()), null);
    assert.equal(unpricedCollection([card("a"), card("b")], new Map([["a", value({ status: "ok", median: 30, nSales: 3 })]])), null);
  });
});
