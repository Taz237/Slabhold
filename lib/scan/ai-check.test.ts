import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AI_CHECK_MAX_IMAGE_LENGTH, AI_CHECK_NOT_SURE, aiCheckChoices, aiCheckRequestFor, aiCheckRequestFromBody, listedChoices, settleFromAnswer, versionFromResponse } from "./ai-check";
import { AI_CHECK_SYSTEM, aiCheckAnswerFromText, aiCheckSchema, aiCheckUserText } from "./ai-check-prompt";
import type { ScanMatch } from "./match";
import type { ScanCapture } from "./session";

/** A made-up raw card the scan knows, with its version open: the case "Which version?" asks about. */
const VERSIONS = [
  { name: "Base", serialRun: null },
  { name: "Silver", serialRun: null },
  { name: "Green", serialRun: null },
  { name: "Orange Pulsar", serialRun: 175 },
  { name: "Purple Pulsar", serialRun: 175 },
  { name: "Gold", serialRun: 10 },
];

const OPEN: ScanMatch = {
  catalogId: "fixture-raw",
  playerName: "Fixture Player",
  sport: "Basketball",
  yearLabel: "2025-26",
  setBrand: "Panini Prizm",
  cardNumber: "103",
  parallel: "",
  serialRun: null,
  serialNo: "",
  isRookie: true,
  isAuto: false,
  grade: null,
  score: 90,
  sureness: { player: "sure", year: "likely", set: "likely", number: "sure", parallel: "unsure" },
  parallelOptions: [],
  versions: VERSIONS,
};

const PHOTO = "data:image/jpeg;base64,QUJD";
const CAPTURE: ScanCapture = { lines: ["FIXTURE PLAYER", "PRIZM"], backLines: ["103"], image: PHOTO, kind: "card" };

describe("the photo check: when it runs", () => {
  it("asks for a raw card the scan knows whose version is open, with the picker's own list", () => {
    const ask = aiCheckRequestFor(CAPTURE, OPEN);
    assert.ok(ask);
    assert.equal(ask.image, PHOTO);
    assert.deepEqual(ask.choices, VERSIONS);
    assert.deepEqual(ask.card, { playerName: "Fixture Player", sport: "Basketball", yearLabel: "2025-26", setBrand: "Panini Prizm", cardNumber: "103", insertName: "", serialRun: null, isAuto: false });
  });

  it("never runs for a slab: the label names the version, and the label wins", () => {
    assert.equal(aiCheckRequestFor({ ...CAPTURE, kind: "slab" }, OPEN), null);
    assert.equal(aiCheckRequestFor(CAPTURE, { ...OPEN, grade: { company: "PSA", number: "10", qualifier: "", certNumber: "" } as ScanMatch["grade"] }), null);
    assert.equal(aiCheckRequestFor({ ...CAPTURE, labelOnly: true }, OPEN), null);
    assert.equal(aiCheckRequestFor({ ...CAPTURE, versionLine: "SILVER" }, OPEN), null);
    assert.equal(aiCheckRequestFor({ ...CAPTURE, gradeLine: "PSA 10" }, OPEN), null);
  });

  it("never runs when the scan already read the version, or its serial already names it", () => {
    assert.equal(aiCheckRequestFor(CAPTURE, { ...OPEN, parallel: "Silver", sureness: { ...OPEN.sureness, parallel: "sure" } }), null);
    assert.equal(aiCheckRequestFor(CAPTURE, { ...OPEN, parallel: "Green", parallelSource: "sales", sureness: { ...OPEN.sureness, parallel: "likely" } }), null);
    // /10 fits exactly one version: the serial settles it, with no call.
    assert.equal(aiCheckRequestFor(CAPTURE, { ...OPEN, serialRun: 10, serialNo: "03" }), null);
  });

  it("runs for a serial two versions share, with only the versions at that print run", () => {
    const ask = aiCheckRequestFor(CAPTURE, { ...OPEN, serialRun: 175, serialNo: "101" });
    assert.deepEqual(ask?.choices.map((option) => option.name), ["Orange Pulsar", "Purple Pulsar"]);
    assert.equal(ask?.card.serialRun, 175);
  });

  it("never runs without a photo, or with one too big to send", () => {
    assert.equal(aiCheckRequestFor({ ...CAPTURE, image: null }, OPEN), null);
    assert.equal(aiCheckRequestFor({ ...CAPTURE, image: "data:image/svg+xml;utf8,<svg/>" }, OPEN), null);
    assert.equal(aiCheckRequestFor({ ...CAPTURE, image: PHOTO + "A".repeat(AI_CHECK_MAX_IMAGE_LENGTH) }, OPEN), null);
  });

  it("never runs for a card the scan doesn't know yet", () => {
    assert.equal(aiCheckRequestFor(CAPTURE, null), null);
    assert.equal(aiCheckRequestFor(CAPTURE, { ...OPEN, yearLabel: "" }), null);
    assert.equal(aiCheckRequestFor(CAPTURE, { ...OPEN, setBrand: "" }), null);
    assert.equal(aiCheckRequestFor(CAPTURE, { ...OPEN, playerName: "" }), null);
    for (const field of ["player", "year", "set"] as const) {
      assert.equal(aiCheckRequestFor(CAPTURE, { ...OPEN, sureness: { ...OPEN.sureness, [field]: "unsure" } }), null, field);
    }
    assert.equal(aiCheckRequestFor(CAPTURE, { ...OPEN, cardChoices: [{ cardNumber: "103", insertName: "" }, { cardNumber: "RC-3", insertName: "Rookie Code" }] }), null);
    // A serial that read shaky: numbered, to a run we can't trust.
    assert.equal(aiCheckRequestFor(CAPTURE, { ...OPEN, serialRun: 175, runUnsure: true }), null);
  });

  it("never runs with nothing to choose between: no list of ours, one version, or Base alone", () => {
    assert.equal(aiCheckRequestFor(CAPTURE, { ...OPEN, versions: undefined }), null);
    assert.equal(aiCheckRequestFor(CAPTURE, { ...OPEN, versions: [{ name: "Silver", serialRun: null }] }), null);
    assert.equal(aiCheckRequestFor(CAPTURE, { ...OPEN, versions: [{ name: "Base", serialRun: null }] }), null);
  });

  it("a name the list has twice is not offered: the name alone couldn't say which", () => {
    const twice = { ...OPEN, serialRun: 50, versions: [{ name: "Black", serialRun: 50 }, { name: "Black", serialRun: 50 }, { name: "FOTL Black Ice", serialRun: 50 }, { name: "Blue Ice", serialRun: 50 }] };
    assert.deepEqual(aiCheckChoices(twice).map((option) => option.name), ["FOTL Black Ice", "Blue Ice"]);
  });
});

describe("the photo check: what an answer can do", () => {
  const card = { serialRun: null };

  it("a confident pick from the list settles the version", () => {
    assert.deepEqual(settleFromAnswer(VERSIONS, { version: "Silver", confident: true }, card), { status: "settled", version: { name: "Silver", serialRun: null } });
    // Spelled a little differently, it is still the list's own row that comes back.
    assert.deepEqual(settleFromAnswer(VERSIONS, { version: " silver ", confident: true }, card), { status: "settled", version: { name: "Silver", serialRun: null } });
  });

  it("'Not sure', or a pick it isn't confident in, leaves it open", () => {
    assert.deepEqual(settleFromAnswer(VERSIONS, { version: AI_CHECK_NOT_SURE, confident: true }, card), { status: "open", reason: "not_sure" });
    assert.deepEqual(settleFromAnswer(VERSIONS, { version: "Silver", confident: false }, card), { status: "open", reason: "not_sure" });
    assert.deepEqual(settleFromAnswer(VERSIONS, { version: "", confident: true }, card), { status: "open", reason: "not_sure" });
  });

  it("a name that isn't on the list never comes back, however confident", () => {
    assert.deepEqual(settleFromAnswer(VERSIONS, { version: "Mojo", confident: true }, card), { status: "open", reason: "not_on_list" });
    assert.deepEqual(settleFromAnswer(VERSIONS, { version: "Silver Prizm Wave", confident: true }, card), { status: "open", reason: "not_on_list" });
    assert.deepEqual(settleFromAnswer([], { version: "Silver", confident: true }, card), { status: "open", reason: "not_on_list" });
  });

  it("never turns an open version into Base", () => {
    assert.deepEqual(settleFromAnswer(VERSIONS, { version: "Base", confident: true }, card), { status: "open", reason: "base" });
  });

  it("a numbered version settles only at a print run the phone itself read", () => {
    assert.deepEqual(settleFromAnswer(VERSIONS, { version: "Gold", confident: true }, card), { status: "open", reason: "numbered" });
    assert.deepEqual(settleFromAnswer(VERSIONS, { version: "Orange Pulsar", confident: true }, { serialRun: 175 }), { status: "settled", version: { name: "Orange Pulsar", serialRun: 175 } });
    // The card printed /175: an unnumbered version, or another run, is never settled over it.
    assert.deepEqual(settleFromAnswer(VERSIONS, { version: "Silver", confident: true }, { serialRun: 175 }), { status: "open", reason: "numbered" });
    assert.deepEqual(settleFromAnswer(VERSIONS, { version: "Gold", confident: true }, { serialRun: 175 }), { status: "open", reason: "numbered" });
    const varies = [{ name: "Printing Plate", serialRun: null, runVaries: true as const }, { name: "Silver", serialRun: null }];
    assert.equal(settleFromAnswer(varies, { version: "Printing Plate", confident: true }, card).status, "open");
    assert.equal(settleFromAnswer(varies, { version: "Printing Plate", confident: true }, { serialRun: 1 }).status, "settled");
  });

  it("no answer at all is open", () => {
    assert.deepEqual(settleFromAnswer(VERSIONS, null, card), { status: "open", reason: "error" });
  });
});

describe("the photo check: what the model is given", () => {
  it("the answer can only be a name on the list, or Not sure", () => {
    const schema = aiCheckSchema(VERSIONS);
    assert.deepEqual(schema.properties.version.enum, ["Base", "Silver", "Green", "Orange Pulsar", "Purple Pulsar", "Gold", "Not sure"]);
    assert.equal(schema.additionalProperties, false);
    assert.deepEqual(schema.required, ["version", "confident"]);
  });

  it("the words name the card and every version with its print run, and nothing else about the collector", () => {
    const text = aiCheckUserText({ playerName: "Fixture Player", sport: "Basketball", yearLabel: "2025-26", setBrand: "Panini Prizm", cardNumber: "103", insertName: "", serialRun: 175, isAuto: false }, VERSIONS.slice(3, 5));
    assert.match(text, /Player: Fixture Player/);
    assert.match(text, /Year: 2025-26/);
    assert.match(text, /Set: Panini Prizm/);
    assert.match(text, /Card number: 103/);
    assert.match(text, /Serial read by the app: numbered to 175/);
    assert.match(text, /- Orange Pulsar \(numbered to 175\)\n- Purple Pulsar \(numbered to 175\)/);
    assert.match(AI_CHECK_SYSTEM, /Not sure/);
    assert.match(AI_CHECK_SYSTEM, /Never answer with a version that is not on the list/);
  });

  it("reads the reply as JSON, and anything else as no answer", () => {
    assert.deepEqual(aiCheckAnswerFromText('{"version":"Silver","confident":true}'), { version: "Silver", confident: true });
    assert.deepEqual(aiCheckAnswerFromText('{"version":"Silver"}'), { version: "Silver", confident: false });
    assert.equal(aiCheckAnswerFromText("It looks like a Silver to me."), null);
    assert.equal(aiCheckAnswerFromText('{"version":7,"confident":true}'), null);
    assert.equal(aiCheckAnswerFromText(""), null);
  });
});

describe("the photo check: what crosses the wire", () => {
  it("the server keeps only the phone's choices our own checklist has, with the checklist's own rows", () => {
    const offered = [{ name: "silver", serialRun: 999 }, { name: "Made Up Shimmer", serialRun: null }, { name: "Gold", serialRun: null }];
    assert.deepEqual(listedChoices(offered, VERSIONS), [{ name: "Silver", serialRun: null }, { name: "Gold", serialRun: 10 }]);
    assert.deepEqual(listedChoices(offered, []), []);
  });

  it("reads a request off the wire, and drops one that is missing its photo, its card or its kind", () => {
    const ask = aiCheckRequestFor(CAPTURE, OPEN)!;
    assert.deepEqual(aiCheckRequestFromBody(JSON.parse(JSON.stringify(ask))), ask);
    assert.equal(aiCheckRequestFromBody(null), null);
    assert.equal(aiCheckRequestFromBody({ ...ask, image: "https://example.test/card.jpg" }), null);
    assert.equal(aiCheckRequestFromBody({ ...ask, image: "data:image/jpeg;base64,not base64!" }), null);
    assert.equal(aiCheckRequestFromBody({ ...ask, kind: "slab" }), null);
    assert.equal(aiCheckRequestFromBody({ ...ask, card: null }), null);
  });

  it("the phone takes a settled version only when it is one it offered, and never Base", () => {
    assert.deepEqual(versionFromResponse(VERSIONS, { status: "settled", version: { name: "Silver", serialRun: 42 } }), { name: "Silver", serialRun: null });
    assert.equal(versionFromResponse(VERSIONS, { status: "settled", version: { name: "Mojo", serialRun: null } }), null);
    assert.equal(versionFromResponse(VERSIONS, { status: "settled", version: { name: "Base", serialRun: null } }), null);
    assert.equal(versionFromResponse(VERSIONS, { status: "open", reason: "not_sure" }), null);
    assert.equal(versionFromResponse(VERSIONS, null), null);
    assert.equal(versionFromResponse(VERSIONS, { error: "Not found" }), null);
  });
});
