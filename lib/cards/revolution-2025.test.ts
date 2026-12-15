import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { checklistFilesFor, loadChecklistsFor } from "./checklist-load";
import { playersAt } from "./checklists";
import { loadProductData, parallelsIn } from "./product-data";

/**
 * 2025 Panini Revolution, from Panini's own checklist
 * (support.paniniamerica.net/get-physical-checklist, program 1436, read 2026-12-15).
 * Base #16 is Zay Flowers. Josh Allen's #16 is the New Wave insert, and New Wave Purple is /10.
 */
describe("2025 Panini Revolution", () => {
  it("New Wave #16 is Josh Allen, and the numbered parallels include a /10", async () => {
    assert.deepEqual(checklistFilesFor({ years: ["2025"], setBrand: "Revolution", sport: "Football" }), ["2025-football-panini-revolution"]);
    const products = await loadChecklistsFor({ years: ["2025"], setBrand: "Panini Revolution", sport: "Football" });
    assert.equal(products.length, 1);
    const hits = playersAt(products, { yearLabel: "2025", setBrand: "Revolution", cardNumber: "16", sport: "Football" });
    const wave = hits.filter((hit) => hit.section === "New Wave");
    assert.deepEqual(
      wave.map((hit) => [hit.player, hit.team]),
      [["Josh Allen", "Buffalo Bills"]],
    );
    const section = products[0].sections.find((item) => item.name === "New Wave");
    assert.ok(section?.versions?.some(([, run]) => run === 10));
    const listed = parallelsIn(await loadProductData(), "Football", "2025", "Panini Revolution");
    assert.ok(listed.some((row) => row.serialRun === 10));
  });
});
