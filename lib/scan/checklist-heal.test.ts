import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { checklistProductFrom } from "@/lib/cards/checklist-import";
import { CACHE_WAIT_MS, checklistFilesFor, loadChecklistsFor } from "@/lib/cards/checklist-load";
import { checklistProductFromCache } from "@/lib/cards/checklist-cache";
import { playersAt, type ChecklistProduct } from "@/lib/cards/checklists";
import { SCAN_DIRECTORY } from "@/lib/players/scan-directory";
import { askForChecklist } from "./checklist-ask";
import { checklistGapFrom, checklistGapOf, gapLogLine, gapQueue, gapSetName, type ChecklistGap } from "./checklist-heal";
import { respondCachedChecklists, respondChecklistGap } from "./coverage-respond";
import { matchScan, scanSetKey } from "./match";
import { scanReadFrom } from "./session";

/**
 * Self-heal: a scan that read its year and set and had no usable checklist asks for one, without
 * ever waiting on the ask, and reads the cache for a set the store has no file for, never past a
 * short wait. Text only: the set, year, sport and reason. No lines, no player, no user.
 */

const read = (front: string[], back: string[]) => scanReadFrom({ lines: front, backLines: back, image: null, kind: "card" }, SCAN_DIRECTORY);
const LEGAL = "© 2024 Panini America, Inc.";
const ABSOLUTE = read(["JAYDEN DANIELS", "WASHINGTON COMMANDERS"], ["2024 PANINI - ABSOLUTE FOOTBALL", "NO. 105", LEGAL]);
// Chronicles is still a set the store has no 2024 football file for. Absolute is in the store now.
const CHRONICLES = read(["JAYDEN DANIELS", "WASHINGTON COMMANDERS"], ["2024 PANINI - CHRONICLES FOOTBALL", "NO. 105", LEGAL]);
const PRIZM = read(["JAYDEN DANIELS", "WASHINGTON COMMANDERS"], ["2024 PANINI - PRIZM FOOTBALL", "NO. 347", LEGAL]);

const cachedAbsolute = (): ChecklistProduct =>
  checklistProductFrom(
    { sport: "Football", yearLabel: "2024", product: "Panini Absolute", source: "test fixture", read: "2026-11-29" },
    [{ name: "Base", cards: [{ number: "105", player: "Tobias Okonkwo", team: "Washington Commanders" }] }],
  );

const cachedChronicles = (): ChecklistProduct =>
  checklistProductFrom(
    { sport: "Football", yearLabel: "2024", product: "Panini Chronicles", source: "test fixture", read: "2026-11-29" },
    [{ name: "Base", cards: [{ number: "105", player: "Tobias Okonkwo", team: "Washington Commanders" }] }],
  );

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("which checklist a scan is missing", () => {
  it("a year and set the store has no file for: no_checklist, with the set, year and sport only", () => {
    const key = scanSetKey(CHRONICLES, SCAN_DIRECTORY);
    assert.deepEqual(key, { years: ["2024"], setBrand: "Panini Chronicles", sport: "Football", cardNumber: "105" });
    assert.deepEqual(checklistFilesFor(key!), []);
    assert.deepEqual(checklistGapOf(key, []), { sport: "Football", year: "2024", set: "Panini Chronicles", reason: "no_checklist" });
  });

  it("a set we have, with the card # on it: no gap", async () => {
    const key = scanSetKey(PRIZM, SCAN_DIRECTORY)!;
    assert.equal(checklistGapOf(key, await loadChecklistsFor(key)), null);
  });

  it("a set we have without the card # the card printed: number_missing", async () => {
    const key = scanSetKey(read(["JAYDEN DANIELS", "WASHINGTON COMMANDERS"], ["2024 PANINI - PRIZM FOOTBALL", "NO. 9041", LEGAL]), SCAN_DIRECTORY)!;
    assert.deepEqual(checklistGapOf(key, await loadChecklistsFor(key)), { sport: "Football", year: "2024", set: "Panini Prizm", reason: "number_missing" });
  });

  it("a # read off the front only is never why we ask: the back is where the # lives", async () => {
    const key = scanSetKey(read(["JAYDEN DANIELS", "WASHINGTON COMMANDERS", "PRIZM", "#9041"], [LEGAL]), SCAN_DIRECTORY)!;
    assert.equal(key.cardNumber, "");
    assert.equal(checklistGapOf(key, await loadChecklistsFor(key)), null);
  });

  it("no year, no set, or a slab: nothing to ask for", () => {
    assert.equal(scanSetKey(read(["JAYDEN DANIELS", "WASHINGTON COMMANDERS"], ["NO. 12"]), SCAN_DIRECTORY), null);
    assert.equal(checklistGapOf(null, []), null);
  });

  it("a set name is a name: never a sentence, a long number or anything else", () => {
    assert.equal(gapSetName("Panini Absolute"), "Panini Absolute");
    assert.equal(gapSetName("Topps Allen & Ginter"), "Topps Allen & Ginter");
    assert.equal(gapSetName("cert 12345678"), "");
    assert.equal(gapSetName("the quick brown fox jumps over the lazy dog"), "");
    assert.equal(gapSetName("<script>"), "");
    assert.equal(gapSetName(42), "");
  });

  it("a gap from a body keeps four fields and drops everything else", () => {
    const gap = checklistGapFrom({ sport: "Football", year: "2024", set: "Panini Absolute", reason: "no_checklist", player: "Jayden Daniels", userId: "u1", lines: ["x"], cardNumber: "105" });
    assert.deepEqual(gap, { sport: "Football", year: "2024", set: "Panini Absolute", reason: "no_checklist" });
    assert.equal(checklistGapFrom({ sport: "Football", year: "24", set: "Panini Absolute", reason: "no_checklist" }), null);
    assert.equal(checklistGapFrom({ sport: "Football", year: "2024", set: "Panini Absolute", reason: "other" }), null);
    assert.equal(checklistGapFrom({ sport: "Chess", year: "2024", set: "Panini Absolute", reason: "no_checklist" })?.sport, "");
  });
});

describe("asking never blocks the scan", () => {
  const GAP: ChecklistGap = { sport: "Football", year: "2024", set: "Panini Absolute", reason: "no_checklist" };

  it("the queue returns before the request starts, and sends it afterwards", async () => {
    const sent: ChecklistGap[] = [];
    const queue = gapQueue(async (gap) => {
      sent.push(gap);
    });
    queue(GAP);
    assert.deepEqual(sent, [], "nothing was sent while the scan's own code was still running");
    await sleep(5);
    assert.deepEqual(sent, [GAP]);
  });

  it("a request that never answers, fails or throws changes nothing for the scan", async () => {
    gapQueue(() => new Promise(() => {}))(GAP);
    gapQueue(async () => {
      throw new Error("offline");
    })(GAP);
    gapQueue(() => {
      throw new Error("no fetch");
    })(GAP);
    await sleep(5);
  });

  it("one set is asked for once a session, and no gap sends nothing", async () => {
    let count = 0;
    const queue = gapQueue(async () => {
      count += 1;
    });
    queue(GAP);
    queue({ ...GAP });
    queue({ ...GAP, set: "PANINI  absolute" });
    queue(null);
    await sleep(5);
    assert.equal(count, 1);
  });

  it("the scan's answer comes back while the cache is still hanging: the wait is capped", async () => {
    const started = Date.now();
    const result = await matchScan(ABSOLUTE, {
      directory: SCAN_DIRECTORY,
      search: async () => [],
      products: async () => [],
      checklists: (card) => loadChecklistsFor(card, { cache: () => new Promise(() => {}), cacheWaitMs: 40 }),
      signal: new AbortController().signal,
    });
    assert.ok(Date.now() - started < 1000, "never waits on a cache that hangs");
    assert.equal(result?.matches[0]?.setBrand, "Panini Absolute", "the card still shows with what it printed");
    assert.ok(CACHE_WAIT_MS <= 2000);
  });
});

describe("the hub's ask, after a scan has its answer", () => {
  // One sender for the session, as the hub has one.
  const sent: ChecklistGap[] = [];
  const send = async (gap: ChecklistGap) => void sent.push(gap);

  it("a set the store has is never asked for, even when the scan loaded nothing itself", async () => {
    await askForChecklist(PRIZM, [], send);
    await sleep(5);
    assert.deepEqual(sent, []);
  });

  it("a set the store doesn't have is asked for once, with four fields", async () => {
    await askForChecklist(CHRONICLES, [], send);
    await askForChecklist(CHRONICLES, [], send);
    await sleep(5);
    assert.deepEqual(sent, [{ sport: "Football", year: "2024", set: "Panini Chronicles", reason: "no_checklist" }]);
  });
});

describe("loadChecklistsFor also reads the cache", () => {
  const ABSOLUTE_KEY = { years: ["2024"], setBrand: "Panini Absolute", sport: "Football" };
  const MISSING_KEY = { years: ["2024"], setBrand: "Panini Chronicles", sport: "Football" };

  it("a set the store has a file for never asks the cache", async () => {
    let asked = 0;
    const lists = await loadChecklistsFor({ years: ["2024"], setBrand: "Panini Prizm", sport: "Football" }, {
      cache: async () => {
        asked += 1;
        return [];
      },
    });
    assert.equal(asked, 0);
    assert.equal(lists.length, 1);
  });

  it("a set the store has none for is read from the cache, and its player is looked up like any other", async () => {
    const lists = await loadChecklistsFor(MISSING_KEY, { cache: async () => [cachedChronicles()] });
    assert.equal(lists.length, 1);
    assert.equal(playersAt(lists, { yearLabel: "2024", setBrand: "Panini Chronicles", cardNumber: "105", sport: "Football" })[0]?.player, "Tobias Okonkwo");
  });

  it("the cache's other products never ride along: only this year, set and sport", async () => {
    const other = { ...cachedAbsolute(), yearLabel: "2020", product: "Panini Phoenix" };
    const lastYear = { ...cachedAbsolute(), yearLabel: "2019" };
    const hoops = { ...cachedAbsolute(), yearLabel: "2020", sport: "Basketball" };
    assert.deepEqual(await loadChecklistsFor({ years: ["2020"], setBrand: "Panini Absolute Football", sport: "Football" }, { cache: async () => [other, lastYear, hoops] }), []);
  });

  it("a cache that fails, or whose table is not there yet, is an empty list", async () => {
    assert.deepEqual(await loadChecklistsFor({ ...ABSOLUTE_KEY, years: ["2023"] }, { cache: async () => Promise.reject(new Error("relation does not exist")) }), []);
  });

  it("a cache that answers late is not waited for", async () => {
    const started = Date.now();
    const lists = await loadChecklistsFor({ ...ABSOLUTE_KEY, years: ["2022"] }, { cache: () => sleep(400).then(() => [cachedAbsolute()]), cacheWaitMs: 30 });
    assert.deepEqual(lists, []);
    assert.ok(Date.now() - started < 300);
  });

  it("with no cache reader, the store alone answers, as before", async () => {
    assert.deepEqual(await loadChecklistsFor(MISSING_KEY), []);
  });

  it("a cached row is checked field by field", () => {
    const good = checklistProductFromCache(JSON.parse(JSON.stringify(cachedAbsolute())));
    assert.equal(good?.sections[0].cards[0][1], "Tobias Okonkwo");
    assert.equal(checklistProductFromCache({ sport: "Football", yearLabel: "2024", product: "Panini Absolute", sections: [] }), null);
    assert.equal(checklistProductFromCache({ sport: "Football", yearLabel: "soon", product: "Panini Absolute", sections: [{ name: "Base", cards: [["1", "A B", -1]] }] }), null);
    const messy = checklistProductFromCache({ sport: "Football", yearLabel: "2024", product: "Panini Absolute", teams: ["Bears"], sections: [{ name: "Base", cards: [["1", "A B", 7], ["", "No Number", 0], "junk", [2, 3, 4]] }] });
    assert.deepEqual(messy?.sections[0].cards, [["1", "A B", -1]]);
    assert.equal(checklistProductFromCache(null), null);
  });
});

describe("the routes: text only, and never a reason for a scan to fail", () => {
  const base = { enabled: () => true, userId: async () => "user-123e4567", allow: async () => true };
  const post = (body: unknown) => new Request("https://slabhold.app/api/scan/checklist-gap", { method: "POST", body: JSON.stringify(body) });
  const BODY = { sport: "Football", year: "2024", set: "Panini Absolute", reason: "no_checklist", player: "Jayden Daniels", lines: ["JAYDEN DANIELS"], userId: "user-123e4567", cardNumber: "105", cert: "12345678" };

  it("the log line and the stored row hold the set, year, sport and reason, and nothing else", async () => {
    const logged: string[] = [];
    const stored: unknown[] = [];
    const response = await respondChecklistGap(post(BODY), { ...base, log: (gap) => logged.push(gapLogLine(gap)), store: async (gap) => void stored.push(gap) });
    assert.deepEqual(await response.json(), { ok: true, queued: true });
    assert.deepEqual(stored, [{ sport: "Football", year: "2024", set: "Panini Absolute", reason: "no_checklist" }]);
    assert.equal(logged[0], '[checklist-gap] {"sport":"Football","year":"2024","set":"Panini Absolute","reason":"no_checklist"}');
    for (const secret of ["user-123e4567", "Jayden", "DANIELS", "105", "12345678", "lines", "player"]) {
      assert.ok(!logged[0].includes(secret), `the log never carries ${secret}`);
      assert.ok(!JSON.stringify(stored).includes(secret), `the row never carries ${secret}`);
    }
  });

  it("the queue table not being there yet is still ok: logged, not queued", async () => {
    let logged = 0;
    const response = await respondChecklistGap(post(BODY), { ...base, log: () => void (logged += 1), store: async () => Promise.reject(new Error("relation does not exist")) });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true, queued: false });
    assert.equal(logged, 1);
  });

  it("signed out, switched off, too fast or not a gap: refused, nothing logged", async () => {
    let logged = 0;
    const deps = { ...base, log: () => void (logged += 1), store: async () => {} };
    assert.equal((await respondChecklistGap(post(BODY), { ...deps, userId: async () => null })).status, 401);
    assert.equal((await respondChecklistGap(post(BODY), { ...deps, enabled: () => false })).status, 404);
    assert.equal((await respondChecklistGap(post(BODY), { ...deps, allow: async () => false })).status, 429);
    assert.equal((await respondChecklistGap(post({ set: "x" }), deps)).status, 400);
    assert.equal(logged, 0);
  });

  const get = (query: string) => new Request(`https://slabhold.app/api/scan/checklists?${query}`);

  it("the cache read answers with checked rows, and with none when the table is not there", async () => {
    const asked: unknown[] = [];
    const ok = await respondCachedChecklists(get("years=2024,2023&set=Panini%20Absolute&sport=Football"), {
      ...base,
      read: async (card) => {
        asked.push(card);
        return [JSON.parse(JSON.stringify(cachedAbsolute())), { junk: true }];
      },
    });
    assert.deepEqual(asked, [{ years: ["2024", "2023"], setBrand: "Panini Absolute", sport: "Football" }]);
    const body = (await ok.json()) as { products: ChecklistProduct[] };
    assert.equal(body.products.length, 1);
    assert.equal(body.products[0].product, "Panini Absolute");
    const missing = await respondCachedChecklists(get("years=2024&set=Panini%20Absolute&sport=Football"), { ...base, read: async () => Promise.reject(new Error("relation does not exist")) });
    assert.deepEqual(await missing.json(), { products: [] });
  });

  it("a cache read needs a real year and set, and a signed-in collector", async () => {
    const deps = { ...base, read: async () => [] };
    assert.equal((await respondCachedChecklists(get("years=soon&set=Panini%20Absolute"), deps)).status, 400);
    assert.equal((await respondCachedChecklists(get("years=2024&set=%3Cscript%3E"), deps)).status, 400);
    assert.equal((await respondCachedChecklists(get("years=2024&set=Panini%20Absolute&sport=x1"), deps)).status, 400);
    assert.equal((await respondCachedChecklists(get("years=2024&set=Panini%20Absolute"), { ...deps, userId: async () => null })).status, 401);
  });
});

describe("the SQL is an unapplied file with text only", () => {
  const sql = readFileSync(new URL("../../supabase/migrations/20261129210000_checklist_gaps_and_cache.sql", import.meta.url), "utf8");

  it("is marked unapplied on its first line", () => {
    assert.ok(sql.startsWith("-- UNAPPLIED. Needs review before running."));
  });

  it("has no user id, photo, image or read-lines column, and is service role only", () => {
    const code = sql.split("\n").filter((line) => !line.trim().startsWith("--")).join("\n");
    for (const word of ["user_id", "auth.uid", "photo", "image", "lines", "cert", "player_name"]) assert.ok(!code.includes(word), word);
    assert.ok(code.includes("revoke all on public.checklist_gaps from anon, authenticated"));
    assert.ok(code.includes("revoke all on public.checklist_cache from anon, authenticated"));
    assert.equal((code.match(/enable row level security/g) ?? []).length, 2);
  });

  it("has a timestamp of its own", () => {
    const stamps = readdirSync(new URL("../../supabase/migrations/", import.meta.url)).map((file) => file.slice(0, 14));
    assert.equal(stamps.filter((stamp) => stamp === "20261129210000").length, 1);
  });
});
