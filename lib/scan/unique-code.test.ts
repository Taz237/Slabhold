import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ChecklistProduct } from "@/lib/cards/checklists";
import { checklistFilesFor, loadChecklistsFor } from "@/lib/cards/checklist-load";
import { loadProductData } from "@/lib/cards/product-data";
import { SCAN_DIRECTORY } from "@/lib/players/scan-directory";
import { rankScanMatches, scanChecklistKey, type ScanMatch } from "./match";
import { scanReadFrom, type ScanCapture } from "./session";

/**
 * A printed code the checklists can prove, and nothing they can't.
 * The year is filled only when this player at this code is in exactly one loaded year of the set.
 * The set is filled only when the code is in exactly one loaded set. A second year or a second set
 * stays open. Typed lines, the store's checklist files, and one made-up second year.
 */

const products = loadProductData();

async function shown(over: { lines: string[]; backLines?: string[] | null }, extra: readonly ChecklistProduct[] = []): Promise<ScanMatch | undefined> {
  const capture: ScanCapture = { backLines: null, image: null, kind: "card", ...over };
  const read = scanReadFrom(capture, SCAN_DIRECTORY);
  const key = scanChecklistKey(read, SCAN_DIRECTORY);
  const checklists = [...extra, ...(key ? await loadChecklistsFor(key) : [])];
  return rankScanMatches(read, [], { directory: SCAN_DIRECTORY, products: await products, soldTitles: [], checklists }).matches[0];
}

const card = (match: ScanMatch | undefined) => [match?.playerName ?? "", match?.yearLabel ?? "", match?.setBrand ?? "", match?.cardNumber ?? ""];

/** A second year of the same code, so the store's one year is no longer the only one. */
function secondYear(yearLabel: string, product: string, number: string, player: string): ChecklistProduct {
  return {
    sport: "Baseball",
    yearLabel,
    product,
    source: "fixture",
    read: "2026-12-16",
    teams: ["Philadelphia Phillies"],
    sections: [{ name: "Paper Prospects", cards: [[number, player, 0]] }],
  };
}

describe("a printed code and a set, and no year", () => {
  it("1ST BOWMAN and BP-27, no team: only 2024 Bowman has Aidan Miller there, and the year is likely", async () => {
    const top = await shown({ lines: ["1ST BOWMAN", "AIDAN MILLER", "BP-27"] });
    assert.deepEqual(card(top), ["Aidan Miller", "2024", "Bowman", "BP-27"]);
    assert.equal(top?.sureness.year, "likely");
    assert.notEqual(top?.sureness.year, "sure");
  });

  it("the team read as PHILLIES, which does not name the sport: still 2024, likely", async () => {
    const top = await shown({ lines: ["1ST BOWMAN", "AIDAN MILLER", "PHILLIES", "BP-27"] });
    assert.deepEqual(card(top), ["Aidan Miller", "2024", "Bowman", "BP-27"]);
    assert.equal(top?.sureness.year, "likely");
  });

  it("the full team still reads 2024, and the checklist year is likely", async () => {
    const top = await shown({ lines: ["3B", "1ST BOWMAN", "PHILADELPHIA PHILLIES", "BP-27", "AIDAN MILLER"] });
    assert.deepEqual(card(top), ["Aidan Miller", "2024", "Bowman", "BP-27"]);
    assert.equal(top?.sureness.year, "likely");
    assert.notEqual(top?.sureness.year, "sure");
  });

  it("Gilbert BP-58 with the full team is 2020, and that checklist year is likely", async () => {
    const top = await shown({ lines: ["BOWMAN", "LOGAN GILBERT", "SEATTLE MARINERS", "BP-58"] });
    assert.equal(top?.playerName, "Logan Gilbert");
    assert.equal(top?.setBrand, "Bowman");
    assert.equal(top?.cardNumber, "BP-58");
    assert.equal(top?.yearLabel, "2020");
    assert.equal(top?.sureness.year, "likely");
    assert.notEqual(top?.sureness.year, "sure");
  });

  it("the same code in a second year's checklist stays open", async () => {
    const top = await shown({ lines: ["1ST BOWMAN", "AIDAN MILLER", "BP-27"] }, [secondYear("2025", "Bowman", "BP-27", "Aidan Miller")]);
    assert.equal(top?.playerName, "Aidan Miller");
    assert.equal(top?.setBrand, "Bowman");
    assert.equal(top?.cardNumber, "BP-27");
    assert.equal(top?.yearLabel ?? "", "");
  });

  it("BP-27 on a player the checklists don't put there: the year stays open", async () => {
    const top = await shown({ lines: ["1ST BOWMAN", "AARON JUDGE", "BP-27"] });
    assert.equal(top?.playerName, "Aaron Judge");
    assert.equal(top?.setBrand, "Bowman");
    assert.equal(top?.yearLabel ?? "", "");
  });

  it("no player read: the code does not pick a year or a name", async () => {
    const top = await shown({ lines: ["1ST BOWMAN", "BP-27"] });
    assert.equal(top?.playerName ?? "", "");
    assert.equal(top?.yearLabel ?? "", "");
  });
});

describe("a year printed alone on its own line", () => {
  it("2025 with BP-27 leaves the year open", async () => {
    const top = await shown({ lines: ["2025", "1ST BOWMAN", "AIDAN MILLER", "BP-27"] });
    assert.equal(top?.playerName, "Aidan Miller");
    assert.equal(top?.setBrand, "Bowman");
    assert.equal(top?.cardNumber, "BP-27");
    assert.equal(top?.yearLabel ?? "", "");
  });

  it("2025-26 with BP-27, with and without the team, leaves the year open", async () => {
    for (const lines of [
      ["2025-26", "1ST BOWMAN", "AIDAN MILLER", "BP-27"],
      ["2025-26", "1ST BOWMAN", "PHILADELPHIA PHILLIES", "AIDAN MILLER", "BP-27"],
      ["2025/26", "1ST BOWMAN", "AIDAN MILLER", "BP-27"],
    ]) {
      const top = await shown({ lines });
      assert.equal(top?.yearLabel ?? "", "", lines.join(" | "));
      assert.equal(top?.cardNumber, "BP-27", lines.join(" | "));
    }
  });

  it("2025. with BP-27, with and without the team, leaves the year open", async () => {
    for (const lines of [
      ["2025.", "1ST BOWMAN", "AIDAN MILLER", "BP-27"],
      ["2025.", "1ST BOWMAN", "PHILADELPHIA PHILLIES", "AIDAN MILLER", "BP-27"],
      ["2025 ", "1ST BOWMAN", "AIDAN MILLER", "BP-27"],
    ]) {
      const top = await shown({ lines });
      assert.equal(top?.yearLabel ?? "", "", lines.join(" | "));
      assert.equal(top?.cardNumber, "BP-27", lines.join(" | "));
    }
  });

  it("2024 BOWMAN printed with BP-27 stays sure", async () => {
    const top = await shown({ lines: ["2024 BOWMAN", "AIDAN MILLER", "PHILADELPHIA PHILLIES", "BP-27"] });
    assert.equal(top?.playerName, "Aidan Miller");
    assert.equal(top?.yearLabel, "2024");
    assert.equal(top?.setBrand, "Bowman");
    assert.equal(top?.cardNumber, "BP-27");
    assert.equal(top?.sureness.year, "sure");
  });

  it("2025 on the back with BCP-220 leaves the year open", async () => {
    const top = await shown({
      lines: ["ROMAN ANTHONY", "BOSTON RED SOX", "OF"],
      backLines: ["2025", "BCP-220", "ROMAN ANTHONY", "OUTFIELD"],
    });
    assert.equal(top?.playerName, "Roman Anthony");
    assert.equal(top?.cardNumber, "BCP-220");
    assert.equal(top?.yearLabel ?? "", "");
  });
});

describe("a chrome code and no year", () => {
  it("BCP-220 and no logo: only 2023 Bowman Chrome has Roman Anthony there, likely", async () => {
    const top = await shown({
      lines: ["ROMAN ANTHONY", "BOSTON RED SOX", "OF"],
      backLines: ["BCP-220", "ROMAN ANTHONY", "OUTFIELD"],
    });
    assert.deepEqual(card(top), ["Roman Anthony", "2023", "Bowman Chrome", "BCP-220"]);
    assert.equal(top?.sureness.year, "likely");
    assert.equal(top?.sureness.set, "likely");
    assert.notEqual(top?.sureness.year, "sure");
  });

  it("the same code in a second year of Bowman Chrome stays open", async () => {
    const top = await shown(
      { lines: ["ROMAN ANTHONY", "BOSTON RED SOX", "OF"], backLines: ["BCP-220", "ROMAN ANTHONY", "OUTFIELD"] },
      [secondYear("2024", "Bowman Chrome", "BCP-220", "Roman Anthony")],
    );
    assert.equal(top?.playerName, "Roman Anthony");
    assert.equal(top?.setBrand ?? "", "");
    assert.equal(top?.yearLabel ?? "", "");
    assert.equal(top?.cardNumber, "BCP-220");
  });

  it("BCP-71 is on Bowman and on Bowman Sapphire: the set stays open", async () => {
    const top = await shown({
      lines: ["ROMAN ANTHONY", "BOSTON RED SOX", "OF"],
      backLines: ["BCP-71", "ROMAN ANTHONY", "OUTFIELD"],
    });
    assert.equal(top?.playerName, "Roman Anthony");
    assert.equal(top?.cardNumber, "BCP-71");
    assert.equal(top?.setBrand ?? "", "");
    assert.equal(top?.yearLabel ?? "", "");
  });

  it("BCP-142, a code no checklist has him at: the set stays open", async () => {
    const top = await shown({
      lines: ["ROMAN ANTHONY", "BOSTON RED SOX", "OF"],
      backLines: ["BCP-142", "ROMAN ANTHONY", "OUTFIELD"],
    });
    assert.equal(top?.setBrand ?? "", "");
    assert.equal(top?.yearLabel ?? "", "");
    assert.equal(top?.cardNumber, "BCP-142");
  });
});

describe("one loaded year of a code that repeats, with the later year taken out", () => {
  async function trimmed(lines: string[], back: string[] | null, dropYear: string): Promise<ScanMatch | undefined> {
    const capture: ScanCapture = { lines, backLines: back, image: null, kind: "card" };
    const read = scanReadFrom(capture, SCAN_DIRECTORY);
    const key = scanChecklistKey(read, SCAN_DIRECTORY);
    const loaded = key ? await loadChecklistsFor(key) : [];
    const checklists = loaded.filter((product) => product.yearLabel !== dropYear);
    return rankScanMatches(read, [], { directory: SCAN_DIRECTORY, products: await products, soldTitles: [], checklists }).matches[0];
  }

  it("Gilbert BP-58, 2021 taken out, is 2020 and likely", async () => {
    const top = await trimmed(["BOWMAN", "LOGAN GILBERT", "BP-58"], null, "2021");
    assert.equal(top?.playerName, "Logan Gilbert");
    assert.equal(top?.cardNumber, "BP-58");
    assert.equal(top?.yearLabel, "2020");
    assert.equal(top?.sureness.year, "likely");
    assert.notEqual(top?.sureness.year, "sure");
  });

  it("Druw Jones BCP-249, 2024 taken out, is 2023 Bowman Chrome and likely", async () => {
    const top = await trimmed(["DRUW JONES", "BCP-249"], null, "2024");
    assert.equal(top?.playerName, "Druw Jones");
    assert.equal(top?.cardNumber, "BCP-249");
    assert.equal(top?.yearLabel, "2023");
    assert.equal(top?.setBrand, "Bowman Chrome");
    assert.equal(top?.sureness.year, "likely");
    assert.equal(top?.sureness.set, "likely");
    assert.notEqual(top?.sureness.year, "sure");
  });

  it("Brendan McKay BD-100, 2018 taken out, is 2017 and likely", async () => {
    const top = await trimmed(["BOWMAN", "BRENDAN MCKAY", "BD-100"], null, "2018");
    assert.equal(top?.playerName, "Brendan McKay");
    assert.equal(top?.cardNumber, "BD-100");
    assert.equal(top?.yearLabel, "2017");
    assert.equal(top?.sureness.year, "likely");
    assert.notEqual(top?.sureness.year, "sure");
  });

  it("the same codes with every loaded year stay open", async () => {
    const gilbert = await shown({ lines: ["BOWMAN", "LOGAN GILBERT", "BP-58"] });
    assert.equal(gilbert?.yearLabel ?? "", "");
    const jones = await shown({ lines: ["DRUW JONES", "BCP-249"] });
    assert.equal(jones?.yearLabel ?? "", "");
    const mckay = await shown({ lines: ["BOWMAN", "BRENDAN MCKAY", "BD-100"] });
    assert.equal(mckay?.yearLabel ?? "", "");
  });
});

describe("a chrome code and no year", () => {
  it("loads every Bowman product when the chrome code has no year, and none when the flag is off", () => {
    const files = checklistFilesFor({ years: [], setBrand: "Bowman Chrome", sport: "Baseball", family: "bowman", allYears: true });
    assert.ok(files.includes("2023-baseball-bowman-chrome"));
    assert.ok(files.includes("2024-baseball-bowman"));
    assert.ok(files.includes("2026-baseball-bowman-chrome"));
    assert.ok(files.length > 16, `${files.length}`);
    assert.deepEqual(checklistFilesFor({ years: [], setBrand: "Bowman", sport: "Baseball", family: "bowman" }), []);
  });
});
