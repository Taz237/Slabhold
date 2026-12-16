import "@/lib/test/server-only-stub";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loadProductData, parallelsIn } from "@/lib/cards/product-data";
import { withProductList } from "@/lib/comps/known-run";
import { buildSoldSearchPlan, titleMatchesCard, type MatchCard } from "@/lib/comps/match";

/**
 * 2026-27 Topps #277 Labaron Philon Jr., saved as Blue Foil /150.
 * The checklist has two blue parallels at /150: Blue Rainbow and Blue Holo Foil.
 * Sellers write the holo one as "Blue Foil" and as "Blue Holo Foil". Those are one card.
 * Blue Rainbow is the other card and must not be counted.
 */

const PHILON: MatchCard = {
  playerName: "Labaron Philon Jr.",
  year: 2026,
  yearLabel: "2026-27",
  setBrand: "Topps",
  cardNumber: "277",
  parallel: "Blue Foil",
  serialRun: 150,
  sport: "Basketball",
  grade: "Raw",
  conditionType: "raw",
};

/** The sale already saved for this card. */
const SAVED_NOV_7 = "2026-27 Topps Flagship Labaron Philon Jr. #277 Blue Foil RC /150 COLOR MATCH";

/** How a seller writes the same card when they use the checklist's full name. */
const HOLO_TITLES = [
  "2026-27 Topps Philon Jr Blue Holo Foil #277 /150",
  "2026-27 Topps Labaron Philon Jr. #277 Blue Holo Foil /150",
  "2026-27 Topps Philon #277 Holo Foil Blue /150",
  "2026-27 Topps Philon #277 Blue Holo /150",
];

const FOIL_TITLES = [
  SAVED_NOV_7,
  "2026-27 Topps Labaron Philon Jr #277 Blue Foil /150",
  "2026-27 Topps Philon #277 Blue Foil /150",
  "2026-27 Topps Philon #277 Blue Foil #'d 87/150",
  "2026 Topps Philon Blue Foil #277 87/150",
  "2026-27 Topps Philon #277 Blue Foil RC /150 color match",
  "2026-27 Topps Philon #277 Blue Foil",
  "2026-27 Philon #277 Blue Foil /150",
  "Topps Philon #277 Blue Foil /150",
];

/** Another card, or a title that does not say which blue /150 it is. */
const NOT_THIS_CARD = [
  "2026-27 Topps Philon #277 Blue /150",
  "2026-27 Topps Philon #277 Blue Rainbow /150",
  "2026-27 Topps Philon #277 Blue Rainbow Foil /150",
  "2026-27 Topps Philon #277 Royal Blue /150",
  "2026-27 Topps Philon #277 Blue Foilboard /150",
  "2026-27 Topps Philon #277 Blue Sandglitter /500",
  "2026-27 Topps Series 1 Labaron Philon Jr. #277 Blue Foil /150",
  "2026-27 Topps Chrome Philon #277 Blue Foil /150",
  "2026-27 Topps Philon #277 Blue Foil /150 PSA 10",
  "2026-27 Topps Philon #277 Blue Foil /150 Lot",
  "2026-27 Topps Philon #277 Blue Foil /99",
  "2026-27 Topps Philon #278 Blue Foil /150",
  "2025-26 Topps Philon #277 Blue Foil /150",
  "2026-27 Topps Derik Queen #277 Blue Foil /150",
];

async function card(parallel: string, extra: Partial<MatchCard> = {}): Promise<MatchCard> {
  return withProductList({ ...PHILON, parallel, ...extra }, await loadProductData());
}

describe("2026-27 Topps blue /150: Blue Foil is the holo, not the rainbow", () => {
  it("the checklist lists two different blue /150 parallels, and neither is named Blue Foil", async () => {
    const products = await loadProductData();
    const names = parallelsIn(products, "Basketball", "2026-27", "Topps", "277")
      .filter((option) => option.serialRun === 150)
      .map((option) => option.name);
    assert.deepEqual(names, ["Blue Rainbow", "Blue Holo Foil"]);
  });

  it("searches by the color word only, with no second search", async () => {
    const saved = await card("Blue Foil");
    assert.deepEqual(buildSoldSearchPlan(saved), { primary: "2026 Topps Philon 277 Blue", looser: null });
  });

  it("keeps Blue Foil and Blue Holo Foil titles for a card saved as Blue Foil", async () => {
    const saved = await card("Blue Foil");
    for (const title of [...FOIL_TITLES, ...HOLO_TITLES]) assert.equal(titleMatchesCard(title, saved), true, title);
  });

  it("drops the other blue /150 and every near miss", async () => {
    const saved = await card("Blue Foil");
    for (const title of NOT_THIS_CARD) assert.equal(titleMatchesCard(title, saved), false, title);
  });

  it("a card saved as Blue Holo Foil keeps a title that leaves Holo out, and still drops Blue Rainbow", async () => {
    const holo = await card("Blue Holo Foil");
    assert.equal(titleMatchesCard("2026-27 Topps Philon #277 Blue Foil /150", holo), true);
    assert.equal(titleMatchesCard("2026-27 Topps Philon #277 Blue Holo Foil /150", holo), true);
    assert.equal(titleMatchesCard(SAVED_NOV_7, holo), true);
    assert.equal(titleMatchesCard("2026-27 Topps Philon #277 Blue Rainbow /150", holo), false);
    assert.equal(titleMatchesCard("2026-27 Topps Philon #277 Blue /150", holo), false);
  });

  it("a card saved as Blue Rainbow keeps its own titles and not the foil ones", async () => {
    const rainbow = await card("Blue Rainbow");
    assert.equal(titleMatchesCard("2026-27 Topps Philon #277 Blue Rainbow /150", rainbow), true);
    assert.equal(titleMatchesCard("2026-27 Topps Philon #277 Blue Rainbow Foil /150", rainbow), true);
    assert.equal(titleMatchesCard("2026-27 Topps Philon #277 Blue Foil /150", rainbow), false);
    assert.equal(titleMatchesCard("2026-27 Topps Philon #277 Blue Holo Foil /150", rainbow), false);
    assert.equal(titleMatchesCard("2026-27 Topps Philon #277 Blue /150", rainbow), false);
  });

  it("does not treat a bare color and run as one parallel when several share them", async () => {
    const data = await loadProductData();
    const gold = withProductList({ ...PHILON, parallel: "Gold Holo Foil", serialRun: 50 }, data);
    assert.equal(titleMatchesCard("2026-27 Topps Labaron Philon Jr Gold / 50 RC Rookie SP #277", gold), false);
    assert.equal(titleMatchesCard("2026-27 Topps Philon #277 Gold Foil /50", gold), false);
    assert.equal(titleMatchesCard("2026-27 Topps Philon #277 Gold Holo Foil /50", gold), true);
    const purple = withProductList({ ...PHILON, parallel: "Purple Holo Foil", serialRun: 250 }, data);
    assert.equal(titleMatchesCard("2026-27 Topps Philon #277 Purple /250", purple), false);
    assert.equal(titleMatchesCard("2026-27 Topps Philon #277 Purple Foil /250", purple), true);
    assert.equal(titleMatchesCard("2026-27 Topps Philon #277 Purple Rainbow /250", purple), false);
  });

  it("with no sport saved, baseball's Blue Rainbow Foil is in the same year, so the holo title stays out", async () => {
    const bare = await card("Blue Foil", { sport: undefined });
    assert.equal(titleMatchesCard("2026-27 Topps Philon #277 Blue Holo Foil /150", bare), false);
  });

  it("2026 Topps baseball Blue Holo Foil does not take Blue Foil titles: Blue Rainbow Foil is also /150", async () => {
    const data = await loadProductData();
    const holo = withProductList(
      {
        playerName: "Aaron Judge",
        year: 2026,
        yearLabel: "2026",
        setBrand: "Topps",
        cardNumber: "1",
        parallel: "Blue Holo Foil",
        serialRun: 150,
        sport: "Baseball",
        grade: "Raw",
        conditionType: "raw",
      },
      data,
    );
    assert.equal(titleMatchesCard("2026 Topps Aaron Judge #1 Blue Holo Foil /150", holo), true);
    assert.equal(titleMatchesCard("2026 Topps Aaron Judge #1 Blue Foil /150", holo), false);
    assert.equal(titleMatchesCard("2026 Topps Aaron Judge #1 Blue Rainbow Foil /150", holo), false);
  });
});
