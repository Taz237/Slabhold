import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { buildRun, runForViewer, type RunProfile, type RunRow } from "./print-run";
import { isSignedOut } from "./signed-out";
import { runHeadline, runShareText } from "./print-run-copy";
import { hasRunPage, runHref } from "./run-link";

const row = (id: string, over: Partial<RunRow> = {}): RunRow => ({
  id,
  userId: `u-${id}`,
  playerName: "Fixture Guard",
  sport: "Basketball",
  year: 2025,
  yearLabel: "2025-26",
  setBrand: "Bowman",
  cardNumber: "BCV-106",
  parallel: "Yellow X-Fractor",
  serialRun: 75,
  serialNo: null,
  isAuto: false,
  isRelic: false,
  grade: "",
  imageUrl: null,
  ...over,
});
const who = (id: string, over: Partial<RunProfile> = {}): RunProfile => ({ id: `u-${id}`, username: `fixture_${id}`, displayName: `Fixture ${id}`, avatarUrl: null, isTest: false, ...over });
const run = (rows: RunRow[], profiles = rows.map((item) => who(item.id))) => buildRun("a", rows, profiles)!;

describe("The Run", () => {
  it("fills the slots of the copies people show, any grade", () => {
    const out = run([row("a", { serialNo: 16 }), row("b", { serialNo: 3, grade: "PSA 10" })]);
    assert.equal(out.slots.length, 75);
    assert.deepEqual(out.slots.filter((slot) => slot.cardId).map((slot) => [slot.no, slot.cardId]), [[3, "b"], [16, "a"]]);
    assert.equal(out.found, 2);
    assert.deepEqual(out.copies.map((copy) => [copy.label, copy.grade, copy.here]), [["3/75", "PSA 10", false], ["16/75", "Raw", true]]);
    assert.equal(out.detail, "2025-26 Bowman · #BCV-106 · Yellow X-Fractor");
  });

  it("another card is never in the run", () => {
    const out = run([
      row("a", { serialNo: 16 }),
      row("b", { serialNo: 1, parallel: "Gold" }),
      row("c", { serialNo: 2, serialRun: 50 }),
      row("d", { serialNo: 4, cardNumber: "BCV-107" }),
      row("e", { serialNo: 5, yearLabel: "2024-25", year: 2024 }),
      row("f", { serialNo: 6, setBrand: "Bowman Chrome" }),
      row("g", { serialNo: 7, playerName: "Fixture Center" }),
    ]);
    assert.deepEqual(out.copies.map((copy) => copy.cardId), ["a"]);
  });

  it("a card with no card # only shows itself: two cards could share the rest", () => {
    assert.equal(run([row("a", { cardNumber: "", serialNo: 1 }), row("b", { cardNumber: "", serialNo: 2 })]).copies.length, 1);
  });

  it("a missing or impossible number is listed and never placed or counted", () => {
    const out = run([row("a"), row("b", { serialNo: 80 }), row("c", { serialNo: 0 })]);
    assert.equal(out.found, 0);
    assert.deepEqual(out.copies.map((copy) => copy.label), ["/75", "/75", "/75"]);
  });

  it("two people showing the same number is one found, and both are listed", () => {
    const out = run([row("a", { serialNo: 16 }), row("b", { serialNo: 16 })]);
    assert.equal(out.found, 1);
    assert.equal(out.copies.length, 2);
    assert.equal(out.slots[15].cardId, "a");
  });

  it("leaves out test accounts and owners we can't name, and people the viewer blocked", () => {
    const rows = [row("a", { serialNo: 1 }), row("b", { serialNo: 2 }), row("c", { serialNo: 3 }), row("d", { serialNo: 4 })];
    const out = run(rows, [who("a"), who("b", { isTest: true }), who("d")]);
    assert.deepEqual(out.copies.map((copy) => copy.cardId), ["a", "d"]);
    const seen = runForViewer(out, ["u-d", "u-a"]);
    assert.deepEqual([seen.found, seen.copies.map((copy) => copy.cardId), seen.slots[3].cardId], [1, ["a"], null]);
  });

  it("an auto or a relic is a different card from the plain one", () => {
    const out = run([row("a", { serialNo: 1 }), row("b", { serialNo: 2, isAuto: true }), row("c", { serialNo: 3, isRelic: true })]);
    assert.deepEqual(out.copies.map((copy) => copy.cardId), ["a"]);
  });

  it("the same card typed another way is the same card", () => {
    const out = run([
      row("a", { serialNo: 1, playerName: "VJ Edgecombe", setBrand: "Topps Chrome" }),
      row("b", { serialNo: 2, playerName: "V.J. Edgecombe", setBrand: "Topps Chrome", yearLabel: "2025" }),
      row("c", { serialNo: 3, playerName: "*VJ Edgecombe «", setBrand: "2025-26 Topps Chrome" }),
    ]);
    assert.equal(out.found, 3);
  });

  it("another sport, an insert named for an old set, or another name in any alphabet is another card", () => {
    const base = { setBrand: "Topps", year: 2024, yearLabel: "2024" };
    const out = run([row("a", { ...base, serialNo: 1 }), row("b", { ...base, serialNo: 2, sport: "Baseball" }), row("c", { ...base, serialNo: 3, setBrand: "1989 Topps" })]);
    assert.deepEqual(out.copies.map((copy) => copy.cardId), ["a"]);
    assert.equal(run([row("a", { serialNo: 1, playerName: "大谷翔平" }), row("b", { serialNo: 2, playerName: "山本由伸" })]).found, 1);
  });

  it("one person's number saved twice is one copy, and the review account isn't a collector", () => {
    const rows = [row("a", { serialNo: 5 }), row("b", { serialNo: 5, userId: "u-a" }), row("c", { serialNo: 6 })];
    const out = run(rows, [who("a"), who("c", { username: "slabhold_review" })]);
    assert.deepEqual(out.copies.map((copy) => copy.cardId), ["a"]);
  });

  it("has a page for a run of two or more, never a 1/1 or an unnumbered card", () => {
    assert.equal(hasRunPage({ serialRun: 75 }), true);
    for (const serialRun of [1, 0, null, undefined, 2.5]) assert.equal(hasRunPage({ serialRun }), false);
    assert.equal(buildRun("a", [row("a", { serialRun: 1, serialNo: 1 })], [who("a")]), null);
    assert.equal(buildRun("a", [], []), null);
    assert.equal(runHref("fixture_a", "id-1"), "/u/fixture_a/cards/id-1/run");
  });

  it("lists a big run without drawing every slot", () => {
    const out = run([row("a", { serialRun: 499, serialNo: 12 })]);
    assert.deepEqual([out.slots.length, out.found], [0, 1]);
  });

  it("the share line asks for the rest, and only says a number the owner gave", () => {
    assert.equal(runHeadline(1, 75, 1), "1 of 75 found");
    assert.equal(runShareText({ title: "Fixture Guard", run: 75, serialNo: 16, found: 1, copies: 1 }), "Fixture Guard 16/75 is here. Where are the other 74?");
    assert.equal(runShareText({ title: "Fixture Guard", run: 75, serialNo: null, found: 0, copies: 1 }), "Fixture Guard /75: 1 copy here, out of 75. Where are the rest?");
    assert.equal(runShareText({ title: "Fixture Guard", run: 2, serialNo: 1, found: 1, copies: 1 }), "Fixture Guard 1/2 is here. Where is the last one?");
    assert.equal(runShareText({ title: "Fixture Guard", run: 2, serialNo: 1, found: 2, copies: 2 }), "Fixture Guard 1/2 is here. The whole run is found.");
  });

  it("an expired sign-in is a signed-out visitor, and a check that failed is not", () => {
    for (const error of [{ name: "AuthSessionMissingError" }, { name: "AuthApiError", code: "refresh_token_not_found" }, { name: "AuthApiError", code: "user_not_found" }]) assert.equal(isSignedOut(error), true);
    for (const error of [{ name: "AuthRetryableFetchError" }, { name: "AuthApiError", code: "unexpected_failure" }]) assert.equal(isSignedOut(error), false);
  });

  it("reads only the public view, logged out, and is linked only for a public card", () => {
    const load = readFileSync("lib/cards/load-run.ts", "utf8");
    assert.match(load, /createAnonReader\(\)/);
    assert.match(load, /rpc\("can_interact"/);
    assert.doesNotMatch(load, /from\("cards"\)|paid_price|purchase|notes|cert_number|createSupabaseAdmin|estimated_value/);
    assert.match(readFileSync("components/card-detail.tsx", "utf8"), /card\.isPublic && !editing && hasRunPage\(card\)/);
    assert.match(readFileSync("app/(app)/u/[username]/cards/[id]/run/page.tsx", "utf8"), /dynamic = "force-dynamic"/);
  });
});
