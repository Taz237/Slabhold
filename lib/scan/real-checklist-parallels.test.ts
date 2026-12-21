import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loadChecklistsFor } from "@/lib/cards/checklist-load";
import { loadProductData, parallelsIn } from "@/lib/cards/product-data";
import { SCAN_DIRECTORY } from "@/lib/players/scan-directory";
import { rankScanMatches, type ScanMatch } from "./match";
import { scanReadFrom } from "./session";

/**
 * Slab labels against the store's own checklists and parallel lists. Made-up certs.
 * "Red Ice" is the 2022-23 Panini Prizm parallel. "Autograph - Blue" is the 2009-10
 * Upper Deck Draft Edition parallel. The set names are the real product names.
 */

async function scan(lines: string[], sport: string, setBrand: string): Promise<ScanMatch> {
  const read = scanReadFrom({ lines, backLines: null, image: null, kind: "slab" }, SCAN_DIRECTORY);
  const yearLabel = read.kind === "slab" ? read.label.yearLabel : "";
  const readSet = read.kind === "slab" ? read.label.setName || setBrand : setBrand;
  const [products, checklists] = await Promise.all([
    loadProductData(),
    loadChecklistsFor({ years: [yearLabel], setBrand: readSet, sport }),
  ]);
  const top = rankScanMatches(read, [], { directory: SCAN_DIRECTORY, products, soldTitles: [], checklists }).matches[0];
  assert.ok(top, lines.join(" | "));
  return top;
}

describe("real checklist parallels", () => {
  it("Jabari Smith Jr. 2022-23 Panini Prizm Red Ice resolves to Red Ice", async () => {
    const top = await scan(
      ["PSA", "2022 PANINI PRIZM", "#228", "JABARI SMITH JR.", "Red Ice", "MINT 9", "12345678"],
      "Basketball",
      "Panini Prizm",
    );
    assert.equal(top.playerName, "Jabari Smith Jr.");
    assert.equal(top.yearLabel, "2022-23");
    assert.equal(top.setBrand, "Panini Prizm");
    assert.equal(top.cardNumber, "228");
    assert.equal(top.parallel, "Red Ice");
    assert.equal(top.sureness.parallel, "sure");
    assert.equal(top.serialRun, null);
    const files = await loadChecklistsFor({ years: ["2022-23"], setBrand: "Panini Prizm", sport: "Basketball" });
    const base = files[0]?.sections.find((section) => section.name === "Base");
    assert.deepEqual(base?.versions?.find((version) => version[0] === "Red Ice"), ["Red Ice", null]);
    const variation = files[0]?.sections.find((section) => section.name === "Rookie Variation Fast Break");
    assert.equal(variation?.versions, undefined);
    assert.ok(variation?.cards.some((card) => card[0] === "228" && card[1] === "Jabari Smith Jr."));
    const listed = parallelsIn(await loadProductData(), "Basketball", "2022-23", "Panini Prizm");
    assert.deepEqual(
      listed.find((row) => row.name === "Red Ice"),
      { name: "Red Ice", serialRun: null },
    );
  });

  it("James Harden 2009-10 Upper Deck Draft Edition Blue auto #40", async () => {
    const lines = ["PSA", "2009-10 UPPER DECK DRAFT EDITION", "#40", "JAMES HARDEN", "Autograph - Blue", "MINT 9", "22334455"];
    const read = scanReadFrom({ lines, backLines: null, image: null, kind: "slab" }, SCAN_DIRECTORY);
    assert.equal(read.kind, "slab");
    if (read.kind !== "slab") return;
    // The label's set is read as Upper Deck. "DRAFT EDITION" is left on the variety line.
    assert.equal(read.label.setName, "Upper Deck");
    assert.match(read.label.varietyText, /DRAFT EDITION/);
    assert.match(read.label.varietyText, /Autograph - Blue/);

    const draft = await loadChecklistsFor({ years: ["2009-10"], setBrand: "Upper Deck Draft Edition", sport: "Basketball" });
    const asRead = await loadChecklistsFor({ years: [read.label.yearLabel], setBrand: read.label.setName, sport: "Basketball" });
    const products = await loadProductData();
    const top = rankScanMatches(read, [], {
      directory: SCAN_DIRECTORY,
      products,
      soldTitles: [],
      checklists: asRead,
    }).matches[0];
    assert.ok(top);
    assert.equal(top.playerName, "James Harden");
    assert.equal(top.yearLabel, "2009-10");
    assert.equal(top.cardNumber, "40");
    assert.equal(top.setBrand, "Upper Deck");
    assert.equal(top.isAuto, true);
    // Wanted: set "Upper Deck Draft Edition", parallel "Blue", sure.
    // The label is read as set "Upper Deck". On this branch "DRAFT EDITION" stays in the variety,
    // so the choice is "Draft Edition Blue". Once the slab-label reader keeps only the words after
    // "Autograph -", the choice is "Blue". Either way the version stays open. It is never named,
    // and never a different color. No allowed source lists the cards, so neither checklist loads.
    assert.equal(top.parallel, "");
    assert.equal(top.sureness.parallel, "unsure");
    const offered = top.parallelOptions[0]?.name;
    assert.ok(offered === "Blue" || offered === "Draft Edition Blue", `offered ${offered ?? "(none)"}`);
    assert.equal(draft.length, 0);
    assert.equal(asRead.length, 0);
  });
});
