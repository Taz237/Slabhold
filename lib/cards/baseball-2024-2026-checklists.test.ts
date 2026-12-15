import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loadChecklistsFor } from "./checklist-load";
import { playersAt } from "./checklists";

/**
 * Checklists added from Topps' own card lists. The loader is the one the scanner uses:
 * year, set and card number in, the player the file puts on that number out.
 */
describe("2024-2026 baseball checklists", () => {
  const cases: { year: string; set: string; number: string; player: string; team: string }[] = [
    { year: "2024", set: "Topps Stadium Club", number: "1", player: "Mike Trout", team: "Angels" },
    { year: "2025", set: "Topps Inception", number: "5", player: "Bryce Harper", team: "Philadelphia Phillies" },
    { year: "2026", set: "Topps Cosmic Chrome", number: "1", player: "Shohei Ohtani", team: "Los Angeles Dodgers" },
  ];

  for (const item of cases) {
    it(`${item.year} ${item.set} #${item.number} is ${item.player}`, async () => {
      const products = await loadChecklistsFor({ years: [item.year], setBrand: item.set, sport: "Baseball" });
      assert.equal(products.length, 1);
      const base = playersAt(products, { yearLabel: item.year, setBrand: item.set, cardNumber: item.number, sport: "Baseball" }).filter(
        (hit) => hit.section === "Base",
      );
      assert.deepEqual(
        base.map((hit) => [hit.player, hit.team]),
        [[item.player, item.team]],
      );
    });
  }
});
