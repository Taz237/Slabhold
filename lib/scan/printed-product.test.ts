import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SETS } from "@/lib/card-options";
import { CHECKLIST_INDEX } from "@/lib/cards/checklist-load";
import { checklistPhrase } from "@/lib/cards/checklist-phrase";
import { INDEXED_DIRECTORY } from "@/lib/players/directory";
import { rankScanMatches, type RankOptions } from "./match";
import { missReadFromScan } from "./miss-finder";
import { LONGER_PRODUCTS } from "./printed-product";
import { productLineOf } from "./raw-text";
import { revealReadFromScan } from "./reveal";
import { scanReadFrom } from "./session";

/** A short set name never hides the longer or different product the card names. The whole-card cases are in bakeoff-fixtures-product-name.ts. */

const readOf = (front: string[], back: string[] | null) => scanReadFrom({ lines: front, backLines: back, image: null, kind: "card" }, INDEXED_DIRECTORY);
const matches = (front: string[], back: string[] | null, options: Partial<RankOptions> & { rows?: Parameters<typeof rankScanMatches>[1] } = {}) =>
  rankScanMatches(readOf(front, back), options.rows ?? [], { directory: INDEXED_DIRECTORY, products: null, soldTitles: [], ...options }).matches;
const setOf = (front: string[], back: string[] | null) => matches(front, back)[0]?.setBrand;

const JUDGE = ["TOPPS", "AARON JUDGE", "YANKEES"];

describe("the product line", () => {
  it("reads whole, with FROM and a full stop, and wrapped onto one or two more lines", () => {
    for (const lines of [
      ["FROM 2026 TOPPS MOTIF BASKETBALL."],
      ["FROM 2026 TOPPS", "MOTIF BASKETBALL"],
      ["DRIP", "from 2026 Topps Motif", "Basketball"],
    ]) assert.deepEqual(productLineOf(lines), { product: "Topps Motif", year: "2026", sport: lines.join(" ").includes("BASK") ? "BASKETBALL" : "Basketball" }, lines.join(" / "));
    assert.equal(productLineOf(["2025 PANINI", "SELECT", "BASEBALL"])?.product, "Panini Select");
  });

  it("a flagship line names no longer product, and a cut-off one says so", () => {
    assert.deepEqual(productLineOf(["FROM 2024 TOPPS", "FOOTBALL"]), { product: "", year: "2024", sport: "FOOTBALL" });
    assert.equal(productLineOf(["FROM 2024 TOPPS", "AARON JUDGE"])?.cut, true);
    assert.equal(productLineOf(["2024 TOPPS", "THE BEST BACK IN COLLEGE FOOTBALL"]), null, "a bio never joins the maker's line");
  });

  it("the FROM line beats the old design an insert copies", () => {
    assert.equal(productLineOf(["1990 TOPPS CHROME BASEBALL", "FROM 2025 TOPPS SERIES 1 BASEBALL"])?.product, "Topps Series 1");
  });
});

describe("what only rules the short name out leaves the set open", () => {
  it("a cut-off FROM line is never flagship Topps", () => {
    assert.equal(setOf(JUDGE, ["AARON JUDGE", "FROM 2025 TOPPS"]), "");
  });

  it("a misread SELECT beside PRIZM is neither set", () => {
    assert.equal(setOf(["CELECT", "TRE JOHNSON III"], ["PRIZM", "NO. 6", "TRE JOHNSON III"]), "");
  });

  it("CHROME beside an insert's code can be a flagship Silver Pack card", () => {
    assert.equal(setOf(JUDGE, ["T90C-12", "CHROME", "AARON JUDGE", "© 2025 THE TOPPS COMPANY, INC."]), "");
  });

  it("a season is not guessed from the calendar year on a product with no checklist", () => {
    for (const legal of [[], ["© 2026 THE TOPPS COMPANY, INC."]]) {
      const [top] = matches(["TOPPS", "DYLAN HARPER"], ["FROM 2026 TOPPS MOTIF BASKETBALL.", ...legal]);
      assert.deepEqual([top.setBrand, top.yearLabel], ["Topps Motif", ""]);
    }
  });
});

describe("a product line with part of its name cut off", () => {
  const front = ["TAANACULATE", "310", "Signature", "PEP GUARDIOLA"];
  const back = (...line: string[]) => ["PEP GUARDIOLA", "SMA-PG", "No.", ...line, "© 2025 Panini America, Inc."];

  it("never becomes a made-up set: the set stays open", () => {
    for (const line of [["2024-25 PANINI -", "ICULATE COLLECTION SOCCER"], ["2024-25 PANINI - ACULATE COLLECTION SOCCER"], ["2024-25 PANINI -", "ACULATE SOCCER"]]) {
      const top = matches(front, back(...line))[0];
      assert.equal(top?.setBrand ?? "", "", line.join(" / "));
      assert.equal(top?.playerName, "Pep Guardiola", line.join(" / "));
    }
  });

  it("a real product we don't list still keeps the name it prints", () => {
    for (const [line, name] of [
      ["2025-26 PANINI - SIGNATURE SERIES BASKETBALL", "Panini Signature Series"],
      ["2023 PANINI - ILLUSIONS FOOTBALL", "Panini Illusions"],
      ["2024 PANINI - THREE AND TWO BASEBALL", "Panini Three And Two"],
    ]) assert.equal(setOf(["LEBRON JAMES"], ["No. 12", "LEBRON JAMES", line]), name, line);
  });
});

describe("the short name stays when nothing longer is printed", () => {
  it("a trademark list across two lines, a year beside TOPPS on the front, and OPTIC PREVIEW", () => {
    assert.equal(setOf(JUDGE, ["300", "AARON JUDGE", "TOPPS, CHROME AND BOWMAN ARE REGISTERED", "TRADEMARKS OF THE TOPPS COMPANY, INC."]), "Topps");
    assert.equal(setOf(["2025 TOPPS", "AARON JUDGE", "CHROME"], null), "Topps");
    assert.equal(setOf(["DONRUSS", "CALEB WILLIAMS"], ["OPTIC", "PREVIEW", "CALEB WILLIAMS"]), "Panini Donruss");
  });

  it("SIGNATURE SELECTIONS and a wrapped bio's select are not the Select logo", () => {
    assert.equal(setOf(["PRIZM", "TRE JOHNSON III"], ["PRIZM", "SIGNATURE SELECTIONS", "NO. 6", "TRE JOHNSON III"]), "Panini Prizm");
    assert.equal(setOf(["PRIZM", "TRE JOHNSON III"], ["PRIZM", "He is one of a", "select", "few guards", "TRE JOHNSON III"]), "Panini Prizm");
  });
});

describe("nothing else brings the ruled-out name back", () => {
  const front = ["TOPPS", "DYLAN HARPER"];
  const back = ["FROM 2026 TOPPS MOTIF BASKETBALL.", "DYLAN HARPER"];

  it("not a sold title or a catalog row, at the top or below it", () => {
    const row = { id: "row", playerName: "Dylan Harper", yearLabel: "2026-27", setBrand: "Topps", cardNumber: "12", sport: "Basketball", parallel: "Base", isRookie: false };
    const soldTitles = ["2026-27 Topps Dylan Harper #12 Spurs", "2026-27 Topps Dylan Harper #12"].map((title) => ({ title, price: 5 }));
    const all = matches(front, back, { rows: [row], soldTitles });
    assert.equal(all[0]?.setBrand, "Topps Motif");
    assert.ok(all.every((match) => match.setBrand !== "Topps"), JSON.stringify(all.map((match) => match.setBrand)));
  });

  it("not the reveal's lines or the search a miss starts from", () => {
    const read = readOf(["PRIZM", "TRE JOHNSON III"], ["PRIZM", "SELECT", "TRE JOHNSON III"]);
    assert.equal(revealReadFromScan(read, "Tre Johnson III").set, "Panini Select");
    assert.equal(missReadFromScan(read, "Tre Johnson III").set, "Panini Select");
    assert.equal(missReadFromScan(readOf(front, back), "Dylan Harper").set, "Topps Motif");
  });
});

it("every checklist product whose name holds a shorter set is known", () => {
  const words = (name: string) => checklistPhrase(name).split(" ").filter((word) => word !== "and");
  const listed = new Set(SETS.map((name) => checklistPhrase(name)));
  const known = new Set<string>(LONGER_PRODUCTS.map((name) => checklistPhrase(name)));
  const missing = [...new Set(CHECKLIST_INDEX.map((entry) => entry.product))]
    // Sapphire Editions and Topps Holiday have rules of their own.
    .filter((name) => !/sapphire|holiday/i.test(name) && !listed.has(checklistPhrase(name)) && !known.has(checklistPhrase(name)))
    .filter((name) => SETS.some((set) => words(set).every((word) => words(name).includes(word))));
  assert.deepEqual(missing, []);
});
