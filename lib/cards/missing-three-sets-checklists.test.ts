import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CHECKLIST_INDEX, checklistFilesFor, loadChecklistsFor } from "./checklist-load";
import { checklistCardCount } from "./checklist-import";
import { playersAt } from "./checklists";

/**
 * Panini Immaculate, Panini One and One, Panini One, and 1997-98 Fleer Ultra.
 * The lists were already checked against a second source. This only checks that
 * they load, name the right player, and keep the print runs the files state.
 */

const FILES = [
  "1997-98-basketball-fleer-ultra",
  "2022-23-basketball-panini-immaculate",
  "2023-24-basketball-panini-immaculate",
  "2023-24-basketball-panini-one-and-one",
  "2023-football-panini-immaculate",
  "2023-football-panini-one",
  "2024-25-basketball-panini-immaculate",
  "2024-25-basketball-panini-one-and-one",
] as const;

const at = async (sport: string, yearLabel: string, setBrand: string, cardNumber: string) =>
  playersAt(await loadChecklistsFor({ years: [yearLabel], setBrand, sport }), { yearLabel, setBrand, cardNumber, sport });

describe("Immaculate, One and One, and 1997-98 Ultra checklists", () => {
  it("each file loads, and its card count matches its index row", async () => {
    for (const file of FILES) {
      const entry = CHECKLIST_INDEX.find((row) => row.file === file);
      assert.ok(entry, `${file} is not in the index`);
      const [product] = (await loadChecklistsFor({ years: [entry.yearLabel], setBrand: entry.product, sport: entry.sport })).filter(
        (item) => item.product === entry.product && item.yearLabel === entry.yearLabel,
      );
      assert.ok(product, `${file} did not load`);
      assert.equal(checklistCardCount(product), entry.cards, file);
    }
  });

  it("resolves a card to the player and team on it", async () => {
    const davis = await at("Basketball", "2024-25", "Panini Immaculate", "26");
    assert.deepEqual(
      davis.filter((hit) => hit.section === "Base").map((hit) => [hit.player, hit.team]),
      [["Anthony Davis", "Los Angeles Lakers"]],
    );

    const wemby = await at("Basketball", "2023-24", "Panini Immaculate", "28");
    assert.deepEqual(
      wemby.filter((hit) => hit.section === "Base").map((hit) => [hit.player, hit.team]),
      [["Victor Wembanyama", "San Antonio Spurs"]],
    );

    const trae = await at("Basketball", "2022-23", "Panini Immaculate", "2");
    assert.deepEqual(
      trae.filter((hit) => hit.section === "Base").map((hit) => [hit.player, hit.team]),
      [["Trae Young", "Atlanta Hawks"]],
    );

    const higgins = await at("Football", "2023", "Panini Immaculate", "7");
    assert.deepEqual(
      higgins.filter((hit) => hit.section === "Base").map((hit) => [hit.player, hit.team]),
      [["Tee Higgins", "Cincinnati Bengals"]],
    );

    const giddey = await at("Basketball", "2024-25", "Panini One and One", "79");
    assert.deepEqual(
      giddey.filter((hit) => hit.section === "Base").map((hit) => [hit.player, hit.team]),
      [["Josh Giddey", "Chicago Bulls"]],
    );

    const luka = await at("Basketball", "2023-24", "Panini One and One", "97");
    assert.deepEqual(
      luka.filter((hit) => hit.section === "Base").map((hit) => [hit.player, hit.team]),
      [["Luka Doncic", "Dallas Mavericks"]],
    );

    const purdy = await at("Football", "2023", "Panini One", "9");
    assert.deepEqual(
      purdy.filter((hit) => hit.section === "Color Blast").map((hit) => [hit.player, hit.team]),
      [["Brock Purdy", "San Francisco 49ers"]],
    );

    const kobe = await at("Basketball", "1997-98", "Fleer Ultra", "1");
    assert.deepEqual(
      kobe.filter((hit) => hit.section === "Base").map((hit) => [hit.player, hit.team]),
      [["Kobe Bryant", "Los Angeles Lakers"]],
    );

    const jordan = await at("Basketball", "1997-98", "Fleer Ultra", "23");
    assert.deepEqual(
      jordan.filter((hit) => hit.section === "Base").map((hit) => [hit.player, hit.team]),
      [["Michael Jordan", "Chicago Bulls"]],
    );
  });

  it("keeps a print run the file states for that section", async () => {
    const [immaculate] = await loadChecklistsFor({ years: ["2022-23"], setBrand: "Panini Immaculate", sport: "Basketball" });
    const immaculateBase = immaculate?.sections.find((section) => section.name === "Base");
    assert.deepEqual(immaculateBase?.versions?.find((version) => version[0] === "Base"), ["Base", 99]);
    assert.deepEqual(immaculateBase?.versions?.find((version) => version[0] === "Red"), ["Red", 49]);
    assert.deepEqual(immaculateBase?.versions?.find((version) => version[0] === "Holo"), ["Holo", 3]);
    assert.deepEqual(immaculateBase?.versions?.find((version) => version[0] === "Platinum"), ["Platinum", 1]);

    const [oneAndOne] = await loadChecklistsFor({ years: ["2024-25"], setBrand: "Panini One and One", sport: "Basketball" });
    const oneBase = oneAndOne?.sections.find((section) => section.name === "Base");
    assert.deepEqual(oneBase?.versions?.find((version) => version[0] === "Orange"), ["Orange", 49]);
    assert.deepEqual(oneBase?.versions?.find((version) => version[0] === "FOTL White"), ["FOTL White", 7]);

    const [ultra] = await loadChecklistsFor({ years: ["1997-98"], setBrand: "Fleer Ultra", sport: "Basketball" });
    const ultraBase = ultra?.sections.find((section) => section.name === "Base");
    assert.deepEqual(ultraBase?.versions?.find((version) => version[0] === "Platinum Medallion"), ["Platinum Medallion", 100]);
    assert.deepEqual(ultraBase?.versions?.find((version) => version[0] === "Masterpiece"), ["Masterpiece", 1]);
  });

  it("loads under the name the app uses, including Immaculate Collection", () => {
    const loads = (years: string[], setBrand: string, sport: string, file: string) => {
      assert.deepEqual(checklistFilesFor({ years, setBrand, sport }), [file], `${setBrand} ${years[0]} ${sport}`);
    };
    loads(["2024-25"], "Panini Immaculate", "Basketball", "2024-25-basketball-panini-immaculate");
    loads(["2024-25"], "Immaculate Collection", "Basketball", "2024-25-basketball-panini-immaculate");
    loads(["2023-24"], "Panini Immaculate", "Basketball", "2023-24-basketball-panini-immaculate");
    loads(["2023-24"], "Immaculate Collection", "Basketball", "2023-24-basketball-panini-immaculate");
    loads(["2022-23"], "Panini Immaculate", "Basketball", "2022-23-basketball-panini-immaculate");
    loads(["2022-23"], "Immaculate Collection", "Basketball", "2022-23-basketball-panini-immaculate");
    loads(["2023"], "Panini Immaculate", "Football", "2023-football-panini-immaculate");
    loads(["2023"], "Immaculate Collection", "Football", "2023-football-panini-immaculate");
    loads(["2024-25"], "Panini One and One", "Basketball", "2024-25-basketball-panini-one-and-one");
    loads(["2023-24"], "Panini One and One", "Basketball", "2023-24-basketball-panini-one-and-one");
    loads(["2023"], "Panini One", "Football", "2023-football-panini-one");
    loads(["1997-98"], "Fleer Ultra", "Basketball", "1997-98-basketball-fleer-ultra");
    // A bare "Ultra" is a different phrase from "Fleer Ultra" in the matching code, so it does not load this file.
    assert.equal(checklistFilesFor({ years: ["1997-98"], setBrand: "Ultra", sport: "Basketball" }).includes("1997-98-basketball-fleer-ultra"), false);
  });
});
