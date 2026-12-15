import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loadChecklistsFor } from "./checklist-load";
import { baseSetHits, playersAt } from "./checklists";

/**
 * Sets added from Cardboard Connection on 2026-12-15. The numbers are the ones the page prints.
 */
describe("2022 and 2023 checklists", () => {
  const at = async (sport: string, yearLabel: string, setBrand: string, cardNumber: string) =>
    playersAt(await loadChecklistsFor({ years: [yearLabel], setBrand, sport }), { yearLabel, setBrand, cardNumber, sport });

  it("resolves a printed card number to the player on the checklist", async () => {
    const phoenix = await at("Football", "2022", "Panini Phoenix", "2");
    assert.deepEqual(baseSetHits(phoenix, "2022 PANINI PHOENIX NO. 2").map((hit) => [hit.player, hit.team]), [["Josh Allen", "Buffalo Bills"]]);
    const hoops = await at("Basketball", "2022-23", "Hoops", "1");
    assert.deepEqual(baseSetHits(hoops, "2022-23 NBA HOOPS NO. 1").map((hit) => [hit.player, hit.team]), [["Jayson Tatum", "Boston Celtics"]]);
    const heritage = await at("Baseball", "2022", "Topps Heritage", "50");
    assert.deepEqual(baseSetHits(heritage, "2022 TOPPS HERITAGE NO. 50").map((hit) => [hit.player, hit.team]), [["Roberto Clemente", "Pittsburgh Pirates"]]);
  });

  it("keeps a print run the checklist page states for that section", async () => {
    const [phoenix] = await loadChecklistsFor({ years: ["2022"], setBrand: "Panini Phoenix", sport: "Football" });
    const base = phoenix?.sections.find((section) => section.name === "Base");
    assert.deepEqual(base?.versions?.find((version) => version[0] === "Red"), ["Red", 250]);
    assert.equal(base?.versions?.some((version) => version[0] === "Red Lazer"), false);
  });
});
