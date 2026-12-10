import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loadChecklistsFor } from "@/lib/cards/checklist-load";
import { loadProductData } from "@/lib/cards/product-data";
import { SCAN_DIRECTORY } from "@/lib/players/scan-directory";
import { rankScanMatches, scanChecklistKey, type ScanMatch } from "./match";
import { readRawCardText } from "./raw-text";
import { titleParallel } from "./scan-sales";
import { scanReadFrom } from "./session";

/**
 * A player's name is never the card's version: the Green in JALEN GREEN is his surname, not the
 * Green parallel. A color still counts when the card prints it apart from the name (a line of its
 * own, again outside the name, or with its finish: GREEN PRIZM). With the name its only source,
 * the version is as it would be with no color read: asked, never Base on that alone.
 */

async function top(front: string[], options: { kind?: "card" | "slab"; back?: string[] | null } = {}): Promise<ScanMatch | undefined> {
  const read = scanReadFrom({ lines: front, backLines: options.back ?? null, kind: options.kind ?? "card", image: null }, SCAN_DIRECTORY);
  const key = scanChecklistKey(read, SCAN_DIRECTORY);
  const checklists = key ? await loadChecklistsFor(key) : [];
  return rankScanMatches(read, [], { directory: SCAN_DIRECTORY, products: await loadProductData(), soldTitles: [], checklists }).matches[0];
}

const words = (lines: string[], side?: "front" | "back") => readRawCardText(lines, SCAN_DIRECTORY, side ? { side } : {}).parallelWords;

const PRIZM = "2023-24 PANINI PRIZM";

describe("a player's name is never the card's version", () => {
  it("2023-24 Panini Prizm Jalen Green #123: not Green, and not Base either. Asked, as with no color read", async () => {
    const match = await top([PRIZM, "JALEN GREEN", "#123"]);
    assert.equal(match?.playerName, "Jalen Green");
    assert.equal(match?.parallel, "");
    assert.equal(match?.sureness.parallel, "unsure");
    // The same list any 2023-24 Prizm card with no color read gets.
    const plain = await top([PRIZM, "ALPEREN SENGUN", "#98"]);
    assert.deepEqual(match?.parallelOptions.map((option) => option.name), plain?.parallelOptions.map((option) => option.name));
    assert.equal(match?.parallelOptions[0]?.name, "Base");
  });

  it("the name on the front and again on the back: still no color", async () => {
    const match = await top(["JALEN GREEN", "ROCKETS"], { back: ["#123", "JALEN GREEN", "HOUSTON ROCKETS", "2023-24 PANINI - PRIZM BASKETBALL"] });
    assert.equal(match?.playerName, "Jalen Green");
    assert.equal(match?.parallel, "");
  });

  it("a nameplate split over two lines (JALEN, then GREEN) is still his name", () => {
    assert.deepEqual(words(["JALEN", "GREEN", "ROCKETS"], "front"), []);
  });

  it("GREEN also printed on its own line: Green", async () => {
    const match = await top([PRIZM, "JALEN GREEN", "#123", "GREEN"]);
    assert.equal(match?.parallel, "Green");
  });

  it("GREEN printed again outside the name, or with its finish: Green", () => {
    assert.deepEqual(words(["JALEN GREEN", "GREEN PRIZM"], "front"), ["GREEN"]);
    assert.deepEqual(words(["JALEN GREEN GREEN"], "front"), ["GREEN"]);
    assert.deepEqual(words(["JALEN GREEN", "PRIZM GREEN 2023-24"], "front"), ["GREEN"]);
  });

  it("another player on the same set with GREEN PRIZM printed: Green", async () => {
    const match = await top([PRIZM, "ALPEREN SENGUN", "#98", "GREEN PRIZM"]);
    assert.equal(match?.playerName, "Alperen Sengun");
    assert.equal(match?.parallel, "Green");
  });

  it("Jaylen Brown, Draymond Green, Josh Green: no version taken from the name", async () => {
    for (const [name, number] of [["JAYLEN BROWN", "#51"], ["DRAYMOND GREEN", "#70"], ["JOSH GREEN", "#150"]] as const) {
      const match = await top([PRIZM, name, number]);
      assert.ok(match, name);
      assert.equal(match.parallel, "", name);
      assert.deepEqual(words([name], "front"), [], name);
    }
  });

  it("a numbered card: his name never picks among the versions at that run", async () => {
    const match = await top([PRIZM, "JALEN GREEN", "#123", "12/99"]);
    assert.equal(match?.serialRun, 99);
    assert.equal(match?.parallel, "");
  });

  it("a sold title: his name is not the sale's version, a color printed after it is", () => {
    assert.equal(titleParallel("2023-24 Panini Prizm Jalen Green #123 Houston Rockets", SCAN_DIRECTORY, "Panini Prizm"), "Base");
    assert.equal(titleParallel("2023-24 Panini Prizm Jalen Green #123 Green Prizm", SCAN_DIRECTORY, "Panini Prizm"), "Green");
    assert.equal(titleParallel("2023-24 Panini Prizm Jalen Green Silver Prizm #123", SCAN_DIRECTORY, "Panini Prizm"), "Silver");
    assert.equal(titleParallel("2023-24 Panini Prizm Alperen Sengun #98 Green Prizm", SCAN_DIRECTORY, "Panini Prizm"), "Green");
  });

  it("slabs read their label as before", async () => {
    const bare = await top(["PSA", "2023 PANINI PRIZM", "JALEN GREEN", "#123", "GEM MT 10", "12345678"], { kind: "slab" });
    assert.equal(bare?.parallel, "");
    assert.deepEqual(bare?.parallelOptions.slice(0, 4).map((option) => option.name), ["Base", "Glitter", "Hyper", "Ice"]);
    const green = await top(["PSA", "2023 PANINI PRIZM", "JALEN GREEN", "#123", "GREEN", "GEM MT 10", "12345678"], { kind: "slab" });
    assert.equal(green?.parallel, "");
    assert.deepEqual(green?.parallelOptions.slice(0, 4).map((option) => option.name), ["Green", "Choice Blue Yellow and Green", "Green Ice", "Green Pulsar"]);
  });
});
