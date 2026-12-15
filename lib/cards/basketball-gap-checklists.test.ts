import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loadChecklistsFor } from "./checklist-load";
import { baseSetHits, playersAt } from "./checklists";

const at = async (yearLabel: string, setBrand: string, cardNumber: string) =>
  playersAt(await loadChecklistsFor({ years: [yearLabel], setBrand, sport: "Basketball" }), {
    yearLabel,
    setBrand,
    cardNumber,
    sport: "Basketball",
  });

describe("basketball checklists added for 2023-24 and 2024-25", () => {
  it("resolves a Spectra, Cosmic Chrome and Origins card number to the player on that card", async () => {
    const towns = await at("2023-24", "Panini Spectra", "1");
    assert.deepEqual(towns.map((hit) => [hit.player, hit.team, hit.section]), [["Karl-Anthony Towns", "Minnesota Timberwolves", "Base"]]);

    const trae = await at("2023-24", "Topps Cosmic Chrome", "1");
    assert.deepEqual(trae.map((hit) => [hit.player, hit.team]), [["Trae Young", "Atlanta Hawks"]]);

    const wemby = await at("2023-24", "Panini Origins", "86");
    assert.deepEqual(baseSetHits(wemby, "").map((hit) => [hit.player, hit.team]), [["Victor Wembanyama", "San Antonio Spurs"]]);
    const products = await loadChecklistsFor({ years: ["2023-24"], setBrand: "Panini Origins", sport: "Basketball" });
    const base = products[0]?.sections.find((section) => section.name === "Base");
    assert.deepEqual(base?.versions?.find((version) => version[0] === "Blue"), ["Blue", 99]);
    assert.deepEqual(base?.versions?.find((version) => version[0] === "Black"), ["Black", 1]);
  });
});
