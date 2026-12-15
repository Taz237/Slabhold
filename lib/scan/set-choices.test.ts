import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loadChecklistsFor } from "@/lib/cards/checklist-load";
import { loadProductData } from "@/lib/cards/product-data";
import { SCAN_DIRECTORY } from "@/lib/players/scan-directory";
import { checklistChoices, closestMatch, namedChoices, pickListRows, withPickedCard } from "./closest";
import { CONFIRM_COPY, matchLine } from "./confirm";
import { matchScan, type ScanMatch, type SetChoice, type SoldTitle } from "./match";
import { scanReadFrom, type ScanCapture } from "./session";

/**
 * "Pick your card" never shows a row with no set.
 *
 * A plain Topps back names no set. When the checklists can't settle it and two or more Topps-made
 * sets list the player, the scan stays open and offers one row per set (ScanMatch.setChoices): the
 * sets with him at the card # read first. One set that fits is named, as before. Hoops and Bowman
 * are never dropped: when a set named Topps has him at that #, they go last and are marked.
 *
 * Modeled reads, the same backs as topps-hoops-back.test.ts. Nothing here reaches Trawl.
 */

const TOPPS_2025 = "© 2025 THE TOPPS COMPANY, INC. ALL RIGHTS RESERVED.";
const TOPPS_TM = "TOPPS IS A REGISTERED TRADEMARK OF THE TOPPS COMPANY, INC.";

const card = (lines: string[], backLines: string[]): ScanCapture => ({ lines, backLines, image: null, kind: "card" });
const FLAGG = card(["COOPER FLAGG", "DALLAS MAVERICKS", "RC"], ["201", "COOPER FLAGG", "MAVERICKS - F", TOPPS_2025, TOPPS_TM]);
const EMBIID = card(["JOEL EMBIID", "PHILADELPHIA 76ERS"], ["9", "JOEL EMBIID", "76ERS - C", TOPPS_2025, TOPPS_TM]);
const TATUM_NO_NUMBER = card(["JAYSON TATUM", "BOSTON CELTICS"], ["JAYSON TATUM", "CELTICS - F", TOPPS_2025, TOPPS_TM]);
const TATUM_1 = card(["JAYSON TATUM", "BOSTON CELTICS"], ["1", "JAYSON TATUM", "CELTICS - F", TOPPS_2025, TOPPS_TM]);

async function scan(capture: ScanCapture, titles: SoldTitle[] = []): Promise<ScanMatch[]> {
  const result = await matchScan(scanReadFrom(capture, SCAN_DIRECTORY), {
    directory: SCAN_DIRECTORY,
    search: async () => [],
    products: loadProductData,
    soldTitles: async () => titles,
    checklists: async (key) => loadChecklistsFor(key),
    signal: new AbortController().signal,
  });
  return result?.matches ?? [];
}

const row = (choice: SetChoice) => `${choice.yearLabel} ${choice.setBrand}${choice.cardNumber ? ` #${choice.cardNumber}` : ""}${choice.otherBrand ? " (other brand)" : ""}`;
const ownName = (setBrand: string) => /^(?:nba )?(?:hoops|bowman)\b/i.test(setBrand);

const match = (over: Partial<ScanMatch>): ScanMatch => ({
  catalogId: null,
  playerName: "Labaron Philon Jr.",
  sport: "Basketball",
  yearLabel: "2026-27",
  setBrand: "Topps",
  cardNumber: "277",
  parallel: "",
  serialRun: 50,
  serialNo: "50",
  isRookie: true,
  isAuto: false,
  grade: null,
  score: 80,
  sureness: { player: "sure", year: "sure", set: "likely", number: "sure", parallel: "unsure" },
  parallelOptions: [],
  ...over,
});

describe("two or more Topps sets fit: one row per set, the set with him at the # read first", () => {
  it("Cooper Flagg #201 (flagship and Finest both have him there): the set stays open, and both lead the rows", async () => {
    const [top] = await scan(FLAGG);
    assert.equal(top.setBrand, "", "open beats wrong: no set is guessed");
    const rows = (top.setChoices ?? []).map(row);
    assert.deepEqual(rows.slice(0, 2), ["2025-26 Topps #201", "2025-26 Topps Finest #201"], rows.join(" | "));
    for (const choice of top.setChoices ?? []) assert.ok(choice.setBrand && choice.yearLabel, rows.join(" | "));
    assert.equal(new Set(rows).size, rows.length, "one row per set");
  });

  it("a Topps checklist lists him at the # and year read: Hoops and Bowman are kept, last, and marked", async () => {
    const [top] = await scan(FLAGG);
    const choices = top.setChoices ?? [];
    const others = choices.filter((choice) => ownName(choice.setBrand));
    assert.ok(others.some((choice) => choice.setBrand === "Hoops"), "a real Hoops card is never dropped");
    assert.ok(others.some((choice) => choice.setBrand === "Bowman"), "a real Bowman card is never dropped");
    assert.deepEqual(choices.slice(choices.length - others.length), others, choices.map(row).join(" | "));
    for (const choice of choices) assert.equal(Boolean(choice.otherBrand), ownName(choice.setBrand), row(choice));
  });

  it("only Hoops has him at the # read (Embiid #9): Hoops #9 leads, nothing is marked, the set still open", async () => {
    const [top] = await scan(EMBIID);
    assert.equal(top.setBrand, "");
    const choices = top.setChoices ?? [];
    assert.equal(row(choices[0]), "2025-26 Hoops #9", choices.map(row).join(" | "));
    assert.ok(!choices.some((choice) => choice.otherBrand), "no Topps set has him at #9: no row is set apart");
    assert.ok(choices.some((choice) => choice.setBrand === "Topps"));
  });

  it("no card # read: the © year's season before the year before, a set named Topps before Hoops or Bowman", async () => {
    const [top] = await scan(TATUM_NO_NUMBER);
    const choices = top.setChoices ?? [];
    assert.ok(choices.length > 1);
    assert.equal(row(choices[0]), "2025-26 Topps");
    const years = choices.map((choice) => choice.yearLabel);
    assert.deepEqual(years, [...years].sort().reverse(), "2025-26 rows, then 2024-25");
    assert.ok(!choices.some((choice) => choice.cardNumber || choice.otherBrand));
  });

  it("only one set fits (Tatum #1 is in flagship alone): it is named, and there is nothing to pick", async () => {
    const [top] = await scan(TATUM_1);
    assert.equal(`${top.yearLabel} ${top.setBrand} #${top.cardNumber}`, "2025-26 Topps #1");
    assert.equal(top.setChoices, undefined);
    assert.equal(checklistChoices([top]), null);
  });

  it("a card that names its set carries no set list: TOPPS CHROME printed on the front", async () => {
    const [top] = await scan({ ...FLAGG, lines: ["TOPPS CHROME", ...FLAGG.lines] });
    assert.equal(top.setBrand, "Topps Chrome");
    assert.equal(top.setChoices, undefined);
  });
});

describe("the choices the sheet shows for an open set", () => {
  it("one card per set, what was read over them, and nothing preselected", async () => {
    const matches = await scan(FLAGG);
    const pick = checklistChoices(matches);
    assert.ok(pick);
    assert.equal(pick.open, "set");
    assert.equal(pick.player, "Cooper Flagg");
    assert.equal(pick.read, "#201");
    assert.deepEqual(
      pick.cards.slice(0, 2).map((choice) => matchLine(closestMatch(choice))),
      ["2025-26 Topps #201", "2025-26 Topps Finest #201"],
    );
    for (const choice of pick.cards) assert.ok(choice.setBrand, "every row names its set");
    assert.equal(closestMatch(pick.cards.find((choice) => choice.setBrand === "Hoops")!).otherBrand, true);
    assert.equal(closestMatch(pick.cards[0]).otherBrand, undefined);
  });

  it("no card # read: the line over the rows names the player alone", async () => {
    const pick = checklistChoices(await scan(TATUM_NO_NUMBER));
    assert.equal(pick?.open, "set");
    assert.equal(pick?.read, "");
  });

  it("a tap reads the same scan again as that set: Topps, Finest, or a Hoops card that really is Hoops", async () => {
    const pick = checklistChoices(await scan(FLAGG))!;
    for (const setBrand of ["Topps", "Topps Finest", "Hoops", "Bowman"]) {
      const choice = pick.cards.find((option) => option.setBrand === setBrand)!;
      const [top] = await scan(withPickedCard(FLAGG, choice));
      // Fix 14: 2025-26 Hoops #201 is Kristaps Porzingis's card, never Flagg's, so on Hoops the # is open.
      assert.equal(`${top.yearLabel} ${top.setBrand} #${top.cardNumber}`, `2025-26 ${setBrand} #${setBrand === "Hoops" ? "" : "201"}`);
      assert.equal(top.setChoices, undefined, "the set is picked: nothing more to ask about it");
    }
  });

  it("a set picked with its # open adds the set's line alone, and a second pick replaces the first", () => {
    const first = withPickedCard(FLAGG, { yearLabel: "2025-26", setBrand: "Topps Chrome", cardNumber: "" });
    assert.deepEqual(first.lines, [...FLAGG.lines, "2025-26 TOPPS CHROME"]);
    assert.deepEqual(first.pickedLines, ["2025-26 TOPPS CHROME"]);
    const second = withPickedCard(first, { yearLabel: "2025-26", setBrand: "Topps", cardNumber: "201" });
    assert.deepEqual(second.lines, [...FLAGG.lines, "2025-26 TOPPS", "#201"]);
    const third = withPickedCard(second, { yearLabel: "2025-26", setBrand: "Hoops", cardNumber: "" });
    assert.deepEqual(third.lines, [...FLAGG.lines, "2025-26 HOOPS"]);
  });

  it("the # open in a set that was read still asks for the card, as before", () => {
    const open = match({ cardNumber: "", cardChoices: [{ cardNumber: "277", insertName: "" }, { cardNumber: "NL-22", insertName: "No Limit" }] });
    const pick = checklistChoices([open]);
    assert.equal(pick?.open, undefined);
    assert.equal(pick?.read, "2026-27 Topps");
    assert.deepEqual(pick?.cards.map((choice) => choice.cardNumber), ["277", "NL-22"]);
  });
});

describe("Pick your card never lists a row with no set", () => {
  const noSet = match({ setBrand: "", cardNumber: "1", sureness: { player: "sure", year: "sure", set: "unsure", number: "likely", parallel: "unsure" } });
  const hoops = match({ setBrand: "Hoops", cardNumber: "" });

  it("the Dec 11 list (\"2026-27 #1\" over \"2026-27 Hoops\"): the row with no set is not offered, the named row is a choice, nothing preselected", () => {
    const pick = namedChoices([noSet, hoops]);
    assert.ok(pick);
    assert.equal(pick.open, "set");
    assert.equal(pick.read, "#1");
    assert.deepEqual(pick.cards.map((choice) => `${choice.yearLabel} ${choice.setBrand}`), ["2026-27 Hoops"]);
  });

  it("nothing to offer when the top card names its set, when no other row does, or on a slab", () => {
    assert.equal(namedChoices([match({}), hoops]), null);
    assert.equal(namedChoices([noSet]), null);
    assert.equal(namedChoices([noSet, match({ setBrand: "", cardNumber: "22" })]), null);
    assert.equal(namedChoices([{ ...noSet, grade: { company: "PSA", number: "10", qualifier: "", certNumber: "", authentic: false, autoGrade: "" } }, hoops]), null);
    assert.equal(namedChoices([]), null);
  });

  it("under a top card that names its set, a row with no set is left out; the order is kept", () => {
    const topps = match({});
    const marked = match({ setBrand: "Hoops", cardNumber: "", otherBrand: true });
    assert.deepEqual(pickListRows([topps, noSet, marked]), [topps, marked]);
    assert.deepEqual(pickListRows([topps, marked]), [topps, marked]);
  });

  it("a top card with no set that was not offered as choices shows alone, never as a list", () => {
    assert.deepEqual(pickListRows([noSet, match({ setBrand: "", cardNumber: "22" })]), [noSet]);
    assert.deepEqual(pickListRows([noSet, hoops]), [noSet]);
    assert.deepEqual(pickListRows([noSet]), [noSet]);
    assert.deepEqual(pickListRows([]), []);
  });

  it("the matcher's own rows: with Hoops sold titles under a plain Topps back, every listed row names its set", async () => {
    const titles: SoldTitle[] = [
      { title: "2025-26 Hoops Cooper Flagg RC Mavericks", price: 12, soldAt: "2026-12-01" },
      { title: "2025-26 Topps Chrome Cooper Flagg Refractor RC", price: 40, soldAt: "2026-12-01" },
    ];
    const matches = await scan(FLAGG, titles);
    const pick = checklistChoices(matches) ?? namedChoices(matches);
    const listed = pick ? pick.cards : pickListRows(matches);
    assert.ok(listed.length > 0);
    for (const shown of listed) assert.ok(shown.setBrand.trim(), JSON.stringify(listed.map((item) => item.setBrand)));
  });
});

describe("the words", () => {
  it("say what is open, in sentence case, with none of the words we don't use", () => {
    const added = [CONFIRM_COPY.closestSetBody, CONFIRM_COPY.closestSetList, CONFIRM_COPY.otherBrand];
    assert.equal(CONFIRM_COPY.otherBrand, "Other brand");
    assert.equal(CONFIRM_COPY.closestSetBody, "but not the set. Tap your card, or add it yourself.");
    for (const words of added) {
      assert.ok(!/\b(best|ai|free|number one)\b/i.test(words), words);
      assert.ok(!/!/.test(words), words);
      assert.ok(!/\b[A-Z]{2,}\b/.test(words), words);
    }
  });
});
