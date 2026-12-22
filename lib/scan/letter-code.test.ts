import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loadChecklistsFor } from "@/lib/cards/checklist-load";
import { INDEXED_DIRECTORY } from "@/lib/players/directory";
import { rankScanMatches, scanChecklistKey } from "./match";
import { scanReadFrom } from "./session";

/** A signed card's letter code (CPA-KG) is checked against its set's real checklist, not taken on the player's initials alone. */

async function numberFor(player: string, code: string, line: string, drop = ""): Promise<string> {
  const read = scanReadFrom({ lines: [player], backLines: [code, player, "AUTOGRAPH CARD", line], image: null, kind: "card" }, INDEXED_DIRECTORY);
  const key = scanChecklistKey(read, INDEXED_DIRECTORY);
  const loaded = key ? await loadChecklistsFor(key) : [];
  assert.ok(loaded.length > 0, `a checklist loads for ${line}`);
  const checklists = loaded.map((product) => ({ ...product, sections: product.sections.map((section) => ({ ...section, cards: section.cards.filter(([number]) => number !== drop) })) }));
  const [top] = rankScanMatches(read, [], { directory: INDEXED_DIRECTORY, products: null, soldTitles: [], checklists }).matches;
  return top?.cardNumber ?? "";
}

const CHROME = "2025 BOWMAN CHROME BASEBALL";

describe("a letter code against its checklist", () => {
  it("his listed code is the card #", async () => {
    assert.equal(await numberFor("KONNOR GRIFFIN", "PCS-KG", CHROME), "PCS-KG");
    assert.equal(await numberFor("KONNOR GRIFFIN", "BAA-KG", CHROME), "BAA-KG");
  });

  it("a misread prefix stays open, though it ends in his initials", async () => {
    for (const code of ["PCF-KG", "BXA-KG", "CPF-KG"]) assert.equal(await numberFor("KONNOR GRIFFIN", code, CHROME), "", code);
  });

  it("someone else's code stays open", async () => {
    assert.equal(await numberFor("KONNOR GRIFFIN", "CPA-JS", CHROME), "");
  });

  it("a card our list is missing keeps its code when the set uses that prefix", async () => {
    assert.equal(await numberFor("KONNOR GRIFFIN", "PCS-KG", CHROME, "PCS-KG"), "PCS-KG");
  });

  it("a player our roster doesn't have: a prefix the set never uses stays open", async () => {
    assert.equal(await numberFor("ZEBULON VANDERSLOOT", "CPF-ZV", CHROME), "");
  });
});
