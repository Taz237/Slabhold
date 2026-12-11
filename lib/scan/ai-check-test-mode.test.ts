import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { hasTeamBadge } from "@/lib/social/team-badge";
import { respondAiCheck, type AiCheckRouteDeps, type AiModelInput, type AiModelReply } from "./ai-check-respond";
import { aiCheckFor, aiCheckSettings } from "./ai-check-settings";
import { aiMonthStart, type LedgerStore } from "./ai-spend";
import { respondLiveSolds } from "./live-solds-respond";

/**
 * The photo check's test-only mode: SCAN_AI_CHECK=test runs it for the Slabhold team's accounts
 * (the team badge list) and nobody else. Always a fake model and a fake key: nothing here calls
 * the real service, and no real account is read.
 */

const KEY = { ANTHROPIC_API_KEY: "fake-key-for-tests" };
const NOW = Date.parse("2026-12-10T15:00:00Z");
const MONTH = aiMonthStart(NOW);
const CHECKLIST = [
  { name: "Base", serialRun: null },
  { name: "Silver", serialRun: null },
  { name: "Green", serialRun: null },
];
const CARD = { playerName: "Fixture Player", sport: "Basketball", yearLabel: "2025-26", setBrand: "Panini Prizm", cardNumber: "103", insertName: "", serialRun: null, isAuto: false };
const USERNAMES: Record<string, string> = { "team-id": "DonnieTaz", "regular-id": "fixturecollector" };
/** The team check as the server wires it: a username lookup, then the team badge list. */
const isTeam = async (userId: string) => hasTeamBadge(USERNAMES[userId] ?? null);

function post(url: string, body: unknown) {
  return new Request(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
}
const versionPost = () => post("https://slabhold.test/api/scan/version", { image: "data:image/jpeg;base64,QUJD", kind: "card", lines: ["FIXTURE PLAYER", "PRIZM"], card: CARD, choices: CHECKLIST });

function memoryLedger() {
  const rows = new Map<string, number>();
  const store: LedgerStore = {
    async read(counter, month) {
      return { value: rows.get(`${counter}@${month}`) ?? null };
    },
    async set(counter, month, from, to) {
      const key = `${counter}@${month}`;
      if ((rows.get(key) ?? null) !== from) return { ok: false, conflict: true };
      rows.set(key, to);
      return { ok: true };
    },
  };
  return { store, spent: () => rows.get(`usd_micro@${MONTH}`) ?? 0 };
}

/** The version route wired the way the server wires it, from the env given, with a fake model. */
function versionRoute(env: Record<string, string>, userId: string | null, overrides: Partial<AiCheckRouteDeps> = {}) {
  const settings = aiCheckSettings(env);
  const seen: AiModelInput[] = [];
  const lookups: string[] = [];
  const ledger = memoryLedger();
  const deps: AiCheckRouteDeps = {
    enabled: () => settings.mode !== "off",
    userId: async () => userId,
    allowedUser: (id) =>
      aiCheckFor(id, settings, async (who) => {
        lookups.push(who);
        return isTeam(who);
      }),
    allow: async () => true,
    checklist: async () => CHECKLIST,
    model: settings.model,
    capMicro: settings.capMicro,
    ledger: ledger.store,
    ask: async (input): Promise<AiModelReply> => {
      seen.push(input);
      return { kind: "reply", text: JSON.stringify({ version: "Silver", confident: true }), stopReason: "end_turn", usage: { inputTokens: 3000, outputTokens: 500 } };
    },
    now: () => NOW,
    ...overrides,
  };
  return { deps, seen, ledger, lookups };
}

describe("the photo check's switch: off, test or everyone", () => {
  it("reads the mode: 1 is everyone, test is the team, anything else is off", () => {
    assert.equal(aiCheckSettings({ ...KEY, SCAN_AI_CHECK: "1" }).mode, "all");
    assert.equal(aiCheckSettings({ ...KEY, SCAN_AI_CHECK: "test" }).mode, "test");
    for (const value of [undefined, "", "0", "true", "on", "TEST", "Test", " test", "tests", "2"]) {
      assert.equal(aiCheckSettings({ ...KEY, ...(value === undefined ? {} : { SCAN_AI_CHECK: value }) }).mode, "off", String(value));
    }
  });

  it("test mode needs the key and a cap, the same as on", () => {
    assert.equal(aiCheckSettings({ SCAN_AI_CHECK: "test" }).mode, "off");
    assert.equal(aiCheckSettings({ SCAN_AI_CHECK: "test", ANTHROPIC_API_KEY: "  " }).mode, "off");
    assert.equal(aiCheckSettings({ ...KEY, SCAN_AI_CHECK: "test", SCAN_AI_MONTHLY_CAP_USD: "0" }).mode, "off");
    assert.equal(aiCheckSettings({ ...KEY, SCAN_AI_CHECK: "test", SCAN_AI_MONTHLY_CAP_USD: "25" }).capMicro, 25_000_000);
  });

  it("`on` still means on for everyone: only 1 with a key", () => {
    assert.equal(aiCheckSettings({ ...KEY, SCAN_AI_CHECK: "1" }).on, true);
    assert.equal(aiCheckSettings({ ...KEY, SCAN_AI_CHECK: "test" }).on, false);
    assert.equal(aiCheckSettings({ ...KEY }).on, false);
  });

  it("who it runs for: everyone on 1 (no lookup), the team on test, nobody when off (no lookup)", async () => {
    const asked: string[] = [];
    const team = async (id: string) => {
      asked.push(id);
      return isTeam(id);
    };
    assert.equal(await aiCheckFor("regular-id", aiCheckSettings({ ...KEY, SCAN_AI_CHECK: "1" }), team), true);
    assert.equal(await aiCheckFor("regular-id", aiCheckSettings({ ...KEY }), team), false);
    assert.equal(await aiCheckFor("team-id", aiCheckSettings({ ...KEY }), team), false);
    assert.deepEqual(asked, []);
    const test = aiCheckSettings({ ...KEY, SCAN_AI_CHECK: "test" });
    assert.equal(await aiCheckFor("team-id", test, team), true);
    assert.equal(await aiCheckFor("regular-id", test, team), false);
    assert.equal(await aiCheckFor("no-profile-id", test, team), false);
    assert.equal(await aiCheckFor("", test, team), false);
  });

  it("a team lookup that fails is a no: the check stays off for that scan", async () => {
    const test = aiCheckSettings({ ...KEY, SCAN_AI_CHECK: "test" });
    assert.equal(
      await aiCheckFor("team-id", test, async () => {
        throw new Error("store down");
      }),
      false,
    );
  });
});

describe("POST /api/scan/version in test mode", () => {
  it("test, a team account: the model is called and its pick settles", async () => {
    const { deps, seen, ledger } = versionRoute({ ...KEY, SCAN_AI_CHECK: "test" }, "team-id");
    const response = await respondAiCheck(versionPost(), deps);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status: "settled", version: { name: "Silver", serialRun: null } });
    assert.equal(seen.length, 1);
    assert.ok(ledger.spent() > 0, "the spend is counted against the month's cap");
  });

  it("test, any other account: a 404 as if the route weren't there, no call and nothing spent", async () => {
    const { deps, seen, ledger } = versionRoute({ ...KEY, SCAN_AI_CHECK: "test" }, "regular-id");
    const response = await respondAiCheck(versionPost(), deps);
    assert.equal(response.status, 404);
    assert.equal(seen.length, 0);
    assert.equal(ledger.spent(), 0);
  });

  it("test, signed out: still a 401, and no call", async () => {
    const { deps, seen } = versionRoute({ ...KEY, SCAN_AI_CHECK: "test" }, null);
    assert.equal((await respondAiCheck(versionPost(), deps)).status, 401);
    assert.equal(seen.length, 0);
  });

  it("test keeps every limit: the daily allowance and the monthly cap still stop a team account", async () => {
    const limited = versionRoute({ ...KEY, SCAN_AI_CHECK: "test" }, "team-id", { allow: async () => false });
    assert.deepEqual(await (await respondAiCheck(versionPost(), limited.deps)).json(), { status: "open", reason: "limit" });
    assert.equal(limited.seen.length, 0);
    const capped = versionRoute({ ...KEY, SCAN_AI_CHECK: "test", SCAN_AI_MONTHLY_CAP_USD: "0.000001" }, "team-id");
    const body = await (await respondAiCheck(versionPost(), capped.deps)).json();
    assert.equal(body.status, "open");
    assert.equal(capped.seen.length, 0);
  });

  it("1: on for everyone as today, with no team lookup", async () => {
    const { deps, seen, lookups } = versionRoute({ ...KEY, SCAN_AI_CHECK: "1" }, "regular-id");
    assert.equal((await respondAiCheck(versionPost(), deps)).status, 200);
    assert.equal(seen.length, 1);
    assert.deepEqual(lookups, []);
  });

  it("off: a 404 for everyone as today, the team included, with no team lookup and no call", async () => {
    const envs: Record<string, string>[] = [{ ...KEY }, { ...KEY, SCAN_AI_CHECK: "0" }, { SCAN_AI_CHECK: "test" }];
    for (const env of envs) {
      for (const user of ["team-id", "regular-id"]) {
        const { deps, seen, lookups } = versionRoute(env, user);
        assert.equal((await respondAiCheck(versionPost(), deps)).status, 404);
        assert.equal(seen.length, 0);
        assert.deepEqual(lookups, []);
      }
    }
  });

  it("a route with no per-user check behaves as it always has", async () => {
    const { deps, seen } = versionRoute({ ...KEY, SCAN_AI_CHECK: "1" }, "regular-id", { allowedUser: undefined });
    assert.equal((await respondAiCheck(versionPost(), deps)).status, 200);
    assert.equal(seen.length, 1);
  });
});

describe("POST /api/scan/solds tells the phone to send a photo only for who the check runs for", () => {
  const plain = { matches: [], comp: { status: "none" }, query: null };
  const solds = (env: Record<string, string>, userId: string) =>
    respondLiveSolds(post("https://slabhold.test/api/scan/solds", { lines: ["X"] }), {
      enabled: () => true,
      userId: async () => userId,
      allow: async () => true,
      lookup: async () => ({ matches: [], comp: { status: "none" }, query: null }),
      photoCheck: (id) => aiCheckFor(id, aiCheckSettings(env), isTeam),
    }).then((response) => response.json());

  it("test: a team account is told, anyone else gets exactly today's answer (no photo leaves the phone)", async () => {
    assert.deepEqual(await solds({ ...KEY, SCAN_AI_CHECK: "test" }, "team-id"), { ...plain, photoCheck: true });
    assert.deepEqual(await solds({ ...KEY, SCAN_AI_CHECK: "test" }, "regular-id"), plain);
  });

  it("1 tells everyone; off tells no one", async () => {
    assert.deepEqual(await solds({ ...KEY, SCAN_AI_CHECK: "1" }, "regular-id"), { ...plain, photoCheck: true });
    assert.deepEqual(await solds({ ...KEY }, "team-id"), plain);
    assert.deepEqual(await solds({ ...KEY }, "regular-id"), plain);
  });

  it("both routes ask the same question of the same settings", () => {
    const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");
    assert.match(read("app/api/scan/solds/route.ts"), /photoCheck: aiCheckAllowedFor/);
    assert.match(read("lib/scan/ai-check-server.ts"), /allowedUser: aiCheckAllowedFor/);
    assert.match(read("lib/scan/ai-check-server.ts"), /aiCheckFor\(userId, aiCheckSettings\(\), isTeam\)/);
  });

  it(".env.example documents test mode, with no value set", () => {
    const example = readFileSync(join(process.cwd(), ".env.example"), "utf8");
    assert.match(example, /SCAN_AI_CHECK is "test"/);
    assert.match(example, /^# SCAN_AI_CHECK=$/m);
  });
});
