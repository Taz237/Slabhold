import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loadChecklistsFor } from "./checklist-load";
import { playersAt } from "./checklists";
import { loadProductData, parallelsIn, serialRunIn } from "./product-data";

/**
 * Print runs for 2025 and 2026 Panini Prizm baseball and 2025 Panini Select baseball.
 * The card lists were already in the store. The runs come from Panini's own checklist
 * download (support.paniniamerica.net/get-physical-checklist). A number the file does
 * not print stays open. Nothing here calls the network.
 */

const at = async (yearLabel: string, setBrand: string, cardNumber: string) =>
  playersAt(await loadChecklistsFor({ years: [yearLabel], setBrand, sport: "Baseball" }), {
    yearLabel,
    setBrand,
    cardNumber,
    sport: "Baseball",
  });

describe("baseball Prizm and Select print runs from Panini's checklist", () => {
  it("2025 Prizm: Campbell #1 resolves, a number off the list stays open, and Blue is /199", async () => {
    const campbell = await at("2025", "Panini Prizm", "1");
    assert.deepEqual(
      campbell.filter((hit) => hit.section === "Base").map((hit) => [hit.player, hit.team]),
      [["Kristian Campbell", "Boston Red Sox"]],
    );
    assert.deepEqual(await at("2025", "Panini Prizm", "9999"), []);

    const data = await loadProductData();
    assert.equal(serialRunIn(data, "Baseball", "2025", "Panini Prizm", "Blue"), 199);
    assert.equal(serialRunIn(data, "Baseball", "2025", "Panini Prizm", "Red"), 299);
    assert.equal(serialRunIn(data, "Baseball", "2025", "Panini Prizm", "Silver"), null);
    // The maker's file has no /87. Two base parallels are /199, so /199 is not one name.
    const list = parallelsIn(data, "Baseball", "2025", "Panini Prizm");
    assert.equal(list.filter((row) => row.serialRun === 87).length, 0);
    assert.equal(list.filter((row) => row.serialRun === 199).length, 2);
  });

  it("2026 Prizm: Okamoto #1 resolves, a number off the list stays open, and Blue is /199", async () => {
    const okamoto = await at("2026", "Panini Prizm", "1");
    assert.deepEqual(
      okamoto.filter((hit) => hit.section === "Base").map((hit) => [hit.player, hit.team]),
      [["Kazuma Okamoto", "Toronto Blue Jays"]],
    );
    assert.deepEqual(await at("2026", "Panini Prizm", "9999"), []);

    const data = await loadProductData();
    assert.equal(serialRunIn(data, "Baseball", "2026", "Panini Prizm", "Blue"), 199);
    assert.equal(serialRunIn(data, "Baseball", "2026", "Panini Prizm", "Red"), 299);
    const list = parallelsIn(data, "Baseball", "2026", "Panini Prizm");
    assert.equal(list.filter((row) => row.serialRun === 87).length, 0);
    assert.ok(list.some((row) => row.name === "Red Ice" && row.serialRun === null));
  });

  it("2025 Select: Moore #1 resolves, a number off the list stays open, and Concourse Gold is /10", async () => {
    const moore = await at("2025", "Panini Select", "1");
    assert.deepEqual(
      moore.filter((hit) => hit.section === "Base Concourse").map((hit) => [hit.player, hit.team]),
      [["Christian Moore", "Los Angeles Angels"]],
    );
    assert.deepEqual(await at("2025", "Panini Select", "9999"), []);

    const data = await loadProductData();
    assert.equal(serialRunIn(data, "Baseball", "2025", "Panini Select", "Concourse Gold Prizms"), 10);
    assert.equal(serialRunIn(data, "Baseball", "2025", "Panini Select", "Concourse"), null);
    const list = parallelsIn(data, "Baseball", "2025", "Panini Select");
    assert.equal(list.filter((row) => row.serialRun === 87).length, 0);
    // Gold, Gold Flash, Gold Ice and Gold Pulsar are all /10 on Concourse. The run alone does not pick one.
    assert.ok(list.filter((row) => row.name.startsWith("Concourse") && row.serialRun === 10).length >= 4);
  });
});
