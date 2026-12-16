import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { checklistCardCount } from "./checklist-import";
import { CHECKLIST_INDEX, loadChecklistsFor } from "./checklist-load";
import { playersAt } from "./checklists";

/**
 * Topps Holiday baseball, read from the maker's checklist or Cardboard Connection and
 * checked against a second list. Local JSON only: nothing here fetches a page.
 */

const YEARS = ["2021", "2022", "2023", "2024", "2025"] as const;

const at = async (yearLabel: string, cardNumber: string) =>
  playersAt(await loadChecklistsFor({ years: [yearLabel], setBrand: "Topps Holiday", sport: "Baseball" }), {
    yearLabel,
    setBrand: "Topps Holiday",
    cardNumber,
    sport: "Baseball",
  });

const base = (hits: { section: string; player: string; team: string }[]) =>
  hits.filter((hit) => hit.section === "Base").map((hit) => [hit.player, hit.team]);

describe("Topps Holiday baseball checklists", () => {
  for (const year of YEARS) {
    it(`${year} Topps Holiday loads under that name and its card count matches the index`, async () => {
      const products = await loadChecklistsFor({ years: [year], setBrand: "Topps Holiday", sport: "Baseball" });
      assert.equal(products.length, 1);
      const [product] = products;
      assert.equal(product.product, "Topps Holiday");
      assert.equal(product.sport, "Baseball");
      assert.equal(product.yearLabel, year);
      const row = CHECKLIST_INDEX.find((entry) => entry.file === `${year}-baseball-topps-holiday`);
      assert.ok(row);
      assert.equal(row.product, "Topps Holiday");
      assert.equal(checklistCardCount(product), row.cards);
    });
  }

  it("resolves Kyle Schwarber at the printed HC48 and does not treat a lookup for H48 as that chrome card", async () => {
    // 2026 Topps Holiday prints the chrome card as HC48. The base card is a different number, H48.
    const printed = await at("2026", "HC48");
    assert.deepEqual(
      printed.filter((hit) => hit.section === "Base Cards Chrome Variation").map((hit) => [hit.player, hit.team]),
      [["Kyle Schwarber", "Philadelphia Phillies"]],
    );

    const misread = await at("2026", "H48");
    assert.deepEqual(
      misread.filter((hit) => hit.section === "Base Cards Chrome Variation"),
      [],
    );
    assert.deepEqual(base(misread), [["Kyle Schwarber", "Philadelphia Phillies"]]);
  });

  it("spot-checks each year against the printed number, player and team", async () => {
    assert.deepEqual(base(await at("2021", "HW1")), [["Fernando Tatis Jr.", "San Diego Padres"]]);
    assert.deepEqual(base(await at("2021", "HW99")), [["Aaron Judge", "New York Yankees"]]);
    assert.deepEqual(base(await at("2021", "HW220")), [["Gerrit Cole", "New York Yankees"]]);
    const trout = await at("2021", "WHO-MT");
    assert.deepEqual(
      trout.map((hit) => [hit.player, hit.team]),
      [["Mike Trout", "Los Angeles Angels"]],
    );

    assert.deepEqual(base(await at("2022", "HW1")), [["Aaron Judge", "New York Yankees"]]);
    assert.deepEqual(base(await at("2022", "HW99")), [["Kyle Schwarber", "Philadelphia Phillies"]]);
    assert.deepEqual(base(await at("2022", "HW100")), [["Shohei Ohtani", "Los Angeles Angels"]]);

    assert.deepEqual(base(await at("2023", "H1")), [["Aaron Judge", "New York Yankees"]]);
    assert.deepEqual(base(await at("2023", "H9")), [["Kyle Schwarber", "Philadelphia Phillies"]]);
    assert.deepEqual(base(await at("2023", "H48")), [["Matt Mervis", "Chicago Cubs"]]);
    assert.equal((await at("2023", "H48")).some((hit) => hit.player === "Kyle Schwarber"), false);

    assert.deepEqual(base(await at("2024", "H1")), [["Shohei Ohtani", "Los Angeles Dodgers"]]);
    assert.deepEqual(base(await at("2024", "H48")), [["Spencer Torkelson", "Detroit Tigers"]]);
    assert.deepEqual(base(await at("2024", "H65")), [["Kyle Schwarber", "Philadelphia Phillies"]]);
    assert.deepEqual(base(await at("2024", "H200")), [["Noelvi Marte", "Cincinnati Reds"]]);

    assert.deepEqual(base(await at("2025", "H1")), [["Shohei Ohtani", "Los Angeles Dodgers"]]);
    assert.deepEqual(base(await at("2025", "H48")), [["Mason Miller", "Athletics"]]);
    assert.deepEqual(base(await at("2025", "H200")), [["Shohei Ohtani", "Los Angeles Dodgers"]]);
    const chrome = await at("2025", "HC48");
    assert.deepEqual(
      chrome.filter((hit) => hit.section === "Base Cards Chrome Variation").map((hit) => [hit.player, hit.team]),
      [["Mason Miller", "Athletics"]],
    );
    assert.deepEqual(
      (await at("2025", "H48")).filter((hit) => hit.section === "Base Cards Chrome Variation"),
      [],
    );
    assert.deepEqual(
      (await at("2025", "MNL-10")).map((hit) => [hit.player, hit.team]),
      [["Kyle Schwarber", "Philadelphia Phillies"]],
    );
  });

  it("keeps a print run both sources state for 2021 relics", async () => {
    const [product] = await loadChecklistsFor({ years: ["2021"], setBrand: "Topps Holiday", sport: "Baseball" });
    const relics = product?.sections.find((section) => section.name === "Relics");
    assert.deepEqual(relics?.versions?.find((version) => version[0] === "Red Metallic"), ["Red Metallic", 25]);
    assert.deepEqual(relics?.versions?.find((version) => version[0] === "Silver Metallic"), ["Silver Metallic", 10]);
    assert.deepEqual(relics?.versions?.find((version) => version[0] === "Gold Metallic"), ["Gold Metallic", 1]);
  });
});
