import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SCAN_DIRECTORY } from "@/lib/players/scan-directory";
import { SOLD_TITLES_WAIT_MS, matchScan, type MatchScanDeps } from "./match";
import { scanReadFrom } from "./session";

/** The card is named without waiting on sold data. Nothing is fetched. */

const read = scanReadFrom({ lines: ["JAXSON DART", "PRIZM", "GIANTS"], backLines: ["332", "2025 PANINI PRIZM FOOTBALL"], image: null, kind: "card" }, SCAN_DIRECTORY);
const deps = (over: Partial<MatchScanDeps> = {}): MatchScanDeps => ({
  directory: SCAN_DIRECTORY,
  search: async () => [],
  products: async () => [],
  soldTitles: async () => [],
  checklists: async () => [],
  signal: new AbortController().signal,
  ...over,
});
const after = <T,>(ms: number, value: T) => new Promise<T>((resolve) => setTimeout(() => resolve(value), ms));

describe("naming the card", () => {
  it("never hangs on the saved sold titles: a read that never answers costs the wait, and the card is the same", async () => {
    const started = Date.now();
    const slow = await matchScan(read, deps({ soldTitles: () => new Promise(() => {}) }));
    assert.ok(Date.now() - started < SOLD_TITLES_WAIT_MS + 600, `${Date.now() - started} ms`);
    assert.deepEqual(slow, await matchScan(read, deps({ soldTitles: async () => null })));
    assert.equal(slow?.matches[0]?.playerName, "Jaxson Dart");
  });

  it("asks for the titles, the lists and the catalog together, not one after another", async () => {
    const started = Date.now();
    await matchScan(read, deps({ search: () => after(150, []), soldTitles: () => after(300, []), products: () => after(300, []), checklists: () => after(300, []) }));
    // One after another is 1,050 ms or more.
    assert.ok(Date.now() - started < 800, `${Date.now() - started} ms`);
  });

  it("titles that answer in time still count, and a retake still stops it", async () => {
    let asked = 0;
    await matchScan(read, deps({ soldTitles: async () => ((asked += 1), []) }));
    assert.equal(asked, 1);
    const stop = new AbortController();
    const result = matchScan(read, deps({ signal: stop.signal, search: async () => (stop.abort(), []) }));
    assert.equal(await result, null);
  });
});
