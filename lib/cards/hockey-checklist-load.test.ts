import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { loadChecklistsFor } from "./checklist-load";
import { baseSetHits, playersAt } from "./checklists";

/**
 * Cards read off Upper Deck's own checklist pages on 2026-12-15.
 * The loader is the one a scan uses (checklist-load.ts), not a hand-built fixture.
 */
describe("2023-24 to 2025-26 hockey checklists", () => {
  const basePlayers = async (yearLabel: string, setBrand: string, cardNumber: string) => {
    const products = await loadChecklistsFor({ years: [yearLabel], setBrand, sport: "Hockey" });
    const hits = playersAt(products, { yearLabel, setBrand, cardNumber, sport: "Hockey" });
    return baseSetHits(hits, "").map((hit) => hit.player);
  };

  it("resolves a card number to the player on the manufacturer's checklist", async () => {
    assert.deepEqual(await basePlayers("2023-24", "Upper Deck", "67"), ["Connor McDavid"]);
    assert.deepEqual(await basePlayers("2023-24", "Upper Deck Series 1", "201"), ["Matthew Coronato"]);
    assert.deepEqual(await basePlayers("2024-25", "Upper Deck The Cup", "8"), ["Alex Ovechkin"]);
    assert.deepEqual(await basePlayers("2025-26", "Upper Deck The Cup", "9"), ["Connor McDavid"]);
    assert.deepEqual(await basePlayers("2025-26", "O-Pee-Chee", "1"), ["Andrew Peeke"]);
  });

  it("keeps the print run Upper Deck printed on 2024-25 The Cup base", async () => {
    const [cup] = await loadChecklistsFor({ years: ["2024-25"], setBrand: "Upper Deck The Cup", sport: "Hockey" });
    const base = cup?.sections.find((section) => section.name === "Base");
    assert.deepEqual(
      base?.versions?.find(([name]) => name === "Base"),
      ["Base", 249],
    );
  });
});
