import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { loadChecklistsFor } from "./checklist-load";
import { baseSetHits, playersAt, type ChecklistProduct } from "./checklists";

/** Clubs the code list spells for baseball, plus historical names these pages still print. */
const MLB_TEAMS = new Set([
  "Arizona Diamondbacks",
  "Atlanta Braves",
  "Baltimore Orioles",
  "Boston Red Sox",
  "Chicago Cubs",
  "Chicago White Sox",
  "Cincinnati Reds",
  "Cleveland Guardians",
  "Cleveland Indians",
  "Colorado Rockies",
  "Detroit Tigers",
  "Florida Marlins",
  "Houston Astros",
  "Kansas City Royals",
  "Los Angeles Angels",
  "Los Angeles Dodgers",
  "Miami Marlins",
  "Milwaukee Brewers",
  "Minnesota Twins",
  "Montreal Expos",
  "New York Mets",
  "New York Yankees",
  "Athletics",
  "Oakland Athletics",
  "Philadelphia Phillies",
  "Pittsburgh Pirates",
  "San Diego Padres",
  "San Francisco Giants",
  "Seattle Mariners",
  "St. Louis Cardinals",
  "Tampa Bay Rays",
  "Texas Rangers",
  "Toronto Blue Jays",
  "Washington Nationals",
]);

function checklistFile(file: string): ChecklistProduct {
  return JSON.parse(readFileSync(join(process.cwd(), "lib/cards/data/checklists", file), "utf8")) as ChecklistProduct;
}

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

  it("2023 Bowman Chrome Sapphire teams are real MLB clubs", () => {
    const product = checklistFile("2023-baseball-bowman-chrome-sapphire.json");
    const stray = product.teams.filter((team) => !MLB_TEAMS.has(team));
    assert.deepEqual(stray, []);
    const variations = product.sections.find((section) => section.name === "Bowman Chrome Sapphire Image Variations");
    const dePaula = variations?.cards.find((card) => card[0] === "BCP-172" && card[1] === "Josue De Paula");
    assert.equal(dePaula ? product.teams[dePaula[2]] : "", "Los Angeles Dodgers");
  });

  it("2022 Panini Prizm keeps one base Bo Bichette and labels the second #110 as Tier II", () => {
    const product = checklistFile("2022-baseball-panini-prizm.json");
    const base = product.sections.find((section) => section.name === "Base");
    const tier = product.sections.find((section) => section.name === "Tier II");
    const baseHits = base?.cards.filter((card) => card[0] === "110" && card[1] === "Bo Bichette") ?? [];
    const tierHits = tier?.cards.filter((card) => card[0] === "110" && card[1] === "Bo Bichette") ?? [];
    assert.equal(baseHits.length, 1);
    assert.equal(tierHits.length, 1);
    assert.equal(product.teams[baseHits[0][2]], "Toronto Blue Jays");
    assert.equal(product.teams[tierHits[0][2]], "Toronto Blue Jays");
  });

  it("keeps a print run the checklist page states for that section", async () => {
    const [phoenix] = await loadChecklistsFor({ years: ["2022"], setBrand: "Panini Phoenix", sport: "Football" });
    const base = phoenix?.sections.find((section) => section.name === "Base");
    assert.deepEqual(base?.versions?.find((version) => version[0] === "Red"), ["Red", 250]);
    assert.equal(base?.versions?.some((version) => version[0] === "Red Lazer"), false);
  });
});
