import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildQueryKey } from "./query-key";
import { asLookupCard } from "./lookup-card";
import { buildSoldSearchPlan, titleHasCardNumber, titleMatchesCard, type MatchCard } from "./match";
import { plainParallelName, plainSetName } from "./seller-names";

const card = (over: Partial<MatchCard>): MatchCard => ({ playerName: "VJ Edgecombe", year: 2025, yearLabel: "2025-26", setBrand: "Panini Select", cardNumber: "20", parallel: "Base", sport: "Basketball", conditionType: "raw", grade: "Raw", ...over });

const LIST = ["Concourse Tiger Prizms", "Concourse Stars Prizms", "Concourse Silver Prizms"];

describe("a card as sellers write it", () => {
  it("cleans a typed set name and leaves whole ones alone", () => {
    for (const [saved, plain] of [
      ["Paniniprizm", "Panini prizm"], ["Panini - Noir Basketball", "Panini Noir"], ["Panini Impeccable Baseball", "Panini Impeccable"], ["U.D. Draft Edition", "Upper Deck Draft Edition"], ["UD Reserve", "UD Reserve"],
      ["Topps x Bob Ross The Joy of Baseball", "Topps Bob Ross"], ["Panini Optic", "Donruss Optic"], ["Optic", "Donruss Optic"], ["Contenders Optic", "Contenders Optic"], ["Topps Basketball", "Topps Basketball"], ["Bowman Football", "Bowman Football"], ["Panini Donruss Football", "Panini Donruss Football"],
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
    const zebra = card({ parallel: "Concourse Zebra Prizms", otherParallels: LIST });
    assert.ok(titleMatchesCard("2025-26 Select VJ Edgecombe Zebra Prizm #20", zebra));
    for (const title of [
      "2025-26 Panini Prizm VJ Edgecombe Zebra Prizm #20", "2025-26 VJ Edgecombe Zebra Prizm #20", "2025-26 Panini Prizm VJ Edgecombe Select Zebra #20",
      "2025-26 Select VJ Edgecombe Zebra Courtside #20", "2025-26 Select VJ Edgecombe Zebra Shock #20 PSA 9", "2025-26 Select VJ Edgecombe Silver Prizm #20",
      "2025-26 Select VJ Edgecombe Zebra Mezzanine #20", "2025-26 Select VJ Edgecombe Zebra Suite #20", "2025-26 Select VJ Edgecombe Zebra Field #20",
    ]) assert.equal(titleMatchesCard(title, zebra), false, title);
  });

  it("stays open on a level name with no list, and reads Rising Stars as words on a base card", () => {
    assert.equal(titleMatchesCard("2025-26 Select VJ Edgecombe Silver Die-Cut #20", card({ parallel: "Concourse Silver Prizms" })), false);
    const base = card({ otherParallels: LIST });
    assert.ok(titleMatchesCard("2025-26 Select VJ Edgecombe Premier Level RC #20 Rising Stars", base));
    assert.equal(titleMatchesCard("2025-26 Select VJ Edgecombe Stars #20", base), false);
  });

  it("never takes a plain Upper Deck for one of its other sets", () => {
    const lebron = { playerName: "LeBron James", year: 2003, yearLabel: "2003-04" };
    for (const set of ["UD Reserve", "U.D. Glass", "Upper Deck Ionix", "Upper Deck Hardcourt"]) {
      if (set !== "UD Reserve") assert.equal(titleMatchesCard("2003-04 UD LeBron James #20", card({ ...lebron, setBrand: set })), false, set);
      assert.equal(titleMatchesCard("2003-04 Upper Deck LeBron James #20", card({ ...lebron, setBrand: set })), false, set);
    }
    assert.ok(titleMatchesCard("2003-04 UD Hardcourt LeBron James #20", card({ ...lebron, setBrand: "Upper Deck Hardcourt" })));
    for (const [set, text] of [["Upper Deck UD Choice", "Upper Deck UD Choice"], ["Upper Deck O-Pee-Chee", "Upper Deck OPC"], ["Upper Deck SP Authentic", "UD SPA"], ["Upper Deck SPx", "Upper Deck SP-X"], ["Upper Deck Exquisite Collection", "Upper Deck Exquisite"], ["Upper Deck The Cup", "UD Cup"], ["Upper Deck Ultimate Collection", "UD Ultimate"], ["Upper Deck Collector's Choice", "Upper Deck CC"]]) {
      assert.ok(titleMatchesCard(`2003-04 ${text} LeBron James #20`, card({ ...lebron, setBrand: set })), text);
    }
    assert.ok(titleMatchesCard("2003-04 Upper Deck LeBron James #20 YG", card({ ...lebron, setBrand: "Upper Deck Young Guns" })));
  });

  it("keeps the Prizm Black set and the Prizm set's Black apart", () => {
    const title = "2025-26 Panini Prizm Black VJ Edgecombe #20";
    for (const parallel of ["Black Prizms", "Prizms Black", "Black"]) assert.equal(titleMatchesCard(title, card({ setBrand: "Panini Prizm", parallel, serialRun: 1, runFromChecklist: true })), false, parallel);
    assert.equal(titleMatchesCard(title, card({ setBrand: "Panini Prizm Black", parallel: "Prizms Black", serialRun: 1, runFromChecklist: true })), false);
    for (const text of ["Prizm Black VJ Edgecombe 1/1 #20", "Prizm Black VJ Edgecombe Black 1/1 #20", "Prizm Black Prizm VJ Edgecombe 1/1 #20"]) {
      assert.equal(titleMatchesCard(`2025-26 Panini ${text}`, card({ setBrand: "Panini Prizm", parallel: "Prizms Black", serialRun: 1 })), false, text);
    }
    // Before 2025 there was no such set, so the printed run settles it.
    assert.ok(titleMatchesCard("2023-24 Panini Prizm Black VJ Edgecombe 1/1 #20", card({ year: 2023, yearLabel: "2023-24", setBrand: "Panini Prizm", parallel: "Black", serialRun: 1 })));
    assert.ok(titleMatchesCard("2025-26 Panini Prizm VJ Edgecombe Black Prizm 1/1 #20", card({ setBrand: "Panini Prizm", parallel: "Prizms Black", serialRun: 1 })));
  });

  it("reads Silver Holo as Holo, not a Pandora or a variation, with no second search", () => {
    const holo = card({ setBrand: "Donruss Optic", parallel: "Silver Holo" });
    assert.ok(titleMatchesCard("2025-26 Donruss Optic VJ Edgecombe Holo #20", holo));
    for (const word of ["Pandora Holo", "Holo Variation"]) assert.equal(titleMatchesCard(`2025-26 Donruss Optic VJ Edgecombe ${word} #20`, holo), false, word);
    assert.equal(buildSoldSearchPlan(holo).looser, null);
  });

  it("keeps Blue and Blue Prizms apart when the list prints both", () => {
    const others = ["Set - Concourse - Blue", "Set - Courtside - Blue"];
    const prizms = card({ parallel: "Set - Concourse - Blue Prizms", otherParallels: others });
    const plain = card({ parallel: "Set - Concourse - Blue", otherParallels: ["Set - Concourse - Blue Prizms"] });
    const [withWord, without] = ["2025-26 Select VJ Edgecombe Concourse Blue Prizm #20", "2025-26 Select VJ Edgecombe Concourse Blue #20"];
    assert.deepEqual([titleMatchesCard(withWord, prizms), titleMatchesCard(without, prizms)], [true, false]);
    assert.deepEqual([titleMatchesCard(withWord, plain), titleMatchesCard(without, plain)], [false, true]);
    // No level and no "Prizm": it could be either.
    for (const either of [prizms, plain]) assert.equal(titleMatchesCard("2025-26 Select VJ Edgecombe Blue #20", either), false);
    // One of them on the list: either wording is it.
    assert.ok(titleMatchesCard(without, card({ parallel: "Concourse Blue Prizms", otherParallels: ["Concourse Red Prizms"] })));
  });

  it("takes Bowman Chrome for a BC number only, never Sapphire, University or Topps Chrome", () => {
    const bowman = card({ setBrand: "Bowman", cardNumber: "BCP-76" });
    assert.ok(titleMatchesCard("2025-26 Bowman Chrome VJ Edgecombe #BCP-76", bowman));
    for (const title of ["2025-26 Bowman Chrome Sapphire VJ Edgecombe #BCP-76", "2025-26 Bowman Chrome University VJ Edgecombe #BCP-76", "2025-26 Topps Chrome VJ Edgecombe #BCP-76", "2025-26 Bowman Chrome Mega Box VJ Edgecombe #BCP-76", "2025-26 Bowman Chrome Megabox VJ Edgecombe #BCP-76", "2025-26 Bowman Chrome Mega-Box VJ Edgecombe #BCP-76", "2025-26 Bowman Chrome Inception VJ Edgecombe #BCP-76", "2025-26 Bowman Chrome Baseball University VJ Edgecombe #BCP-76", "2025-26 Bowman Chrome VJ Edgecombe Refractor #BCP-76"]) {
      assert.equal(titleMatchesCard(title, bowman), false, title);
    }
    assert.equal(titleMatchesCard("2025-26 Bowman Chrome VJ Edgecombe #76", card({ setBrand: "Bowman", cardNumber: "76" })), false);
  });

  it("reads a number with or without the dash after its letters, never two numbers as one", () => {
    assert.ok(titleHasCardNumber("Nabers #BCV76", "BCV-76"));
    assert.ok(titleHasCardNumber("Nabers BCV-76", "BCV76"));
    assert.ok(titleHasCardNumber("Harper ADADHA", "AD-ADHA"));
    for (const [title, number] of [["Card #1-23", "123"], ["Card #123", "1-23"], ["Card #T1-2", "T-12"], ["Card BCV-767", "BCV-76"], ["Card XBCV76", "BCV-76"], ["Card #A3", "3"], ["Made RC", "R-C"], ["Made SP", "S-P"], ["Card T1", "T-1"], ["Card #A-BCD", "AB-CD"]]) assert.equal(titleHasCardNumber(title, number), false, title);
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
    for (const parallel of ["Prism", "X-Fractor", "Superfractor"]) assert.equal(asLookupCard({ ...red, playerName: "2024 Topps Chrome Brandon Miller Refractor (#61)", parallel }).playerName, "2024 Topps Chrome Brandon Miller Refractor (#61)");
    for (const [name, setBrand] of [["2024 Topps #61 Brandon Miller", "Topps Chrome"], ["2024 Panini Prizm #61 Brandon Miller", "Prizm Draft Picks"], ["2024 Topps Chrome Football #61 Brandon Miller", "Topps Chrome"]]) {
      assert.equal(asLookupCard({ ...red, playerName: name, setBrand, parallel: "Base" }).playerName, name);
    }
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
