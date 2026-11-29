import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SCAN_DIRECTORY } from "@/lib/players/scan-directory";
import { respondScanMissFinish } from "./coverage-respond";
import { readyToSave } from "./confirm";
import { scanPlayerName } from "./match";
import { scanMissFinishFromBody, scanMissFinishOf, type ScanMissFinish } from "./miss";
import { EMPTY_MISS_READ, MISS_COPY, hasMissRead, matchFromCatalog, missReadFromMatch, missReadFromScan, missSearchWords } from "./miss-finder";
import { cardInputFromScan } from "./quick-add";
import { scanReadFrom } from "./session";
import { typedFinishAfterMiss } from "./typed-confirm";

/**
 * A scan that couldn't be sure still ends with a card added: what it read becomes chips and the
 * words "Find your card" opens with. Nothing is fetched here.
 */

const chipsFor = (lines: string[], backLines: string[] | null, kind: "card" | "slab" = "card") => {
  const read = scanReadFrom({ lines, backLines, kind, image: null }, SCAN_DIRECTORY);
  return missReadFromScan(read, scanPlayerName(read, SCAN_DIRECTORY));
};

describe("what the scan did read, as chips", () => {
  it("a front that names only the player: one chip filled, three open", () => {
    const read = chipsFor(["Cooper", "MARIO LEMIEUX", "C"], null);
    assert.deepEqual(read, { player: "Mario Lemieux", year: "", set: "", number: "" });
    assert.equal(hasMissRead(read), true);
    assert.equal(missSearchWords(read), "Mario Lemieux");
  });

  it("a back with its product line and card #: year, set and # fill in, and the search is those words", () => {
    const read = chipsFor(["PRIZM", "70/175"], ["NO. 103", "GUARD", "ALABAMA", "2025-26 PANINI - PRIZM NIL BASKETBALL", "© 2025 Panini America, Inc. Printed in the USA."]);
    assert.equal(read.year, "2025-26");
    assert.match(read.set, /Prizm/);
    assert.equal(read.number, "103");
    assert.equal(missSearchWords(read), `2025-26 ${read.set} #103`);
  });

  it("a slab's label gives its own year, set and card #", () => {
    const read = chipsFor(["PSA", "2018 PANINI PRIZM #280", "LUKA DONCIC", "SILVER PRIZM", "GEM MT 10", "00000000"], null, "slab");
    assert.equal(read.year, "2018");
    assert.equal(read.number, "280");
    assert.match(read.set, /Prizm/i);
    assert.ok(!missSearchWords(read).includes("00000000"), "a cert number is never a search word");
  });

  it("no text at all: nothing read, and no words for the search", () => {
    const read = chipsFor([], null);
    assert.deepEqual(read, EMPTY_MISS_READ);
    assert.equal(hasMissRead(read), false);
    assert.equal(missSearchWords(read), "");
  });

  it("a card the sheet showed and the collector left: its own words fill the chips", () => {
    const read = missReadFromMatch({ playerName: "Luka Doncic", yearLabel: "2018-19", setBrand: "Panini Prizm", cardNumber: "280" });
    assert.equal(missSearchWords(read), "Luka Doncic 2018-19 Panini Prizm #280");
    assert.equal(missSearchWords({ ...read, number: "#280" }), "Luka Doncic 2018-19 Panini Prizm #280", "one # however it was typed");
  });
});

describe("a search result is a card to add in one tap", () => {
  const card = { id: "c1", playerName: "Mario Lemieux", sport: "Hockey", yearLabel: "1985-86", setBrand: "Topps", cardNumber: "9", parallel: "Base", isRookie: true };

  it("the row the collector tapped saves as it reads: its own version, nothing guessed", () => {
    const match = matchFromCatalog(card);
    assert.equal(readyToSave(match), true);
    const input = cardInputFromScan(match, { photo: null, accent: "violet", isPublic: false });
    assert.ok(input);
    assert.deepEqual([input.playerName, input.yearLabel, input.setBrand, input.cardNumber, input.parallel, input.grade], ["Mario Lemieux", "1985-86", "Topps", "9", "Base", ""]);
  });

  it("a row with no version named is never saved as Base: Add card asks", () => {
    const match = matchFromCatalog({ ...card, parallel: "" });
    assert.equal(match.parallel, "");
    assert.equal(match.sureness.parallel, "unsure");
    assert.equal(readyToSave(match), false);
  });
});

describe("the finish log: how a miss still ended with a card", () => {
  it("keeps the path, why it missed, and the card's sport, year and set: no player, no lines", () => {
    const finish = scanMissFinishOf({ reason: "player_only", kind: "card" }, "search", { sport: "Hockey", yearLabel: "1985-86", setBrand: "Topps" });
    assert.deepEqual(finish, { path: "search", reason: "player_only", kind: "card", added: { sport: "Hockey", year: "1985-86", set: "Topps" } });
    assert.ok(!JSON.stringify(finish).includes("Lemieux"));
  });

  it("a body is read field by field: unknown paths and reasons are refused, extra fields dropped", () => {
    assert.equal(scanMissFinishFromBody({ path: "posted", reason: "no_text" }), null);
    assert.equal(scanMissFinishFromBody({ path: "scan", reason: "because" }), null);
    assert.equal(scanMissFinishFromBody(null), null);
    const read = scanMissFinishFromBody({ path: "suggestion", reason: "player_only", kind: "card", userId: "u1", photo: "data:", player: "Mario Lemieux", added: { sport: "Hockey", year: "1985-86", set: "Topps", cert: "12345678" } });
    assert.deepEqual(read, { path: "suggestion", reason: "player_only", kind: "card", added: { sport: "Hockey", year: "1985-86", set: "Topps" } });
  });

  const post = (body: unknown) => new Request("http://localhost/api/scan/miss/finish", { method: "POST", body: JSON.stringify(body) });
  const deps = (stored: ScanMissFinish[], logged: ScanMissFinish[], over: Partial<Parameters<typeof respondScanMissFinish>[1]> = {}) => ({
    enabled: () => true,
    userId: async () => "u1",
    allow: async () => true,
    store: async (finish: ScanMissFinish) => void stored.push(finish),
    log: (finish: ScanMissFinish) => void logged.push(finish),
    ...over,
  });

  it("the route logs one line and stores the finish, with nothing about who scanned", async () => {
    const stored: ScanMissFinish[] = [];
    const logged: ScanMissFinish[] = [];
    const response = await respondScanMissFinish(post({ path: "search", reason: "no_player", kind: "card", added: { sport: "Hockey", year: "1985-86", set: "Topps" } }), deps(stored, logged));
    assert.deepEqual(await response.json(), { ok: true, stored: true });
    assert.equal(stored.length, 1);
    assert.deepEqual(logged, stored);
    assert.ok(!JSON.stringify(stored).includes("u1"));
  });

  it("before the table is there, the log line still stands and the scan goes on", async () => {
    const logged: ScanMissFinish[] = [];
    const response = await respondScanMissFinish(
      post({ path: "scan", reason: "open_fields" }),
      deps([], logged, { store: async () => Promise.reject(new Error("relation does not exist")) }),
    );
    assert.deepEqual(await response.json(), { ok: true, stored: false });
    assert.equal(logged.length, 1);
  });

  it("signed out, off, or a bad body: nothing is logged", async () => {
    const logged: ScanMissFinish[] = [];
    assert.equal((await respondScanMissFinish(post({ path: "scan", reason: "no_text" }), deps([], logged, { userId: async () => null }))).status, 401);
    assert.equal((await respondScanMissFinish(post({ path: "scan", reason: "no_text" }), deps([], logged, { enabled: () => false }))).status, 404);
    assert.equal((await respondScanMissFinish(post({ path: "nope" }), deps([], logged))).status, 400);
    assert.equal(logged.length, 0);
  });
});

describe("typed: a card added step by step after a miss", () => {
  const typed = { sport: "Hockey", yearLabel: "1985-86", setBrand: "Topps" };
  const held = (at: number, extra: Record<string, unknown> = {}) => JSON.stringify({ reason: "player_only", kind: "card", at, ...extra });

  it("is logged as typed, with why the scan missed and the card's sport, year and set only", () => {
    const finish = typedFinishAfterMiss(typed, held(1000, { player: "Mario Lemieux" }), 5000);
    assert.deepEqual(finish, { path: "typed", reason: "player_only", kind: "card", added: { sport: "Hockey", year: "1985-86", set: "Topps" } });
    assert.deepEqual(scanMissFinishFromBody(finish), finish, "the route takes it");
  });

  it("is not logged with no miss held, a stale one (over 10 minutes), or one that isn't a miss", () => {
    assert.equal(typedFinishAfterMiss(typed, null, 5000), null);
    assert.equal(typedFinishAfterMiss(typed, held(1000), 1000 + 11 * 60 * 1000), null);
    assert.equal(typedFinishAfterMiss(typed, "not json", 5000), null);
    assert.equal(typedFinishAfterMiss(typed, JSON.stringify({ reason: "because", at: 1000 }), 5000), null);
  });
});

describe("miss copy", () => {
  it("says the calm line as written, and never uses a banned word", () => {
    assert.equal(MISS_COPY.noRead, "Couldn't read this one. Try better light, or search it.");
    assert.equal(MISS_COPY.scanAgain, "Scan again");
    assert.equal(MISS_COPY.search, "Search");
    assert.equal(MISS_COPY.finderTitle, "Find your card");
    for (const line of Object.values(MISS_COPY)) {
      assert.doesNotMatch(line, /\b(best|free|ai|number one|flip|mail|ebay)\b/i, line);
      assert.doesNotMatch(line, /!/, line);
    }
  });
});
