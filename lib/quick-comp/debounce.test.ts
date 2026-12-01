import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CatalogCard } from "@/lib/card-catalog";
import { createLookupGate, identityFromCatalog, type QuickCompOutcome } from "./client";
import type { QuickCompIdentity } from "./identity";

const wemby: CatalogCard = {
  id: "fixture-wemby",
  playerName: "Victor Wembanyama",
  yearLabel: "2023-24",
  setBrand: "Panini Prizm",
  cardNumber: "136",
  sport: "Basketball",
  parallel: "Base",
};

describe("sold-price lookups", () => {
  it("a pick makes exactly one lookup, and a double tap still makes one", async () => {
    let lookups = 0;
    let release: (value: QuickCompOutcome) => void = () => {};
    const gate = createLookupGate(
      () =>
        new Promise<QuickCompOutcome>((resolve) => {
          lookups++;
          release = resolve;
        }),
    );
    const identity = identityFromCatalog(wemby, "PSA 10") as QuickCompIdentity;
    const first = gate.lookup(identity);
    const second = gate.lookup({ ...identity });
    assert.equal(lookups, 1);
    assert.equal(first, second);
    release({ status: "error" });
    await first;
    assert.equal(gate.pending(identity), false);
    // A new grade is its own lookup.
    void gate.lookup({ ...identity, grade: "PSA 9" });
    assert.equal(lookups, 2);
  });
});
