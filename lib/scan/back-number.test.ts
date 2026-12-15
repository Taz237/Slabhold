import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loadChecklistsFor } from "@/lib/cards/checklist-load";
import { checklistProductFrom } from "@/lib/cards/checklist-import";
import type { ChecklistProduct } from "@/lib/cards/checklists";
import { SCAN_DIRECTORY } from "@/lib/players/scan-directory";
import { rankScanMatches, scanChecklistKey, type ScanMatch } from "./match";
import { namesNearlyAgree, teamsAgree } from "./player-lookup";
import { scanReadFrom } from "./session";

/**
 * The back's number, and a shaky name. The back was already scanned: when the front's # is empty
 * or isn't the player's, a bare number on the back is the card # once the checklist agrees. With
 * the year, set and # known and the name shaky, the player is the checklist's, only when every
 * section puts one player there and the printed name is a near read of that player. Anything
 * else stays open. Uses the store's 2025 Panini Prizm Football (Jaxson Dart: Base #332, Emergent
 * #6; #6 is nineteen players across sections).
 */

const PRODUCT = "2025 PANINI - PRIZM FOOTBALL";
const LEGAL = "© 2025 Panini America, Inc.";

async function top(front: string[], back: string[], own?: ChecklistProduct[]): Promise<ScanMatch | undefined> {
  const read = scanReadFrom({ lines: front, backLines: back, image: null, kind: "card" }, SCAN_DIRECTORY);
  const key = scanChecklistKey(read, SCAN_DIRECTORY);
  const checklists = own ?? (key ? await loadChecklistsFor(key) : []);
  return rankScanMatches(read, [], { directory: SCAN_DIRECTORY, products: null, soldTitles: [], checklists }).matches[0];
}

describe("the back's number is used when the front's is empty or not his", () => {
  it("the front read #12 (not his), the back prints a bare 332 (his): #332", async () => {
    const match = (await top(["JAXSON DART", "GIANTS", "#12"], [PRODUCT, "332", LEGAL]))!;
    assert.equal(match.playerName, "Jaxson Dart");
    assert.equal(match.cardNumber, "332");
  });

  it("the front's # is his on the checklist too (#6, his Emergent): it is kept, never swapped", async () => {
    assert.equal((await top(["JAXSON DART", "GIANTS", "#6"], [PRODUCT, "332", LEGAL]))?.cardNumber, "6");
  });

  // Fix 14: #12 in 2025 Prizm is DK Metcalf's, never Jaxson Dart's, so it is no longer kept.
  it("NO. 12 is another player's card on this checklist: dropped, and the bare 332 that is his is used (likely)", async () => {
    const match = (await top(["JAXSON DART", "GIANTS"], [PRODUCT, "NO. 12", "332", LEGAL]))!;
    assert.equal(match.cardNumber, "332");
    assert.equal(match.sureness.number, "likely");
  });

  it("the front read #12 (someone else's) and the back's bare number isn't his either: the # is open and his cards are offered, nothing invented", async () => {
    const match = (await top(["JAXSON DART", "GIANTS", "#12"], [PRODUCT, "101", LEGAL]))!;
    assert.equal(match.cardNumber, "");
    assert.ok((match.cardChoices ?? []).some((choice) => choice.cardNumber === "332"));
  });
});

describe("a shaky name, with the year, set and # known", () => {
  it("JAXON DAAT at NO. 332: every section puts Jaxson Dart there, and the name is a near read of his", async () => {
    const match = (await top(["JAXON DAAT", "GIANTS"], [PRODUCT, "NO. 332", LEGAL]))!;
    assert.equal(match.playerName, "Jaxson Dart");
    assert.equal(match.cardNumber, "332");
  });

  it("the same shaky name and a bare 332 on the back: the # and the player", async () => {
    const match = (await top(["JAXON DAAT", "GIANTS"], [PRODUCT, "332", LEGAL]))!;
    assert.equal(match.playerName, "Jaxson Dart");
    assert.equal(match.cardNumber, "332");
  });

  it("a stat table around the 332: still only his base card's number", async () => {
    const match = (await top(["JAXON DAAT", "GIANTS"], [PRODUCT, "332", "12", "2805", "24", "9", LEGAL]))!;
    assert.equal(match.playerName, "Jaxson Dart");
    assert.equal(match.cardNumber, "332");
  });

  it("sections disagree (#6 is nineteen players): a shaky name is never matched loosely, the player stays open", async () => {
    const match = (await top(["BROK BOWRS", "RAIDERS"], [PRODUCT, "NO. 6", LEGAL]))!;
    assert.equal(match.playerName, "");
    assert.equal(match.cardNumber, "6");
  });

  it("a name that is someone else's at NO. 332: never swapped for Jaxson Dart", async () => {
    const match = (await top(["MARCUS WHITFIELD", "GIANTS"], [PRODUCT, "NO. 332", LEGAL]))!;
    assert.notEqual(match.playerName, "Jaxson Dart");
  });

  const ROOKIES = checklistProductFrom(
    { sport: "Football", yearLabel: "2025", product: "Panini Prizm", source: "test fixture", read: "2026-11-29" },
    [
      { name: "Base", cards: [{ number: "401", player: "Tobias Okonkwo-Reyes", team: "Denver Broncos" }, { number: "402", player: "Marek Dvorsky", team: "Denver Broncos" }] },
      { name: "Rookie Signatures", cards: [{ number: "402", player: "Anselm Kirkby", team: "Chicago Bears" }] },
    ],
  );

  it("a player our list doesn't have, read two letters off: named as the checklist spells him", async () => {
    const match = (await top(["TOBIAS OKONKWO-REYEZ", "BRONCOS"], [PRODUCT, "NO. 401", LEGAL], [ROOKIES]))!;
    assert.equal(match.playerName, "Tobias Okonkwo-Reyes");
  });

  it("two letters off where two sections disagree (#402): open", async () => {
    const match = (await top(["MARIK DVORSKI", "BRONCOS"], [PRODUCT, "NO. 402", LEGAL], [ROOKIES]))!;
    assert.equal(match.playerName, "");
  });
});

describe("no name read: a bare back number needs the checklist's player to be on the card's team", () => {
  it("NEW YORK GIANTS and a bare 332: #332, Jaxson Dart", async () => {
    const match = (await top(["NEW YORK GIANTS"], [PRODUCT, "332", "NEW YORK GIANTS", LEGAL]))!;
    assert.equal(match.cardNumber, "332");
    assert.equal(match.playerName, "Jaxson Dart");
  });

  it("another team's card with a bare 332: nothing is named", async () => {
    const match = await top(["DALLAS COWBOYS"], [PRODUCT, "332", "DALLAS COWBOYS", LEGAL]);
    assert.equal(match?.cardNumber ?? "", "");
    assert.equal(match?.playerName ?? "", "");
  });

  it("no team and no name: the checklist isn't even loaded", () => {
    const read = scanReadFrom({ lines: ["RC"], backLines: [PRODUCT, "332", LEGAL], image: null, kind: "card" }, SCAN_DIRECTORY);
    assert.equal(scanChecklistKey(read, SCAN_DIRECTORY), null);
  });

  it("a stat table and a team alone: never from the team", async () => {
    const match = await top(["NEW YORK GIANTS"], [PRODUCT, "332", "12", "2805", "24", "9", "NEW YORK GIANTS", LEGAL]);
    assert.equal(match?.cardNumber ?? "", "");
  });
});

describe("namesNearlyAgree and teamsAgree", () => {
  it("near reads of one name agree", () => {
    assert.ok(namesNearlyAgree("JAXON DAAT", "Jaxson Dart"));
    assert.ok(namesNearlyAgree("SMYTH-NJIGBA", "Jaxon Smith-Njigba"));
    assert.ok(namesNearlyAgree("J. JEFERSON", "Justin Jefferson"));
    assert.ok(namesNearlyAgree("CJ STROUD", "C.J. Stroud"));
  });

  it("another player never does", () => {
    assert.ok(!namesNearlyAgree("MARCUS WHITFIELD", "Jaxson Dart"));
    assert.ok(!namesNearlyAgree("JOSH ALLEN", "Josh Jacobs"));
    assert.ok(!namesNearlyAgree("DART", "Jaxson Dart"), "a four-letter surname alone is too little");
    assert.ok(!namesNearlyAgree("JALEN WILLIAMS", "Jaylen Waddle"));
    assert.ok(!namesNearlyAgree("", "Jaxson Dart"));
  });

  it("a team agrees by its full name or its nickname", () => {
    assert.ok(teamsAgree("New York Giants", "New York Giants"));
    assert.ok(teamsAgree("GIANTS", "New York Giants"));
    assert.ok(!teamsAgree("New York Jets", "New York Giants"));
    assert.ok(!teamsAgree("", "New York Giants"));
  });
});
