import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { aiCheckSettings } from "./ai-check-settings";
import {
  AI_DEFAULT_MODEL,
  AI_LEDGER_SUBJECT,
  AI_MAX_OUTPUT_TOKENS,
  AI_MONTHLY_CAP_CEILING_USD,
  AI_USER_DAY_BUCKET,
  aiCostMicro,
  aiMonthStart,
  aiMonthlyCapMicro,
  aiPriceFor,
  aiWorstCaseMicro,
  reserveAiSpend,
  settleAiSpend,
  type LedgerStore,
} from "./ai-spend";
import { allowsAfterLostWrite, failsClosedOnError } from "../comps/rate-limit-loop";

const NOW = Date.parse("2026-12-10T15:00:00Z");
const CAP = 100_000_000;

/** A month's counters in memory, with switches to make reads or writes fail. */
function ledger(start: Record<string, number> = {}) {
  const rows = new Map<string, number>(Object.entries(start));
  const state = { readFails: false, writeFails: false, lostWrites: 0, writes: 0 };
  const store: LedgerStore = {
    async read(counter, month) {
      if (state.readFails) return { value: null, error: "down" };
      return { value: rows.get(`${counter}@${month}`) ?? null };
    },
    async set(counter, month, from, to) {
      if (state.writeFails) return { ok: false, conflict: false };
      if (state.lostWrites > 0) {
        state.lostWrites -= 1;
        return { ok: false, conflict: true };
      }
      const key = `${counter}@${month}`;
      if ((rows.get(key) ?? null) !== from) return { ok: false, conflict: true };
      rows.set(key, to);
      state.writes += 1;
      return { ok: true };
    },
  };
  const month = aiMonthStart(NOW);
  return { store, state, spent: () => rows.get(`usd_micro@${month}`) ?? 0, calls: () => rows.get(`calls@${month}`) ?? 0, rows };
}

describe("the photo check's settings", () => {
  it("is off unless the switch is exactly 1 and a key is set", () => {
    assert.equal(aiCheckSettings({}).on, false);
    assert.equal(aiCheckSettings({ ANTHROPIC_API_KEY: "fake-key-for-tests" }).on, false);
    assert.equal(aiCheckSettings({ SCAN_AI_CHECK: "1" }).on, false);
    assert.equal(aiCheckSettings({ SCAN_AI_CHECK: "true", ANTHROPIC_API_KEY: "fake-key-for-tests" }).on, false);
    assert.equal(aiCheckSettings({ SCAN_AI_CHECK: "1", ANTHROPIC_API_KEY: "  " }).on, false);
    assert.equal(aiCheckSettings({ SCAN_AI_CHECK: "1", ANTHROPIC_API_KEY: "fake-key-for-tests" }).on, true);
    // A cap of nothing is off too.
    assert.equal(aiCheckSettings({ SCAN_AI_CHECK: "1", ANTHROPIC_API_KEY: "fake-key-for-tests", SCAN_AI_MONTHLY_CAP_USD: "0" }).on, false);
  });

  it("the model is one setting, with a default", () => {
    assert.equal(aiCheckSettings({}).model, AI_DEFAULT_MODEL);
    assert.equal(aiCheckSettings({ SCAN_AI_MODEL: " claude-sonnet-5-5 " }).model, "claude-sonnet-5-5");
  });

  it("the cap is $100 a month, and a setting can lower it but never raise it", () => {
    assert.equal(AI_MONTHLY_CAP_CEILING_USD, 100);
    assert.equal(aiMonthlyCapMicro(undefined), CAP);
    assert.equal(aiMonthlyCapMicro(""), CAP);
    assert.equal(aiMonthlyCapMicro("40"), 40_000_000);
    assert.equal(aiMonthlyCapMicro("500"), CAP);
    assert.equal(aiMonthlyCapMicro("-5"), 0);
    assert.equal(aiMonthlyCapMicro("lots"), CAP);
  });
});

describe("what a photo check costs", () => {
  it("counts a call from the model's own token counts, at its list price", () => {
    // $4 in and $20 out per million tokens: 3,000 in and 500 out is 1.2 + 1.0 cents.
    assert.equal(aiCostMicro("claude-opus-5-5", { inputTokens: 3000, outputTokens: 500 }), 22_000);
    assert.equal(aiCostMicro("claude-sonnet-5-5", { inputTokens: 3000, outputTokens: 500 }), 11_000);
    assert.equal(aiCostMicro("claude-haiku-5-5", { inputTokens: 3000, outputTokens: 500 }), 550);
  });

  it("a model with no price here is counted at the dearest one, so the cap trips early", () => {
    assert.deepEqual(aiPriceFor("some-new-model"), aiPriceFor("claude-fable-5-2"));
    assert.ok(aiCostMicro("some-new-model", { inputTokens: 1000, outputTokens: 1000 }) > aiCostMicro("claude-opus-5-5", { inputTokens: 1000, outputTokens: 1000 }));
  });

  it("the worst case covers the dearest image, the words and every output token allowed", () => {
    const worst = aiWorstCaseMicro("claude-opus-5-5", 4000);
    assert.equal(worst, (4784 + 2000 + 200) * 4 + AI_MAX_OUTPUT_TOKENS * 20);
    assert.ok(worst < 100_000, "under ten cents a call at the very worst");
  });

  it("the month is the UTC calendar month", () => {
    assert.equal(aiMonthStart(NOW), "2026-12-01T00:00:00.000Z");
    assert.equal(aiMonthStart(Date.parse("2026-12-31T23:59:59Z")), "2026-12-01T00:00:00.000Z");
    assert.equal(aiMonthStart(Date.parse("2027-01-01T00:00:00Z")), "2027-01-01T00:00:00.000Z");
  });
});

describe("the month's running total and its cap", () => {
  it("sets a call's worst case aside, then corrects it to what the call cost and counts the call", async () => {
    const month = ledger();
    const held = await reserveAiSpend(month.store, { now: NOW, capMicro: CAP, worstCaseMicro: 64_000 });
    assert.deepEqual(held, { ok: true, month: "2026-12-01T00:00:00.000Z", reservedMicro: 64_000 });
    assert.equal(month.spent(), 64_000);
    await settleAiSpend(month.store, held as { month: string; reservedMicro: number }, { costMicro: 21_500, called: true });
    assert.equal(month.spent(), 21_500);
    assert.equal(month.calls(), 1);
  });

  it("a call that never reached the model costs nothing and isn't counted", async () => {
    const month = ledger({ [`usd_micro@${aiMonthStart(NOW)}`]: 5_000_000, [`calls@${aiMonthStart(NOW)}`]: 250 });
    const held = await reserveAiSpend(month.store, { now: NOW, capMicro: CAP, worstCaseMicro: 64_000 });
    assert.ok(held.ok);
    await settleAiSpend(month.store, held, { costMicro: 0, called: false });
    assert.equal(month.spent(), 5_000_000);
    assert.equal(month.calls(), 250);
  });

  it("stops at the cap: a call whose worst case would pass it is never made", async () => {
    const month = ledger({ [`usd_micro@${aiMonthStart(NOW)}`]: CAP - 50_000 });
    assert.deepEqual(await reserveAiSpend(month.store, { now: NOW, capMicro: CAP, worstCaseMicro: 64_000 }), { ok: false, reason: "cap" });
    assert.equal(month.spent(), CAP - 50_000, "nothing was added");
    // Exactly to the cap still fits; a cent over does not.
    assert.ok((await reserveAiSpend(month.store, { now: NOW, capMicro: CAP, worstCaseMicro: 50_000 })).ok);
    assert.deepEqual(await reserveAiSpend(month.store, { now: NOW, capMicro: CAP, worstCaseMicro: 1 }), { ok: false, reason: "cap" });
  });

  it("a new month starts from nothing", async () => {
    const month = ledger({ [`usd_micro@${aiMonthStart(NOW)}`]: CAP });
    assert.deepEqual(await reserveAiSpend(month.store, { now: NOW, capMicro: CAP, worstCaseMicro: 64_000 }), { ok: false, reason: "cap" });
    const january = await reserveAiSpend(month.store, { now: Date.parse("2027-01-02T00:00:00Z"), capMicro: CAP, worstCaseMicro: 64_000 });
    assert.deepEqual(january, { ok: true, month: "2027-01-01T00:00:00.000Z", reservedMicro: 64_000 });
  });

  it("blocks the call when the total can't be read or written", async () => {
    const down = ledger();
    down.state.readFails = true;
    assert.deepEqual(await reserveAiSpend(down.store, { now: NOW, capMicro: CAP, worstCaseMicro: 64_000 }), { ok: false, reason: "error" });
    const stuck = ledger();
    stuck.state.writeFails = true;
    assert.deepEqual(await reserveAiSpend(stuck.store, { now: NOW, capMicro: CAP, worstCaseMicro: 64_000 }), { ok: false, reason: "error" });
    const racing = ledger();
    racing.state.lostWrites = 99;
    assert.deepEqual(await reserveAiSpend(racing.store, { now: NOW, capMicro: CAP, worstCaseMicro: 64_000 }), { ok: false, reason: "error" });
  });

  it("a lost write is read again, so two scans at once both count", async () => {
    const month = ledger();
    month.state.lostWrites = 2;
    assert.ok((await reserveAiSpend(month.store, { now: NOW, capMicro: CAP, worstCaseMicro: 64_000 })).ok);
    assert.equal(month.spent(), 64_000);
  });

  it("if the correction can't be written the worst case stays counted: over, never under", async () => {
    const month = ledger();
    const held = await reserveAiSpend(month.store, { now: NOW, capMicro: CAP, worstCaseMicro: 64_000 });
    assert.ok(held.ok);
    month.state.writeFails = true;
    await settleAiSpend(month.store, held, { costMicro: 20_000, called: true });
    assert.equal(month.spent(), 64_000);
  });

  it("with no cap left, or a call with no cost to hold, nothing goes out", async () => {
    const month = ledger();
    assert.deepEqual(await reserveAiSpend(month.store, { now: NOW, capMicro: 0, worstCaseMicro: 64_000 }), { ok: false, reason: "cap" });
    assert.deepEqual(await reserveAiSpend(month.store, { now: NOW, capMicro: CAP, worstCaseMicro: 0 }), { ok: false, reason: "cap" });
  });
});

describe("the photo check's other guards", () => {
  it("the per-collector daily bucket blocks when its store can't be read, or a write is lost", () => {
    assert.equal(AI_USER_DAY_BUCKET, "scan_ai_day");
    assert.equal(failsClosedOnError(AI_USER_DAY_BUCKET), true);
    assert.equal(allowsAfterLostWrite(AI_USER_DAY_BUCKET), false);
    // The others are as they were.
    assert.equal(failsClosedOnError("quick_comp_day"), true);
    assert.equal(failsClosedOnError("trawl"), false);
    assert.equal(allowsAfterLostWrite("requests"), true);
  });

  it("the ledger's subject is the one the daily prune leaves alone", async () => {
    const { readFileSync } = await import("node:fs");
    const rate = readFileSync("lib/comps/rate-limit.ts", "utf8");
    assert.match(rate, new RegExp(`ANON_PRUNE_KEEP_SUBJECT = "${AI_LEDGER_SUBJECT}"`));
    assert.match(rate, /lt\("window_start", cutoff\)\s*\.neq\("subject", ANON_PRUNE_KEEP_SUBJECT\)/);
  });
});
