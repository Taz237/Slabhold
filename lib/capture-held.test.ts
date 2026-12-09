import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { saveScanMiss, saveScanMissFinish, scanMissHeld, takeScanMiss, takeScanMissFinish } from "./capture";

function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key) => map.get(key) ?? null,
    key: (index) => [...map.keys()][index] ?? null,
    removeItem: (key) => void map.delete(key),
    setItem: (key, value) => void map.set(key, value),
  };
}

describe("scanMissHeld", () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  beforeEach(() => {
    Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: memoryStorage() });
  });
  afterEach(() => {
    if (original) Object.defineProperty(globalThis, "sessionStorage", original);
    else delete (globalThis as { sessionStorage?: Storage }).sessionStorage;
  });

  it("is false with nothing held", () => {
    assert.equal(scanMissHeld(), false);
  });

  it("sees a held read key without taking it", () => {
    saveScanMiss("key-1");
    assert.equal(scanMissHeld(), true);
    assert.equal(scanMissHeld(), true);
    assert.equal(takeScanMiss(), "key-1");
    assert.equal(scanMissHeld(), false);
  });

  it("sees a held finish without taking it", () => {
    saveScanMissFinish("{}");
    assert.equal(scanMissHeld(), true);
    assert.equal(takeScanMissFinish(), "{}");
    assert.equal(scanMissHeld(), false);
  });

  it("is false when storage is blocked", () => {
    Object.defineProperty(globalThis, "sessionStorage", {
      configurable: true,
      get() {
        throw new Error("blocked");
      },
    });
    assert.equal(scanMissHeld(), false);
  });
});
