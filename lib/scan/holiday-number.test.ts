import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loadChecklistsFor } from "@/lib/cards/checklist-load";
import type { ChecklistProduct } from "@/lib/cards/checklists";
import { SCAN_DIRECTORY } from "@/lib/players/scan-directory";
import { pictureAnswerFromCardSight } from "./cardsight";
import { closestMatch } from "./closest";
import { matchLine } from "./confirm";
import { decideHolidayNumber } from "./holiday-number";
import { rankScanMatches } from "./match";
import type { NamedCard } from "./named-card";
import { pictureStepFrom } from "./picture-step";
import { readRawCardText } from "./raw-text";
import { scanReadFrom, type ScanCapture } from "./session";

/**
 * Topps Holiday prints two cards at the same digits: paper H48 and chrome HC48.
 * A recognised answer that says H48 is the paper card only when the card shows
 * nothing chrome. These fixtures are local: no CardSight call, no network.
 */

const stepDeps = {
  directory: SCAN_DIRECTORY,
  checklists: (card: NamedCard) => loadChecklistsFor({ years: [card.yearLabel], setBrand: card.setBrand, ...(card.sport ? { sport: card.sport } : {}) }),
};

function cardSight(card: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  return { success: true, requestId: "req-test", detections: [{ confidence: "High", card, ...extra }], detectedCount: 1, identifiedCount: 1 };
}

const SCHWARBER = {
  id: "c-h48",
  year: "2026",
  manufacturer: "Topps",
  releaseName: "Topps Holiday Baseball",
  setName: "Base",
  name: "Kyle Schwarber",
  number: "H48",
};

async function holidayLists(): Promise<ChecklistProduct[]> {
  return loadChecklistsFor({ years: ["2026"], setBrand: "Topps Holiday", sport: "Baseball" });
}

const told = (cardNumber: string, setBrand = "Topps Holiday"): NamedCard => ({
  playerName: "Kyle Schwarber",
  sport: "Baseball",
  yearLabel: "2026",
  setBrand,
  setKnown: true,
  cardNumber,
});

describe("Topps Holiday H# and HC#", () => {
  it("reads a chrome, refractor or /50 signal on H48 as the chrome card HC48", async () => {
    const lists = await holidayLists();
    for (const signals of [
      { setText: "Topps Holiday Chrome", parallels: [] as string[], serialRun: null },
      { setText: "Topps Holiday", parallels: ["Gold Refractor"], serialRun: null },
      { setText: "Topps Holiday", parallels: ["Refractor"], serialRun: null },
      { setText: "Topps Holiday", parallels: ["Gold"], serialRun: null },
      { setText: "Topps Holiday", parallels: [] as string[], serialRun: 50 },
    ]) {
      const decision = decideHolidayNumber(told("H48"), signals, lists);
      assert.equal(decision.kind, "chrome", JSON.stringify(signals));
      if (decision.kind === "chrome") assert.equal(decision.cardNumber, "HC48");
    }

    const fromSet = await pictureStepFrom(pictureAnswerFromCardSight(cardSight({ ...SCHWARBER, releaseName: "Topps Holiday Chrome Baseball" })), stepDeps);
    assert.equal(fromSet.use?.cardNumber, "HC48");
    assert.equal(fromSet.use?.setBrand, "Topps Holiday");
    assert.deepEqual(fromSet.choices, []);

    const fromRefractor = await pictureStepFrom(
      pictureAnswerFromCardSight(cardSight({ ...SCHWARBER, parallelSuggestions: [{ id: "p-1", name: "Gold Refractor" }] })),
      stepDeps,
    );
    assert.equal(fromRefractor.use?.cardNumber, "HC48");
    assert.deepEqual(fromRefractor.choices, []);

    const fromSerial = await pictureStepFrom(pictureAnswerFromCardSight(cardSight(SCHWARBER)), { ...stepDeps, lines: ["KYLE SCHWARBER", "12/50"] });
    assert.equal(fromSerial.use?.cardNumber, "HC48");
    assert.deepEqual(fromSerial.choices, []);
  });

  it("offers both numbers and picks neither when the signals don't say which", async () => {
    const lists = await holidayLists();
    const decision = decideHolidayNumber(told("H48"), { setText: "Topps Holiday", parallels: ["Variation"], serialRun: null }, lists);
    assert.equal(decision.kind, "both");
    if (decision.kind === "both") assert.deepEqual([decision.base, decision.chrome], ["H48", "HC48"]);

    const step = await pictureStepFrom(
      pictureAnswerFromCardSight(cardSight({ ...SCHWARBER, parallelSuggestions: [{ id: "p-1", name: "Variation" }] })),
      stepDeps,
    );
    assert.equal(step.use, null);
    assert.deepEqual(
      step.choices.map((card) => card.cardNumber),
      ["H48", "HC48"],
    );
    assert.deepEqual(step.choices.map((card) => matchLine(closestMatch(card))), ["2026 Topps Holiday #H48", "2026 Topps Holiday Chrome #HC48"]);

    // A run the checklist gives to both the paper card and the chrome card settles neither.
    const shared: ChecklistProduct = {
      sport: "Baseball",
      yearLabel: "2026",
      product: "Topps Holiday",
      source: "fixture",
      read: "2026-12-16",
      teams: ["Philadelphia Phillies"],
      sections: [
        { name: "Base", cards: [["H48", "Kyle Schwarber", 0]], versions: [["Gold Metallic", 50]] },
        { name: "Base Cards Chrome Variation", cards: [["HC48", "Kyle Schwarber", 0]], versions: [["Gold Refractor", 50]] },
      ],
    };
    const either = decideHolidayNumber(told("H48"), { setText: "Topps Holiday", parallels: [], serialRun: 50 }, [shared]);
    assert.equal(either.kind, "both");
  });

  it("keeps the paper card when nothing says chrome", async () => {
    const lists = await holidayLists();
    const decision = decideHolidayNumber(told("H48"), { setText: "Topps Holiday", parallels: [], serialRun: null }, lists);
    assert.equal(decision.kind, "leave");

    const step = await pictureStepFrom(pictureAnswerFromCardSight(cardSight(SCHWARBER)), stepDeps);
    assert.equal(step.use?.cardNumber, "H48");
    assert.equal(step.use?.playerName, "Kyle Schwarber");
    assert.equal(step.use?.setBrand, "Topps Holiday");
    assert.deepEqual(step.choices, []);

    // A hint that only says the paper card is still the paper card.
    const baseHint = await pictureStepFrom(
      pictureAnswerFromCardSight(cardSight({ ...SCHWARBER, parallelSuggestions: [{ id: "p-1", name: "Base" }] })),
      stepDeps,
    );
    assert.equal(baseHint.use?.cardNumber, "H48");
    assert.deepEqual(baseHint.choices, []);

    const plain: ScanCapture = {
      lines: ["KYLE SCHWARBER", "PHILADELPHIA PHILLIES"],
      backLines: ["2026 TOPPS HOLIDAY BASEBALL", "#H48", "KYLE SCHWARBER", "© 2026 THE TOPPS COMPANY, INC."],
      image: null,
      kind: "card",
    };
    const read = scanReadFrom(plain, SCAN_DIRECTORY);
    const top = rankScanMatches(read, [], { directory: SCAN_DIRECTORY, products: [], soldTitles: [], checklists: await holidayLists() }).matches[0];
    assert.equal(top?.cardNumber, "H48");
    assert.equal(top?.setBrand, "Topps Holiday");
  });

  it("leaves a letter-prefixed number on any other set alone", async () => {
    const other: ChecklistProduct = {
      sport: "Basketball",
      yearLabel: "2026-27",
      product: "Topps",
      source: "fixture",
      read: "2026-12-16",
      teams: [],
      sections: [
        { name: "Rookie Code", cards: [["RC-3", "Cameron Boozer", -1]] },
        { name: "Rookie Code Chrome", cards: [["RCC-3", "Cameron Boozer", -1]] },
      ],
    };
    const decision = decideHolidayNumber(
      { playerName: "Cameron Boozer", sport: "Basketball", yearLabel: "2026-27", setBrand: "Topps", setKnown: true, cardNumber: "RC-3" },
      { setText: "Topps Chrome", parallels: ["Gold Refractor"], serialRun: 50 },
      [other],
    );
    assert.equal(decision.kind, "leave");

    const step = await pictureStepFrom(
      pictureAnswerFromCardSight(
        cardSight({
          year: "2026",
          manufacturer: "Topps",
          releaseName: "Topps Basketball",
          name: "Cameron Boozer",
          number: "RC-3",
          parallelSuggestions: [{ id: "p-1", name: "Gold Refractor" }],
        }),
      ),
      { ...stepDeps, checklists: async () => [other], lines: ["12/50", "GOLD REFRACTOR"] },
    );
    assert.equal(step.use?.cardNumber, "RC-3");
    assert.deepEqual(step.choices, []);
  });

  it("does not invent an HC number a year's checklist doesn't have", async () => {
    const lists = await loadChecklistsFor({ years: ["2023"], setBrand: "Topps Holiday", sport: "Baseball" });
    const decision = decideHolidayNumber(
      { playerName: "Matt Mervis", sport: "Baseball", yearLabel: "2023", setBrand: "Topps Holiday", setKnown: true, cardNumber: "H48" },
      { setText: "Topps Holiday Chrome", parallels: ["Gold Refractor"], serialRun: 50 },
      lists,
    );
    assert.equal(decision.kind, "leave");
  });

  it("a text read of Holiday H48 with a refractor and /50 lands on HC48", async () => {
    const capture: ScanCapture = {
      lines: ["KYLE SCHWARBER", "PHILADELPHIA PHILLIES", "GOLD REFRACTOR", "12/50"],
      backLines: ["2026 TOPPS HOLIDAY BASEBALL", "#H48", "KYLE SCHWARBER", "© 2026 THE TOPPS COMPANY, INC."],
      image: null,
      kind: "card",
    };
    const read = scanReadFrom(capture, SCAN_DIRECTORY);
    const checklists = await holidayLists();
    const top = rankScanMatches(read, [], { directory: SCAN_DIRECTORY, products: [], soldTitles: [], checklists }).matches[0];
    assert.equal(top?.playerName, "Kyle Schwarber");
    assert.equal(top?.setBrand, "Topps Holiday");
    assert.equal(top?.cardNumber, "HC48");
    // The back really does print H48. The reader keeps that; the pick is what changes.
    assert.equal(readRawCardText(capture.backLines ?? [], SCAN_DIRECTORY, { side: "back" }).cardNumber, "H48");
  });
});
