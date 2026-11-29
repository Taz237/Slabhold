import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { healGapsFrom, healPlanFor } from "./checklist-heal-plan";

describe("where a missing checklist may be read from", () => {
  const csvFiles = ["2024-football-panini-absolute.csv", "2023-football-panini-illusions.csv", "2024-25-basketball-hoops.csv", "notes.md"];

  it("a CSV already saved for it comes first, under any spelling of the set", () => {
    assert.deepEqual(healPlanFor({ sport: "Football", year: "2024", set: "Panini Absolute" }, { csvFiles }), { kind: "csv", file: "2024-football-panini-absolute.csv" });
    assert.deepEqual(healPlanFor({ sport: "Football", year: "2024", set: "Absolute" }, { csvFiles }), { kind: "csv", file: "2024-football-panini-absolute.csv" });
    assert.deepEqual(healPlanFor({ sport: "Basketball", year: "2024-25", set: "NBA Hoops" }, { csvFiles }), { kind: "csv", file: "2024-25-basketball-hoops.csv" });
  });

  it("through 2023 with no CSV: the hobby checklist page", () => {
    const plan = healPlanFor({ sport: "Football", year: "2022", set: "Panini Phoenix" }, { csvFiles });
    assert.equal(plan.kind, "page");
    assert.ok(plan.kind === "page" && plan.urls.includes("https://www.cardboardconnection.com/2022-panini-phoenix-football-nfl-cards"));
  });

  it("2024 on with no CSV: skipped until the team says the page's terms allow it", () => {
    const plan = healPlanFor({ sport: "Football", year: "2025", set: "Panini Phoenix" }, { csvFiles });
    assert.equal(plan.kind, "skip");
    assert.ok(plan.kind === "skip" && /terms/.test(plan.why));
  });

  it("with the OK, the page is named the way that site names it", () => {
    const urls = (sport: string, year: string, set: string) => {
      const plan = healPlanFor({ sport, year, set }, { csvFiles: [], insiderOk: true });
      return plan.kind === "insider" ? plan.urls : [];
    };
    assert.ok(urls("Football", "2025", "Panini Phoenix").includes("https://www.checklistinsider.com/2025-panini-phoenix-football"));
    assert.ok(urls("Football", "2024", "Donruss Elite").includes("https://www.checklistinsider.com/2024-donruss-elite-football"));
    assert.ok(urls("Basketball", "2025-26", "Bowman U Chrome").includes("https://www.checklistinsider.com/2025-26-bowman-university-chrome-basketball"));
    assert.ok(urls("Basketball", "2024-25", "Hoops").includes("https://www.checklistinsider.com/2024-25-nba-hoops-basketball"));
    assert.ok(urls("Baseball", "2025", "Topps Stadium Club").includes("https://www.checklistinsider.com/2025-topps-stadium-club-baseball"));
  });

  it("no sport, no year or no set: skipped, never guessed", () => {
    assert.equal(healPlanFor({ sport: "", year: "2024", set: "Panini Absolute" }, { csvFiles }).kind, "skip");
    assert.equal(healPlanFor({ sport: "Football", year: "", set: "Panini Absolute" }, { csvFiles }).kind, "skip");
    assert.equal(healPlanFor({ sport: "Football", year: "2024", set: "" }, { csvFiles }).kind, "skip");
  });
});

describe("the queue as the heal script reads it", () => {
  it("rows exported from checklist_gaps, most asked first, one per set however it was spelled", () => {
    const gaps = healGapsFrom(
      JSON.stringify([
        { sport: "Football", year_label: "2024", set_brand: "Panini Phoenix", asks: 2 },
        { sport: "Football", year_label: "2024", set_brand: "Panini Absolute", asks: 5 },
        { sport: "Football", year_label: "2024", set_brand: "Absolute", asks: 1 },
      ]),
    );
    assert.deepEqual(gaps, [
      { sport: "Football", year: "2024", set: "Panini Absolute" },
      { sport: "Football", year: "2024", set: "Panini Phoenix" },
    ]);
  });

  it("server log lines", () => {
    const log = ['2026-11-29T10:00:00Z info [checklist-gap] {"sport":"Football","year":"2024","set":"Panini Absolute","reason":"no_checklist"}', "something else", "[checklist-gap] {cut"].join("\n");
    assert.deepEqual(healGapsFrom(log), [{ sport: "Football", year: "2024", set: "Panini Absolute" }]);
  });
});
