import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { compPricedAsValue, holdCardValue, scanSure, scanSureHowFrom, type ScanSureCard } from "./scan-sure";

/**
 * How sure the scan result is, in plain words. Fixtures only: no picture match, no sold lookup.
 */

const AGREED: ScanSureCard = {
  playerName: "Joel Embiid",
  yearLabel: "2019-20",
  setBrand: "Panini Prizm",
  cardNumber: "15",
  parallel: "Blue",
  serialRun: 150,
  sureness: { player: "sure", year: "sure", set: "sure", number: "sure", parallel: "sure" },
  parallelOptions: [{ name: "Blue", serialRun: 150 }],
  versions: [{ name: "Base" }, { name: "Blue" }],
};

const HIGH = { from: "picture" as const, confidence: "High" as const, pickListShown: false };

describe("scan sure label", () => {
  it("Matched: a High picture match whose number and version are on the checklist", () => {
    const sure = scanSure(AGREED, HIGH);
    assert.equal(sure.label, "Matched");
    assert.equal(sure.why, "The photo, the number and the version agree");
    assert.equal(holdCardValue(sure.label), false);
  });

  it("Check this: two versions at the same print run, and a tap says which", () => {
    const sure = scanSure(
      {
        ...AGREED,
        parallel: "",
        sureness: { ...AGREED.sureness, parallel: "unsure" },
        parallelOptions: [
          { name: "Blue", serialRun: 150 },
          { name: "Blue Ice", serialRun: 150 },
        ],
      },
      HIGH,
    );
    assert.equal(sure.label, "Check this");
    assert.equal(sure.why, "Blue and Blue Ice /150 both fit this card");
    assert.equal(holdCardValue(sure.label), false);
  });

  it("Check this: the pick list was shown, even when the card on screen agrees", () => {
    const sure = scanSure(AGREED, { from: "pick", confidence: "High", pickListShown: true });
    assert.equal(sure.label, "Check this");
    assert.equal(sure.why, "We showed a few cards that fit");
  });

  it("Check this: a High photo whose version is not on the checklist", () => {
    const sure = scanSure({ ...AGREED, parallel: "Orange", versions: [{ name: "Blue" }, { name: "Base" }] }, HIGH);
    assert.equal(sure.label, "Check this");
    assert.match(sure.why, /version/i);
  });

  it("Not sure: the card came from the text read only, and its price is not shown as the value", () => {
    const sure = scanSure(AGREED, { from: "text", confidence: null, pickListShown: false });
    assert.equal(sure.label, "Not sure");
    assert.equal(sure.why, "Read from the card's text");
    assert.equal(holdCardValue(sure.label), true);
  });

  it("a raw card read only from text stays Not sure, and the value stays held back", () => {
    const raw = scanSure({ ...AGREED, grade: null, catalogId: null }, { from: "text", confidence: null, pickListShown: false });
    assert.equal(raw.label, "Not sure");
    assert.equal(holdCardValue(raw.label), true);
  });

  it("a slab read only from text, with a confident label, says Matched and keeps the price", () => {
    const slab = scanSure(
      {
        ...AGREED,
        grade: { company: "PSA", certNumber: "12345678" },
        catalogId: "checklist-15",
      },
      { from: "text", confidence: null, pickListShown: false },
    );
    assert.equal(slab.label, "Matched");
    assert.equal(holdCardValue(slab.label), false);
  });

  const TEXT = { from: "text" as const, confidence: null, pickListShown: false };

  it("a grader and cert, with the set and player guessed from sold titles, is not Matched and holds the price", () => {
    const slab = scanSure(
      {
        ...AGREED,
        grade: { company: "PSA", certNumber: "12345678" },
        playerSource: "sales",
        setSource: "sales",
        catalogId: "sold-guess",
      },
      TEXT,
    );
    assert.notEqual(slab.label, "Matched");
    assert.equal(holdCardValue(slab.label), true);
  });

  it("a label whose set and card number match one checklist card keeps the price", () => {
    const slab = scanSure(
      {
        ...AGREED,
        grade: { company: "", certNumber: "" },
        catalogId: null,
        versions: [],
        labelMatches: { setNumber: 1 },
      },
      TEXT,
    );
    assert.ok(slab.label === "Matched" || slab.label === "Check this");
    assert.equal(holdCardValue(slab.label), false);
  });

  it("a label whose player, set and year match one checklist card keeps the price", () => {
    const slab = scanSure(
      {
        ...AGREED,
        grade: { company: "", certNumber: "" },
        catalogId: null,
        versions: [],
        playerSource: undefined,
        labelMatches: { playerSetYear: 1 },
      },
      TEXT,
    );
    assert.ok(slab.label === "Matched" || slab.label === "Check this");
    assert.equal(holdCardValue(slab.label), false);
  });

  it("two checklist matches are not a confident slab, and the price stays held back", () => {
    const slab = scanSure(
      {
        ...AGREED,
        grade: { company: "PSA", certNumber: "12345678" },
        labelMatches: { setNumber: 2 },
      },
      TEXT,
    );
    assert.notEqual(slab.label, "Matched");
    assert.equal(holdCardValue(slab.label), true);
  });

  it("a slab read only from text, with the version still open, says Check this and keeps the price", () => {
    const slab = scanSure(
      {
        ...AGREED,
        parallel: "",
        sureness: { ...AGREED.sureness, parallel: "unsure" },
        grade: { company: "PSA", certNumber: "" },
        labelMatches: { setNumber: 1 },
        parallelOptions: [
          { name: "Blue", serialRun: 150 },
          { name: "Blue Ice", serialRun: 150 },
        ],
      },
      { from: "text", confidence: null, pickListShown: false },
    );
    assert.equal(slab.label, "Check this");
    assert.equal(holdCardValue(slab.label), false);
  });

  it("Not sure: a key field is missing, even on a High picture match", () => {
    const noYear = scanSure({ ...AGREED, yearLabel: "", sureness: { ...AGREED.sureness, year: "unsure" } }, HIGH);
    assert.equal(noYear.label, "Not sure");
    assert.equal(noYear.why, "The year wasn't read");
    const noNumber = scanSure({ ...AGREED, cardNumber: "", sureness: { ...AGREED.sureness, number: "unsure" } }, HIGH);
    assert.equal(noNumber.label, "Not sure");
    assert.equal(noNumber.why, "The card number wasn't read");
  });

  it("Matched: a photo collectors already confirmed, when the number and version agree", () => {
    const sure = scanSure(AGREED, { from: "memory", confidence: null, pickListShown: false });
    assert.equal(sure.label, "Matched");
    assert.equal(sure.why, "This photo was already matched to this card");
  });

  it("Check this: the picture match was not High", () => {
    const sure = scanSure(AGREED, { from: "picture", confidence: "Medium", pickListShown: false });
    assert.equal(sure.label, "Check this");
    assert.equal(sure.why, "The photo match wasn't sure");
  });

  it("a dollar on the result counts as the card's value; an empty lookup does not", () => {
    assert.equal(compPricedAsValue({ status: "ok", medianCents: 6400, sales: [{ priceCents: 6400 }] }, null), true);
    assert.equal(compPricedAsValue({ status: "ok", medianCents: null, sales: [{ priceCents: 6400 }] }, null), true);
    assert.equal(compPricedAsValue({ status: "none" }, { medianCents: 1000 }), true);
    const split = { status: "split", groups: [{ lastPriceCents: 1200 }] };
    assert.equal(compPricedAsValue(split, null), true);
    assert.equal(compPricedAsValue({ status: "none" }, null), false);
    assert.equal(compPricedAsValue({ status: "version" }, null), false);
    assert.equal(compPricedAsValue(undefined, null), false);
  });
});

describe("where the card on the result came from", () => {
  it("a High picture match that skipped the list is a picture", () => {
    assert.deepEqual(scanSureHowFrom({ source: "cardsight", confidence: "High", rejected: false, listShown: false }), {
      from: "picture",
      confidence: "High",
      pickListShown: false,
    });
  });

  it("the pick list, or a guess the collector tapped, is a pick", () => {
    assert.equal(scanSureHowFrom({ source: "cardsight", confidence: "Low", rejected: false, listShown: true }).pickListShown, true);
    assert.equal(scanSureHowFrom({ source: "pick_list", confidence: "Medium", rejected: false, listShown: false }).from, "pick");
  });

  it("turning the guesses down, with no list after that, is the text read", () => {
    assert.deepEqual(scanSureHowFrom({ source: "ocr", confidence: "Low", rejected: true, listShown: false }), {
      from: "text",
      confidence: null,
      pickListShown: false,
    });
  });

  it("a remembered photo is memory, not a pick list", () => {
    assert.equal(scanSureHowFrom({ source: "memory", confidence: null, rejected: false, listShown: false }).from, "memory");
  });
});
