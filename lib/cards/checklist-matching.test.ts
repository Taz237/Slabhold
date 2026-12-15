import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SCAN_DIRECTORY } from "@/lib/players/scan-directory";
import { scanChecklistKey } from "@/lib/scan/match";
import { namesAnotherProduct } from "@/lib/scan/raw-text";
import { scanReadFrom } from "@/lib/scan/session";
import { CHECKLIST_INDEX, checklistFilesFor } from "./checklist-load";
import { checklistPhrase, sameChecklistProduct } from "./checklists";

/**
 * Matching a scan's year, set and sport to the checklist files we already have. A file we have
 * must load however the set was spelled; a different product must never load in its place.
 */

describe("one spelling per product", () => {
  const same: [string, string][] = [
    ["Bowman's Best", "BOWMANS BEST"],
    ["Bowman's Best", "2024 Bowman's Best Baseball"],
    ["Bowman U Chrome", "Bowman University Chrome"],
    ["Bowman U Chrome", "Bowman Chrome University"],
    ["Bowman U Best", "Bowman's Best University"],
    ["Topps Chrome", "Topps Chrome Football"],
    ["Panini Prizm", "2024-25 Panini Prizm Basketball"],
    ["Donruss Optic", "Panini Donruss Optic"],
    ["Donruss Optic", "Optic"],
    ["Hoops", "NBA Hoops"],
    ["Hoops", "Panini NBA Hoops"],
    ["Hoops", "Topps NBA Hoops"],
    ["Score", "Panini Score Football"],
    ["Prizm Draft Picks", "Panini Prizm Draft Picks Collegiate"],
    ["Topps Allen & Ginter", "Allen and Ginter"],
    ["Topps Chrome Sapphire", "Topps Chrome Sapphire Edition"],
    ["O-Pee-Chee", "O Pee Chee"],
  ];
  for (const [stored, read] of same) {
    it(`"${read}" is ${stored}`, () => assert.equal(checklistPhrase(read), checklistPhrase(stored)));
  }

  it("a flagship's series and an Update's 'Series' are the checklist's own name", () => {
    for (const name of ["Topps Series 1", "Topps Series 2", "Topps Series One", "Topps Flagship"]) assert.equal(checklistPhrase(name), checklistPhrase("Topps"));
    assert.equal(checklistPhrase("Upper Deck Series 2"), checklistPhrase("Upper Deck"));
    assert.equal(checklistPhrase("Topps Update Series"), checklistPhrase("Topps Update"));
    assert.equal(checklistPhrase("Topps Chrome Update Series"), checklistPhrase("Topps Chrome Update"));
  });

  it("different products stay different", () => {
    const different: [string, string][] = [
      ["Panini Donruss", "Donruss Elite"],
      ["Panini Donruss", "Donruss Optic"],
      ["Panini Contenders", "Contenders Optic"],
      ["Panini Prizm", "Prizm Draft Picks"],
      ["Panini Prizm", "Panini Prizm WNBA"],
      ["Topps Chrome", "Topps Chrome Update"],
      ["Topps Chrome", "Topps Cosmic Chrome"],
      ["Bowman", "Bowman Chrome"],
      ["Bowman U Chrome", "Bowman U Best"],
      ["Bowman's Best", "Bowman U Best"],
      ["Topps", "Topps Update"],
    ];
    for (const [left, right] of different) assert.notEqual(checklistPhrase(left), checklistPhrase(right), `${left} / ${right}`);
  });

  it("a bare sport or a year is never a product", () => {
    assert.equal(checklistPhrase("Football"), "football");
    assert.equal(checklistPhrase("2024"), "2024");
    assert.equal(checklistPhrase(""), "");
  });

  it("no two products in the store share a year, sport and phrase", () => {
    const seen = new Map<string, string>();
    for (const entry of CHECKLIST_INDEX) {
      const key = `${entry.sport}|${entry.yearLabel.slice(0, 4)}|${checklistPhrase(entry.product)}`;
      assert.ok(!seen.has(key) || seen.get(key) === entry.file, `${entry.file} and ${seen.get(key)} would load as one`);
      seen.set(key, entry.file);
    }
  });
});

describe("files we have load for every spelling of their set, year and sport", () => {
  it("every file in the store loads by its own year, product and sport", () => {
    for (const entry of CHECKLIST_INDEX) {
      assert.ok(checklistFilesFor({ years: [entry.yearLabel], setBrand: entry.product, sport: entry.sport }).includes(entry.file), entry.file);
    }
  });

  it("a year spelled either way finds the file: 2024 and 2024-25, and a © year one after", () => {
    assert.deepEqual(checklistFilesFor({ years: ["2024"], setBrand: "Panini Prizm", sport: "Basketball" }), ["2024-25-basketball-panini-prizm"]);
    assert.deepEqual(checklistFilesFor({ years: ["2024-25"], setBrand: "Prizm", sport: "basketball" }), ["2024-25-basketball-panini-prizm"]);
    assert.ok(checklistFilesFor({ years: ["2025", "2024"], setBrand: "Panini Prizm", sport: "Basketball" }).includes("2024-25-basketball-panini-prizm"));
    assert.ok(sameChecklistProduct({ yearLabel: "2024-25", product: "Panini Prizm" }, { yearLabel: "2024", setBrand: "PRIZM BASKETBALL" }));
  });

  const spelled: [years: string[], setBrand: string, sport: string, file: string][] = [
    [["2024"], "Bowman University Chrome", "Football", "2024-football-bowman-u-chrome"],
    [["2024-25"], "Bowman Chrome University", "Basketball", "2024-25-basketball-bowman-u-chrome"],
    [["2025"], "Bowmans Best", "Baseball", "2025-baseball-bowman-s-best"],
    [["2024"], "Panini Donruss Optic", "Football", "2024-football-donruss-optic"],
    [["2024"], "Panini Score", "Football", "2024-football-score"],
    [["2025-26"], "Topps NBA Hoops", "Basketball", "2025-26-basketball-hoops"],
    [["2024"], "Topps Update Series", "Baseball", "2024-baseball-topps-update"],
    [["2024"], "Topps Chrome Update Series", "Baseball", "2024-baseball-topps-chrome-update"],
    [["2025"], "Topps Series One", "Baseball", "2025-baseball-topps"],
    [["2025"], "Topps Chrome Sapphire Edition", "Baseball", "2025-baseball-topps-chrome-sapphire"],
    [["2024"], "2024 Panini Prizm Football", "Football", "2024-football-panini-prizm"],
    [["2025"], "Prizm Draft Picks Collegiate", "Football", "2025-football-prizm-draft-picks"],
  ];
  for (const [years, setBrand, sport, file] of spelled) {
    it(`${years.join("/")} "${setBrand}" (${sport}) loads ${file}`, () => {
      assert.ok(CHECKLIST_INDEX.some((entry) => entry.file === file), "the file is in the store");
      assert.deepEqual(checklistFilesFor({ years, setBrand, sport }), [file]);
    });
  }
});

describe("a product line that names another product never loads the shorter set's checklist", () => {
  const key = (product: string, sport: string, year: string) =>
    scanChecklistKey(
      scanReadFrom({ lines: sport === "BASKETBALL" ? ["VICTOR WEMBANYAMA", "SAN ANTONIO SPURS"] : ["JAYDEN DANIELS", "WASHINGTON COMMANDERS"], backLines: [`${year} PANINI - ${product} ${sport}`, "NO. 12", `© ${year.slice(0, 4)} Panini America, Inc.`], image: null, kind: "card" }, SCAN_DIRECTORY),
      SCAN_DIRECTORY,
    );

  it("DONRUSS ELITE is not Donruss, CONTENDERS OPTIC is not Contenders, PRIZM MONOPOLY is not Prizm", () => {
    // Elite and Contenders Optic have their own 2024 files. Monopoly and Select Draft Picks still have none.
    const own: Record<string, string> = {
      "DONRUSS ELITE": "2024-football-donruss-elite",
      "CONTENDERS OPTIC": "2024-football-contenders-optic",
    };
    for (const [product, short] of [["DONRUSS ELITE", "Panini Donruss"], ["CONTENDERS OPTIC", "Panini Contenders"], ["PRIZM MONOPOLY", "Panini Prizm"], ["SELECT DRAFT PICKS", "Panini Select"]]) {
      const found = key(product, "FOOTBALL", "2024");
      assert.ok(found, product);
      assert.notEqual(checklistPhrase(found.setBrand), checklistPhrase(short), product);
      const files = checklistFilesFor(found);
      assert.deepEqual(files, own[product] ? [own[product]] : [], `${product} loads no shorter set`);
    }
  });

  it("the sets we have still read as themselves", () => {
    assert.deepEqual(checklistFilesFor(key("PRIZM", "FOOTBALL", "2024")!), ["2024-football-panini-prizm"]);
    assert.deepEqual(checklistFilesFor(key("DONRUSS OPTIC", "FOOTBALL", "2024")!), ["2024-football-donruss-optic"]);
    assert.equal(key("DONRUSS OPTIC", "FOOTBALL", "2024")!.setBrand, "Donruss Optic");
    assert.deepEqual(checklistFilesFor(key("PRIZM DRAFT PICKS", "FOOTBALL", "2024")!), ["2024-football-prizm-draft-picks"]);
    assert.deepEqual(checklistFilesFor(key("NBA HOOPS", "BASKETBALL", "2024-25")!), ["2024-25-basketball-hoops"]);
    // Prizm NIL is filed as Prizm (the 2025-26 college product).
    assert.equal(key("PRIZM NIL", "BASKETBALL", "2025-26")!.setBrand, "Panini Prizm");
  });

  it("namesAnotherProduct: only a Panini product line, only a strict part of it", () => {
    assert.equal(namesAnotherProduct("Panini Donruss Elite", "Panini Donruss"), true);
    assert.equal(namesAnotherProduct("Panini Prizm Nil", "Panini Prizm"), false);
    assert.equal(namesAnotherProduct("Panini Prizm", "Panini Prizm"), false);
    assert.equal(namesAnotherProduct("Panini Select", "Panini Prizm"), false);
    assert.equal(namesAnotherProduct("Topps Chrome Update", "Topps Chrome"), false);
    assert.equal(namesAnotherProduct("", "Panini Prizm"), false);
  });
});
