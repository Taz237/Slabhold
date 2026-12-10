import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { respondAiCheck, type AiCheckRouteDeps, type AiModelInput, type AiModelReply } from "./ai-check-respond";
import { aiMonthStart, type LedgerStore } from "./ai-spend";

/**
 * The photo check's route, always with a fake model: no test here (or anywhere) calls the real
 * service, and no key is read.
 */

const url = "https://slabhold.test/api/scan/version";
const NOW = Date.parse("2026-12-10T15:00:00Z");
const MONTH = aiMonthStart(NOW);
const CAP = 100_000_000;

const CHECKLIST = [
  { name: "Base", serialRun: null },
  { name: "Silver", serialRun: null },
  { name: "Green", serialRun: null },
  { name: "Orange Pulsar", serialRun: 175 },
  { name: "Purple Pulsar", serialRun: 175 },
  { name: "Gold", serialRun: 10 },
];

const CARD = { playerName: "Fixture Player", sport: "Basketball", yearLabel: "2025-26", setBrand: "Panini Prizm", cardNumber: "103", insertName: "", serialRun: null, isAuto: false };

function ask(overrides: Record<string, unknown> = {}) {
  return { image: "data:image/jpeg;base64,QUJD", kind: "card", lines: ["FIXTURE PLAYER", "PRIZM"], card: CARD, choices: CHECKLIST, ...overrides };
}

function post(body: unknown) {
  return new Request(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
}

function memoryLedger(spent = 0) {
  const rows = new Map<string, number>(spent ? [[`usd_micro@${MONTH}`, spent]] : []);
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
  return { store, spent: () => rows.get(`usd_micro@${MONTH}`) ?? 0, calls: () => rows.get(`calls@${MONTH}`) ?? 0 };
}

const reply = (version: string, confident = true, extra: Partial<Extract<AiModelReply, { kind: "reply" }>> = {}): AiModelReply => ({
  kind: "reply",
  text: JSON.stringify({ version, confident }),
  stopReason: "end_turn",
  usage: { inputTokens: 3000, outputTokens: 500 },
  ...extra,
});

function route(model: (input: AiModelInput) => Promise<AiModelReply>, overrides: Partial<AiCheckRouteDeps> = {}) {
  const seen: AiModelInput[] = [];
  const ledger = memoryLedger();
  const logs: unknown[] = [];
  const deps: AiCheckRouteDeps = {
    enabled: () => true,
    userId: async () => "viewer",
    allow: async () => true,
    checklist: async () => CHECKLIST,
    model: "claude-opus-5-5",
    capMicro: CAP,
    ledger: ledger.store,
    ask: async (input) => {
      seen.push(input);
      return model(input);
    },
    now: () => NOW,
    log: (event) => logs.push(event),
    ...overrides,
  };
  return { deps, seen, ledger, logs };
}

async function outcome(response: Response) {
  return { status: response.status, body: await response.json() };
}

describe("POST /api/scan/version (the photo check)", () => {
  it("switched off: the route isn't there, and the model is never called", async () => {
    const { deps, seen, ledger } = route(async () => reply("Silver"), { enabled: () => false });
    const response = await respondAiCheck(post(ask()), deps);
    assert.equal(response.status, 404);
    assert.equal(seen.length, 0);
    assert.equal(ledger.spent(), 0);
  });

  it("needs a signed-in collector, and a whole request", async () => {
    const signedOut = route(async () => reply("Silver"), { userId: async () => null });
    assert.equal((await respondAiCheck(post(ask()), signedOut.deps)).status, 401);
    const { deps, seen } = route(async () => reply("Silver"));
    assert.equal((await respondAiCheck(post({}), deps)).status, 400);
    assert.equal((await respondAiCheck(post(ask({ image: null })), deps)).status, 400);
    assert.equal((await respondAiCheck(new Request(url, { method: "POST", body: "nope" }), deps)).status, 400);
    assert.equal(seen.length + signedOut.seen.length, 0);
  });

  it("a confident pick from the list settles the version", async () => {
    const { deps, seen, ledger, logs } = route(async () => reply("Silver"));
    const response = await respondAiCheck(post(ask()), deps);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.deepEqual(await outcome(response), { status: 200, body: { status: "settled", version: { name: "Silver", serialRun: null } } });
    // One call, given the photo, the card and only the list.
    assert.equal(seen.length, 1);
    assert.deepEqual(seen[0].image, { mediaType: "image/jpeg", data: "QUJD" });
    assert.equal(seen[0].model, "claude-opus-5-5");
    assert.deepEqual(seen[0].schema.properties.version.enum, ["Base", "Silver", "Green", "Orange Pulsar", "Purple Pulsar", "Gold", "Not sure"]);
    assert.match(seen[0].text, /Player: Fixture Player/);
    assert.doesNotMatch(seen[0].text, /viewer/);
    // The month's total is what the call cost (3,000 in, 500 out on Opus 5.5), and the call is counted.
    assert.equal(ledger.spent(), 22_000);
    assert.equal(ledger.calls(), 1);
    assert.deepEqual(logs, [{ outcome: "settled", model: "claude-opus-5-5", choices: 6, ms: 0, costMicro: 22_000 }]);
  });

  it("'Not sure' falls back to Which version?", async () => {
    const { deps, ledger } = route(async () => reply("Not sure"));
    assert.deepEqual(await outcome(await respondAiCheck(post(ask()), deps)), { status: 200, body: { status: "open", reason: "not_sure" } });
    const unsure = route(async () => reply("Silver", false));
    assert.deepEqual(await outcome(await respondAiCheck(post(ask()), unsure.deps)), { status: 200, body: { status: "open", reason: "not_sure" } });
    // A call that answered is still paid for.
    assert.equal(ledger.spent(), 22_000);
  });

  it("an answer that isn't on the list, or isn't the JSON asked for, falls back", async () => {
    const invented = route(async () => reply("Mojo Prizm"));
    assert.deepEqual(await outcome(await respondAiCheck(post(ask()), invented.deps)), { status: 200, body: { status: "open", reason: "not_on_list" } });
    const prose = route(async () => ({ kind: "reply", text: "This looks like a Silver Prizm.", stopReason: "end_turn", usage: { inputTokens: 3000, outputTokens: 500 } }));
    assert.deepEqual(await outcome(await respondAiCheck(post(ask()), prose.deps)), { status: 200, body: { status: "open", reason: "error" } });
  });

  it("never turns an open version into Base, and never a numbered version the phone read no serial for", async () => {
    const base = route(async () => reply("Base"));
    assert.deepEqual(await outcome(await respondAiCheck(post(ask()), base.deps)), { status: 200, body: { status: "open", reason: "base" } });
    const gold = route(async () => reply("Gold"));
    assert.deepEqual(await outcome(await respondAiCheck(post(ask()), gold.deps)), { status: 200, body: { status: "open", reason: "numbered" } });
  });

  it("a serial two versions share: only those two are offered, and a confident pick settles", async () => {
    const { deps, seen } = route(async () => reply("Orange Pulsar"));
    const response = await respondAiCheck(post(ask({ card: { ...CARD, serialRun: 175 } })), deps);
    assert.deepEqual(await outcome(response), { status: 200, body: { status: "settled", version: { name: "Orange Pulsar", serialRun: 175 } } });
    assert.deepEqual(seen[0].schema.properties.version.enum, ["Orange Pulsar", "Purple Pulsar", "Not sure"]);
  });

  it("an error from the service falls back, and costs nothing", async () => {
    const { deps, ledger } = route(async () => ({ kind: "rejected", status: 529 }));
    assert.deepEqual(await outcome(await respondAiCheck(post(ask()), deps)), { status: 200, body: { status: "open", reason: "error" } });
    assert.equal(ledger.spent(), 0);
    assert.equal(ledger.calls(), 0);
  });

  it("a dropped connection falls back, with the worst case still counted", async () => {
    const { deps, ledger } = route(async () => {
      throw new Error("socket hang up");
    });
    assert.deepEqual(await outcome(await respondAiCheck(post(ask()), deps)), { status: 200, body: { status: "open", reason: "error" } });
    assert.ok(ledger.spent() > 22_000);
    assert.equal(ledger.calls(), 1);
  });

  it("a timeout falls back: the call is cut off and nothing is waited on", async () => {
    const { deps, seen } = route(
      (input) =>
        new Promise<AiModelReply>((_, reject) => {
          input.signal.addEventListener("abort", () => reject(new Error("aborted")));
        }),
      { timeoutMs: 10 },
    );
    assert.deepEqual(await outcome(await respondAiCheck(post(ask()), deps)), { status: 200, body: { status: "open", reason: "timeout" } });
    assert.equal(seen[0].signal.aborted, true);
  });

  it("a reply cut off or declined is not an answer", async () => {
    const cut = route(async () => reply("Silver", true, { stopReason: "max_tokens" }));
    assert.deepEqual(await outcome(await respondAiCheck(post(ask()), cut.deps)), { status: 200, body: { status: "open", reason: "error" } });
    const declined = route(async () => reply("Silver", true, { stopReason: "refusal" }));
    assert.deepEqual(await outcome(await respondAiCheck(post(ask()), declined.deps)), { status: 200, body: { status: "open", reason: "error" } });
  });

  it("the month's cap falls back: at $100 the model is not called", async () => {
    const full = memoryLedger(CAP - 1_000);
    const { deps, seen } = route(async () => reply("Silver"), { ledger: full.store });
    assert.deepEqual(await outcome(await respondAiCheck(post(ask()), deps)), { status: 200, body: { status: "open", reason: "cap" } });
    assert.equal(seen.length, 0);
    assert.equal(full.spent(), CAP - 1_000);
  });

  it("no ledger to count in, or one that can't be read: the model is not called", async () => {
    const none = route(async () => reply("Silver"), { ledger: null });
    assert.deepEqual(await outcome(await respondAiCheck(post(ask()), none.deps)), { status: 200, body: { status: "open", reason: "error" } });
    const down = route(async () => reply("Silver"), { ledger: { read: async () => ({ value: null, error: "down" }), set: async () => ({ ok: true }) } });
    assert.deepEqual(await outcome(await respondAiCheck(post(ask()), down.deps)), { status: 200, body: { status: "open", reason: "error" } });
    assert.equal(none.seen.length + down.seen.length, 0);
  });

  it("a collector past the daily limit falls back, with no call", async () => {
    const { deps, seen } = route(async () => reply("Silver"), { allow: async () => false });
    assert.deepEqual(await outcome(await respondAiCheck(post(ask()), deps)), { status: 200, body: { status: "open", reason: "limit" } });
    const broken = route(async () => reply("Silver"), {
      allow: async () => {
        throw new Error("store down");
      },
    });
    assert.deepEqual(await outcome(await respondAiCheck(post(ask()), broken.deps)), { status: 200, body: { status: "open", reason: "limit" } });
    assert.equal(seen.length + broken.seen.length, 0);
  });

  it("slabs follow the label: a slab's read is never sent to the model", async () => {
    const { deps, seen } = route(async () => reply("Silver"));
    const slab = ask({ lines: ["PSA", "2025 PANINI PRIZM #103", "FIXTURE PLAYER", "GEM MT 10", "12345678"] });
    assert.deepEqual(await outcome(await respondAiCheck(post(slab), deps)), { status: 200, body: { status: "open", reason: "not_eligible" } });
    assert.equal((await respondAiCheck(post(ask({ kind: "slab" })), deps)).status, 400);
    assert.equal(seen.length, 0);
  });

  it("only versions our own checklist has reach the model; with no list of ours nothing is asked", async () => {
    const { deps, seen } = route(async () => reply("Silver"));
    const padded = ask({ choices: [...CHECKLIST, { name: "Made Up Shimmer", serialRun: null }] });
    await respondAiCheck(post(padded), deps);
    assert.ok(!seen[0].schema.properties.version.enum.includes("Made Up Shimmer"));
    const noList = route(async () => reply("Silver"), { checklist: async () => [] });
    assert.deepEqual(await outcome(await respondAiCheck(post(ask()), noList.deps)), { status: 200, body: { status: "open", reason: "not_eligible" } });
    const unknownCard = route(async () => reply("Silver"));
    assert.deepEqual(await outcome(await respondAiCheck(post(ask({ card: { ...CARD, setBrand: "" } })), unknownCard.deps)), { status: 200, body: { status: "open", reason: "not_eligible" } });
    assert.equal(noList.seen.length + unknownCard.seen.length, 0);
  });

  it("the key never appears in code: it is read from the server's environment only", () => {
    const server = readFileSync("lib/scan/ai-check-server.ts", "utf8");
    assert.match(server, /^import "server-only";/);
    assert.doesNotMatch(server, /sk-ant-/);
    const settings = readFileSync("lib/scan/ai-check-settings.ts", "utf8");
    assert.match(settings, /env\.ANTHROPIC_API_KEY/);
    assert.doesNotMatch(settings, /NEXT_PUBLIC/);
    // The route is the switch's only way in: off by default.
    assert.match(readFileSync("app/api/scan/version/route.ts", "utf8"), /respondAiCheck\(request, serverAiCheckDeps\(getAuthUserId\)\)/);
  });
});
