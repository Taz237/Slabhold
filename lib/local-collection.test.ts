import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, describe, it } from "node:test";
import { localCollection } from "@/lib/local-collection";
import { loadCollection, STORAGE_KEY } from "@/lib/storage";

const read = (path: string) => readFileSync(path, "utf8");

function browser(stored: Record<string, string> = {}) {
  const kept = new Map(Object.entries(stored));
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: { localStorage: { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value) } },
  });
  return kept;
}

describe("sample cards", () => {
  afterEach(() => {
    delete (globalThis as { window?: unknown }).window;
  });

  it("fill an app with no database, once, and are kept for next time", async () => {
    const kept = browser();
    const cards = await localCollection();
    assert.ok(cards.length > 0);
    assert.equal(JSON.parse(kept.get(STORAGE_KEY)!).length, cards.length);
  });
  it("never replace cards already saved there, even none", async () => {
    browser({ [STORAGE_KEY]: "[]" });
    assert.deepEqual(await localCollection(), []);
  });
  it("aren't what an unreadable or empty store reads as", () => {
    browser();
    assert.equal(loadCollection(), null);
    browser({ [STORAGE_KEY]: "{not json" });
    assert.equal(loadCollection(), null);
  });
  it("only ever load in local mode, and never ship with every page", () => {
    const provider = read("components/collection-provider.tsx");
    assert.doesNotMatch(provider, /loadCollection\(/);
    assert.equal(provider.match(/localCollection\(\)/g)?.length, 2);
    // Samples that fail to load leave an empty collection, never an endless skeleton.
    assert.match(provider, /localCollection\(\)\.then\(show, \(\) => show\(\[\]\)\)/);
    assert.match(provider, /mode !== "local"/);
    assert.doesNotMatch(read("lib/storage.ts"), /seed/i);
    assert.match(read("lib/local-collection.ts"), /await import\("\.\/seed"\)/);
  });
});
