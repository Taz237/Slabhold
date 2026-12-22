import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildQueryKey } from "./query-key";
import { asLookupCard } from "./lookup-card";
import { buildSoldSearchPlan, titleHasCardNumber, titleMatchesCard, type MatchCard } from "./match";
import { plainParallelName, plainSetName } from "./seller-names";

const card = (over: Partial<MatchCard>): MatchCard => ({ playerName: "VJ Edgecombe", year: 2025, yearLabel: "2025-26", setBrand: "Panini Select", cardNumber: "20", parallel: "Base", sport: "Basketball", conditionType: "raw", grade: "Raw", ...over });

describe("a card as sellers write it", () => {
  it("cleans a typed set name and leaves whole ones alone", () => {
    for (const [saved, plain] of [
      ["Paniniprizm", "Panini prizm"], ["Panini - Noir Basketball", "Panini Noir"], ["Panini Impeccable Baseball", "Panini Impeccable"], ["U.D. Draft Edition", "Upper Deck Draft Edition"],
      ["Topps x Bob Ross The Joy of Baseball", "Topps Bob Ross The Joy of Baseball"], ["Topps Basketball", "Topps Basketball"], ["Bowman Football", "Bowman Football"], ["Panini Donruss Football", "Panini Donruss Football"],
      ["Panini", "Panini"], ["E-X", "E-X"], ["SPx", "SPx"], ["", ""],
    ] as const) assert.equal(plainSetName(saved), plain, saved);
  });

  it("reads our own Select names as the parallel plus its level", () => {
    assert.deepEqual(plainParallelName("Panini Select", "Set - Concourse - Blue Prizms"), { parallel: "Blue", level: "concourse" });
    assert.deepEqual(plainParallelName("Panini Select", "Premier Level Black and Gold Prizm Die-Cut"), { parallel: "Black and Gold Die-Cut", level: "premier" });
    assert.deepEqual(plainParallelName("Panini Select", "Concourse"), { parallel: "Concourse", level: null });
    assert.deepEqual(plainParallelName("Panini Prizm", "Prizms"), { parallel: "Prizms", level: null });
    assert.deepEqual(plainParallelName("Panini Prizm Black", "Prizms Black"), { parallel: "Prizms Black", level: null });
    // Only Select has levels, and a Donruss "Pink Prizm" keeps its words.
    assert.deepEqual(plainParallelName("Topps Chrome", "Concourse Blue"), { parallel: "Concourse Blue", level: null });
    assert.deepEqual(plainParallelName("Donruss", "Pink Prizm"), { parallel: "Pink Prizm", level: null });
  });

  it("never takes the Prizm set for a Select, or another level", () => {
    const zebra = card({ parallel: "Concourse Zebra Prizms" });
    assert.ok(titleMatchesCard("2025-26 Select VJ Edgecombe Zebra Prizm #20", zebra));
    for (const title of [
      "2025-26 Panini Prizm VJ Edgecombe Zebra Prizm #20", "2025-26 VJ Edgecombe Zebra Prizm #20", "2025-26 Panini Prizm VJ Edgecombe Select Zebra #20",
      "2025-26 Select VJ Edgecombe Zebra Courtside #20", "2025-26 Select VJ Edgecombe Zebra Shock #20 PSA 9", "2025-26 Select VJ Edgecombe Silver Prizm #20",
    ]) assert.equal(titleMatchesCard(title, zebra), false, title);
  });

  it("keeps Blue and Blue Prizms apart when the list prints both", () => {
    const others = ["Set - Concourse - Blue", "Set - Courtside - Blue"];
    const prizms = card({ parallel: "Set - Concourse - Blue Prizms", otherParallels: others });
    const plain = card({ parallel: "Set - Concourse - Blue", otherParallels: ["Set - Concourse - Blue Prizms"] });
    const [withWord, without] = ["2025-26 Select VJ Edgecombe Concourse Blue Prizm #20", "2025-26 Select VJ Edgecombe Concourse Blue #20"];
    assert.deepEqual([titleMatchesCard(withWord, prizms), titleMatchesCard(without, prizms)], [true, false]);
    assert.deepEqual([titleMatchesCard(withWord, plain), titleMatchesCard(without, plain)], [false, true]);
    // One of them on the list: either wording is it.
    assert.ok(titleMatchesCard(without, card({ parallel: "Concourse Blue Prizms", otherParallels: ["Concourse Red Prizms"] })));
  });

  it("takes Bowman Chrome for a BC number only, never Sapphire, University or Topps Chrome", () => {
    const bowman = card({ setBrand: "Bowman", cardNumber: "BCP-76" });
    assert.ok(titleMatchesCard("2025-26 Bowman Chrome VJ Edgecombe #BCP-76", bowman));
    for (const title of ["2025-26 Bowman Chrome Sapphire VJ Edgecombe #BCP-76", "2025-26 Bowman Chrome University VJ Edgecombe #BCP-76", "2025-26 Topps Chrome VJ Edgecombe #BCP-76", "2025-26 Bowman Chrome VJ Edgecombe Refractor #BCP-76"]) {
      assert.equal(titleMatchesCard(title, bowman), false, title);
    }
    assert.equal(titleMatchesCard("2025-26 Bowman Chrome VJ Edgecombe #76", card({ setBrand: "Bowman", cardNumber: "76" })), false);
  });

  it("reads a number with or without the dash after its letters, never two numbers as one", () => {
    assert.ok(titleHasCardNumber("Nabers #BCV76", "BCV-76"));
    assert.ok(titleHasCardNumber("Nabers BCV-76", "BCV76"));
    assert.ok(titleHasCardNumber("Harper ADADHA", "AD-ADHA"));
    for (const [title, number] of [["Card #1-23", "123"], ["Card #123", "1-23"], ["Card #T1-2", "T-12"], ["Card BCV-767", "BCV-76"], ["Card XBCV76", "BCV-76"], ["Card #A3", "3"]]) assert.equal(titleHasCardNumber(title, number), false, title);
  });

  it("searches the words sellers use", () => {
    assert.equal(buildSoldSearchPlan(card({ parallel: "Concourse Zebra Prizms" })).primary, "2025 Select Edgecombe 20 Zebra");
    assert.equal(buildSoldSearchPlan(card({ parallel: "Courtside Purple Cracked Ice Prizms" })).primary, "2025 Select Edgecombe 20 Purple");
    assert.equal(buildSoldSearchPlan(card({ setBrand: "Panini Rookies & Stars" })).primary, "2025 Rookies Stars Edgecombe 20");
  });

  it("finds the player inside a listing title only when the title agrees with the saved card", () => {
    const saved = card({ playerName: "2025-26 Topps finest basketball Arrivals #A-3 VJ Edgecombe /25", setBrand: "Topps Finest", cardNumber: "A-3", parallel: "Orange", serialRun: 25 });
    assert.equal(asLookupCard(saved).playerName, "VJ Edgecombe");
    for (const wrong of [{ serialRun: 50 }, { cardNumber: "A-4" }, { setBrand: "Topps Chrome" }, { yearLabel: "2024-25" }]) assert.equal(asLookupCard({ ...saved, ...wrong }).playerName, saved.playerName);
    const red = card({ playerName: "2024 Topps Chrome Brandon Miller Red Geometric Refractor (#61)", yearLabel: "2024-25", setBrand: "Topps Chrome", cardNumber: "61", parallel: "Red Geometric" });
    assert.equal(asLookupCard(red).playerName, "Brandon Miller");
    assert.equal(asLookupCard({ ...red, parallel: "Base" }).playerName, red.playerName);
    // A name that is fine is never touched.
    assert.equal(asLookupCard(card({ playerName: "Jerry Easter II" })).playerName, "Jerry Easter II");
  });

  it("leaves the saved card's price key alone", () => {
    const saved = { ...card({ setBrand: "Paniniprizm", parallel: "Concourse Zebra Prizms" }) };
    const before = buildQueryKey({ id: "x", ...saved });
    asLookupCard(saved);
    assert.equal(buildQueryKey({ id: "x", ...saved }), before);
  });
});
