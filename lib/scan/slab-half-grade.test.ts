import assert from "node:assert/strict";
import { test } from "node:test";

import { loadChecklistsFor } from "@/lib/cards/checklist-load";
import { loadProductData } from "@/lib/cards/product-data";
import { SCAN_DIRECTORY } from "@/lib/players/scan-directory";
import { settleCapture } from "./alternates";
import { gradeOpen, scanCompGrade } from "./comp";
import { lookupLiveSolds, type LiveSoldsDeps } from "./live-solds";
import { rankScanMatches, scanChecklistKey } from "./match";
import { scanReadFrom, type ScanCapture } from "./session";
import { readSlabLabel } from "./slab-label";

/**
 * A slab's half grade can read in pieces: the grade words on one line and ".5", "8 .5" or "8,5" on
 * the next. The words alone stand for the whole number below it (NM-MT is 8), so filling the grade
 * from them would price an 8.5 as an 8. With a half-point piece read, the grade is the half grade
 * when the pieces join cleanly, and open otherwise. Typed lines, made-up certs.
 */

const HERBERT = ["2020 PANINI PRIZM", "#325", "JUSTIN HERBERT"];
const psa = (...grade: string[]) => ["PSA", ...HERBERT, ...grade, "52345678"];
const bgs = (...grade: string[]) => ["BECKETT", ...HERBERT, ...grade, "0012345678"];

/** The normal scan path, the sold-price lookup included: the grade shown, and every search that ran. */
async function scan(lines: string[]): Promise<{ grade: string | null; open: boolean; queries: string[]; status: string; served: string | null }> {
  const capture: ScanCapture = { backLines: null, image: null, kind: "slab", lines };
  const settled = settleCapture(capture, SCAN_DIRECTORY);
  const read = scanReadFrom(settled, SCAN_DIRECTORY);
  const key = scanChecklistKey(read, SCAN_DIRECTORY);
  const checklists = key ? await loadChecklistsFor(key) : [];
  const top = rankScanMatches(read, [], { directory: SCAN_DIRECTORY, products: await loadProductData(), soldTitles: [], checklists }).matches[0];
  assert.ok(top);
  assert.equal(top.playerName, "Justin Herbert");
  const queries: string[] = [];
  const deps: LiveSoldsDeps = {
    directory: SCAN_DIRECTORY,
    products: loadProductData,
    checklists: (card) => loadChecklistsFor(card),
    cachedTitles: async () => [],
    quickCompCache: async () => null,
    liveSearch: async (query) => {
      queries.push(query);
      return { ok: true, results: [], fetchedAt: "2026-11-16T12:00:00.000Z" };
    },
    storeQuickComp: async () => {},
  };
  const solds = await lookupLiveSolds({ capture: { lines: settled.lines, backLines: settled.backLines, kind: settled.kind }, rows: [] }, "fixture-user", deps);
  const served = solds.matches[0];
  return { grade: scanCompGrade(top), open: gradeOpen(top), queries, status: solds.comp.status, served: served ? scanCompGrade(served) : null };
}

/** The half grade, or the grade left open and asked; never the whole number below, and never searched as it. */
async function halfOrOpen(lines: string[], half: string, whole: string) {
  const { grade, open, queries, status, served } = await scan(lines);
  assert.notEqual(grade, whole, lines.join(" / "));
  assert.notEqual(served, whole);
  for (const query of queries) assert.doesNotMatch(query, new RegExp(`${whole.replace(".", "\\.")}(?![.\\d])`), query);
  if (open) {
    assert.equal(status, "grade");
    assert.deepEqual(queries, []);
  } else {
    assert.equal(grade, half);
    assert.equal(served, half);
  }
  return { grade, open };
}

test("PSA NM-MT then .5: 8.5, never 8", async () => {
  const { grade } = await halfOrOpen(psa("NM-MT", ".5"), "PSA 8.5", "PSA 8");
  assert.equal(grade, "PSA 8.5");
  assert.equal(readSlabLabel(psa("NM-MT", ".5")).varietyText, "");
});

test("PSA NM-MT then 8 .5: 8.5, never 8", async () => {
  const { grade } = await halfOrOpen(psa("NM-MT", "8 .5"), "PSA 8.5", "PSA 8");
  assert.equal(grade, "PSA 8.5");
});

test("PSA NM-MT then 8,5: 8.5, never 8", async () => {
  const { grade } = await halfOrOpen(psa("NM-MT", "8,5"), "PSA 8.5", "PSA 8");
  assert.equal(grade, "PSA 8.5");
});

test("PSA MINT then .5: 9.5 or open, never 9", async () => {
  await halfOrOpen(psa("MINT", ".5"), "PSA 9.5", "PSA 9");
});

test("Beckett MINT then 9 .5: 9.5, never 9", async () => {
  const { grade } = await halfOrOpen(bgs("MINT", "9 .5"), "BGS 9.5", "BGS 9");
  assert.equal(grade, "BGS 9.5");
});

test("PSA GEM MT then .5: 9.5 or open, never 10", async () => {
  await halfOrOpen(psa("GEM MT", ".5"), "PSA 9.5", "PSA 10");
});

test("other ways the half point reads: 8. 5 on its own line, a bare 8 then .5", () => {
  assert.equal(readSlabLabel(psa("NM-MT", "8. 5")).gradeNumber, "8.5");
  assert.equal(readSlabLabel(psa("NM-MT", "8 . 5")).gradeNumber, "8.5");
  assert.equal(readSlabLabel(psa("NM-MT", "8", ".5")).gradeNumber, "8.5");
  assert.equal(readSlabLabel(psa("NM-MT+", ".5")).gradeNumber, "8.5");
  assert.equal(readSlabLabel(psa("NM-MT+", "8 .5")).gradeNumber, "8.5");
  assert.equal(readSlabLabel(bgs("GEM MINT", "9 .5")).gradeNumber, "9.5");
  assert.equal(readSlabLabel(psa("EX-MT", "6,5")).gradeNumber, "6.5");
});

test("pieces that don't join cleanly leave the grade open, never the whole number", () => {
  // The whole number doesn't fit the words.
  assert.equal(readSlabLabel(psa("NM-MT", "9 .5")).gradeNumber, "");
  // Two half-point pieces.
  assert.equal(readSlabLabel(psa("NM-MT", ".5", ".5")).gradeNumber, "");
  // A printed whole grade, and a .5 somewhere else on the label.
  assert.equal(readSlabLabel(["PSA", "NM-MT 8", ...HERBERT, ".5", "52345678"]).gradeNumber, "");
  // Gem words name no single half grade.
  assert.equal(readSlabLabel(psa("GEM MT", ".5")).gradeNumber, "");
});

test("unchanged: whole and half grades printed in one piece", () => {
  const grade = (lines: string[]) => {
    const read = readSlabLabel(lines);
    return `${read.grader} ${read.gradeNumber}`;
  };
  assert.equal(grade(psa("NM-MT 8")), "PSA 8");
  assert.equal(grade(psa("NM-MT 8.5")), "PSA 8.5");
  assert.equal(grade(psa("NM-MT+ 8.5")), "PSA 8.5");
  assert.equal(grade(psa("NM-MT+")), "PSA 8.5");
  assert.equal(grade(psa("MINT 9")), "PSA 9");
  assert.equal(grade(psa("GEM MT 10")), "PSA 10");
  assert.equal(grade(psa("GEM MT", "10")), "PSA 10");
  assert.equal(grade(["BGS", ...HERBERT, "NM-MT", "8.5", "0012345678"]), "BGS 8.5");
  assert.equal(grade(["BGS", ...HERBERT, "MINT 9.5", "0012345678"]), "BGS 9.5");
});

test("only the grade words read, no number and no half-point piece: MINT and GEM MT fill, NM-MT is asked (8.5 or 8)", () => {
  const words = readSlabLabel(psa("NM-MT"));
  assert.equal(words.gradeNumber, "");
  assert.deepEqual(words.gradeChoices, ["8.5", "8"]);
  assert.equal(readSlabLabel(psa("MINT")).gradeNumber, "9");
  assert.equal(readSlabLabel(psa("GEM MT")).gradeNumber, "10");
});

test("unchanged: NM-MT 85 and NM-MT 8. 5 on one line stay open, and so does a slab with no grade", async () => {
  for (const lines of [psa("NM-MT 85"), psa("NM-MT 8. 5"), psa()]) {
    const { open, queries, status } = await scan(lines);
    assert.equal(open, true, lines.join(" / "));
    assert.equal(status, "grade");
    assert.deepEqual(queries, []);
  }
});

test("unchanged: a card number from 1 to 10 on its own line is not the grade", () => {
  const read = readSlabLabel(["PSA", "2023 PANINI PRIZM", "JALEN GREEN", "7", "GEM MT 10", "12345678"]);
  assert.deepEqual([read.gradeNumber, read.cardNumber], ["10", "7"]);
  const half = readSlabLabel(["PSA", "2023 PANINI PRIZM", "JALEN GREEN", "7", "NM-MT", "8 .5", "12345678"]);
  assert.deepEqual([half.gradeNumber, half.cardNumber], ["8.5", "7"]);
  const none = readSlabLabel(["PSA", "2023 PANINI PRIZM", "JALEN GREEN", "7", "12345678"]);
  assert.deepEqual([none.gradeNumber, none.cardNumber], ["", ""]);
});
