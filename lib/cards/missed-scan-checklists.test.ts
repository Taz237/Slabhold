import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CHECKLIST_INDEX, loadChecklistsFor } from "./checklist-load";
import { playersAt } from "./checklists";

const at = async (sport: string, yearLabel: string, setBrand: string, cardNumber: string) =>
  playersAt(await loadChecklistsFor({ years: [yearLabel], setBrand, sport }), { yearLabel, setBrand, cardNumber, sport });

describe("checklists added for scans that missed", () => {
  it("resolves a 2021 Heritage, 2021 Heritage High Number and 2025-26 Inception card to the player on it", async () => {
    const muncy = await at("Baseball", "2021", "Topps Heritage", "2");
    assert.deepEqual(
      muncy.filter((hit) => hit.section === "Base").map((hit) => [hit.player, hit.team]),
      [["Max Muncy", "Los Angeles Dodgers"]],
    );

    // The series-1 base #216 was not issued. High Number inserts it as Base Update.
    const biggio = await at("Baseball", "2021", "Topps Heritage", "216");
    assert.equal(biggio.some((hit) => hit.section === "Base"), false);
    assert.deepEqual(
      biggio.filter((hit) => hit.section === "Base Update").map((hit) => [hit.player, hit.team]),
      [["Cavan Biggio", "Toronto Blue Jays"]],
    );

    const edgecombe = await at("Basketball", "2025-26", "Topps Inception", "50");
    assert.deepEqual(
      edgecombe.filter((hit) => hit.section === "Base").map((hit) => [hit.player, hit.team]),
      [["VJ Edgecombe", "Philadelphia 76ers"]],
    );
  });

  it("keeps a print run the source states for that section", async () => {
    const [heritage] = await loadChecklistsFor({ years: ["2021"], setBrand: "Topps Heritage", sport: "Baseball" });
    const base = heritage?.sections.find((section) => section.name === "Base");
    assert.deepEqual(base?.versions?.find((version) => version[0] === "Black Border"), ["Black Border", 50]);
    assert.deepEqual(base?.versions?.find((version) => version[0] === "Flip Stock"), ["Flip Stock", 5]);

    const [inception] = await loadChecklistsFor({ years: ["2025-26"], setBrand: "Topps Inception", sport: "Basketball" });
    const inceptionBase = inception?.sections.find((section) => section.name === "Base");
    assert.deepEqual(inceptionBase?.versions?.find((version) => version[0] === "Pink"), ["Pink", 99]);
    assert.deepEqual(inceptionBase?.versions?.find((version) => version[0] === "Inception"), ["Inception", 1]);
  });

  it("resolves 2021 Heritage World Series and award base cards the series-1 page lists", async () => {
    const expected = [
      ["26", "Game 1", "Los Angeles Dodgers"],
      ["27", "Game 2", "Tampa Bay Rays"],
      ["28", "Game 4", "Tampa Bay Rays"],
      ["29", "Game 5", "Los Angeles Dodgers"],
      ["30", "Game 6", "Los Angeles Dodgers"],
      ["367", "Willie Mays World Series MVP Award", ""],
      ["368", "Rookie of the Year Award", ""],
    ] as const;
    for (const [cardNumber, player, team] of expected) {
      const hits = await at("Baseball", "2021", "Topps Heritage", cardNumber);
      assert.deepEqual(
        hits.filter((hit) => hit.section === "Base").map((hit) => [hit.player, hit.team]),
        [[player, team]],
        `#${cardNumber}`,
      );
    }
  });

  it("reads 2025-26 Topps Inception base #40 as Nikola Jokić", async () => {
    const hits = await at("Basketball", "2025-26", "Topps Inception", "40");
    assert.deepEqual(
      hits.filter((hit) => hit.section === "Base").map((hit) => hit.player),
      ["Nikola Jokić"],
    );
  });

  it("keeps the index card count equal to the cards in the Heritage 2021 and Inception files", async () => {
    const expected = [
      ["Baseball", "2021", "Topps Heritage", 2512],
      ["Basketball", "2025-26", "Topps Inception", 488],
    ] as const;
    for (const [sport, yearLabel, product, cards] of expected) {
      const [loaded] = await loadChecklistsFor({ years: [yearLabel], setBrand: product, sport });
      assert.ok(loaded);
      const total = loaded.sections.reduce((sum, section) => sum + section.cards.length, 0);
      const entry = CHECKLIST_INDEX.find((row) => row.sport === sport && row.yearLabel === yearLabel && row.product === product);
      assert.equal(total, cards);
      assert.equal(entry?.cards, total);
    }
  });
});
