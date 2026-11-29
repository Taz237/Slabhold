import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  FIRST_SCAN_BODY,
  FIRST_SCAN_TITLE,
  firstScanPayload,
  firstScanSkip,
  runFirstScanReminders,
  type FirstScanStore,
} from "./first-scan";
import { DEFAULT_PREFS, type NotificationPrefs } from "./prefs";
import type { PushPayload } from "./payload";

const HOUR = 60 * 60 * 1000;
// 2026-11-29 15:00 UTC: 10:00 in New York.
const NOW = Date.parse("2026-11-29T15:00:00.000Z");
const ago = (hours: number) => new Date(NOW - hours * HOUR).toISOString();

type Account = { id: string; createdAt: string; cards?: number; device?: boolean; prefs?: Partial<NotificationPrefs> };

function fakeStore(accounts: Account[], options: { claimFails?: boolean } = {}) {
  const sentRows = new Set<string>();
  const store: FirstScanStore = {
    async newAccounts(from, to) {
      return accounts
        .filter((a) => a.createdAt >= from && a.createdAt <= to)
        .map((a) => ({ userId: a.id, createdAt: a.createdAt }));
    },
    async alreadySent(ids) {
      return new Set(ids.filter((id) => sentRows.has(id)));
    },
    async cardCount(id) {
      return accounts.find((a) => a.id === id)?.cards ?? 0;
    },
    async prefs(id) {
      return { ...DEFAULT_PREFS, ...accounts.find((a) => a.id === id)?.prefs };
    },
    async hasDevice(id) {
      return accounts.find((a) => a.id === id)?.device ?? true;
    },
    async claim(id) {
      if (options.claimFails || sentRows.has(id)) return false;
      sentRows.add(id);
      return true;
    },
  };
  return { store, sentRows };
}

function recorder() {
  const sends: { userId: string; payload: PushPayload }[] = [];
  return {
    sends,
    deliver: async (userId: string, payload: PushPayload) => {
      sends.push({ userId, payload });
      return { delivered: 1 };
    },
  };
}

describe("first-scan push", () => {
  it("says the exact words and opens Scan", () => {
    const payload = firstScanPayload(NOW);
    assert.equal(`${payload.title} ${payload.body}`, "Got your cards handy? Scan your first one.");
    assert.equal(FIRST_SCAN_TITLE, "Got your cards handy?");
    assert.equal(FIRST_SCAN_BODY, "Scan your first one.");
    assert.equal(payload.url, "/scan");
    assert.equal(payload.kind, "reminder");
  });

  it("goes to a day-old account with no cards and push on", async () => {
    const { store } = fakeStore([{ id: "a", createdAt: ago(25) }]);
    const out = recorder();
    const counts = await runFirstScanReminders({ store, deliver: out.deliver, now: NOW });
    assert.deepEqual(out.sends.map((s) => s.userId), ["a"]);
    assert.equal(counts.sent, 1);
  });

  it("fires at most once per account, however many sweeps run", async () => {
    const { store } = fakeStore([{ id: "a", createdAt: ago(25) }]);
    const out = recorder();
    await runFirstScanReminders({ store, deliver: out.deliver, now: NOW });
    await runFirstScanReminders({ store, deliver: out.deliver, now: NOW + HOUR });
    await runFirstScanReminders({ store, deliver: out.deliver, now: NOW + 24 * HOUR });
    // Two sweeps at the same moment: only one claim wins.
    await Promise.all([
      runFirstScanReminders({ store, deliver: out.deliver, now: NOW + 2 * HOUR }),
      runFirstScanReminders({ store, deliver: out.deliver, now: NOW + 2 * HOUR }),
    ]);
    assert.equal(out.sends.length, 1);
  });

  it("still counts as sent when the send itself failed", async () => {
    const { store } = fakeStore([{ id: "a", createdAt: ago(25) }]);
    let calls = 0;
    const deliver = async () => {
      calls += 1;
      return { delivered: 0 };
    };
    await runFirstScanReminders({ store, deliver, now: NOW });
    await runFirstScanReminders({ store, deliver, now: NOW + 24 * HOUR });
    assert.equal(calls, 1);
  });

  it("sends nothing when the claim can't be written (table not there yet)", async () => {
    const { store } = fakeStore([{ id: "a", createdAt: ago(25) }], { claimFails: true });
    const out = recorder();
    await runFirstScanReminders({ store, deliver: out.deliver, now: NOW });
    assert.equal(out.sends.length, 0);
  });

  it("never goes to an account with a card", async () => {
    const { store } = fakeStore([
      { id: "one", createdAt: ago(25), cards: 1 },
      { id: "many", createdAt: ago(30), cards: 12 },
    ]);
    const out = recorder();
    await runFirstScanReminders({ store, deliver: out.deliver, now: NOW });
    assert.equal(out.sends.length, 0);
  });

  it("only with push on, outside quiet hours, and with some push type on", async () => {
    const { store } = fakeStore([
      { id: "no-device", createdAt: ago(25), device: false },
      {
        id: "quiet",
        createdAt: ago(25),
        prefs: { quietEnabled: true, quietStart: "08:00", quietEnd: "12:00", timeZone: "America/New_York" },
      },
      {
        id: "all-off",
        createdAt: ago(25),
        prefs: { follow: false, like: false, reply: false, repost: false, quote: false, mention: false, dm: false },
      },
    ]);
    const out = recorder();
    await runFirstScanReminders({ store, deliver: out.deliver, now: NOW });
    assert.equal(out.sends.length, 0);
  });

  it("waits for quiet hours to end, then sends on a later sweep", async () => {
    const quiet = { quietEnabled: true, quietStart: "08:00", quietEnd: "12:00", timeZone: "America/New_York" };
    const { store } = fakeStore([{ id: "a", createdAt: ago(25), prefs: quiet }]);
    const out = recorder();
    await runFirstScanReminders({ store, deliver: out.deliver, now: NOW });
    assert.equal(out.sends.length, 0);
    await runFirstScanReminders({ store, deliver: out.deliver, now: NOW + 4 * HOUR });
    assert.equal(out.sends.length, 1);
  });

  it("not before about a day, and not for old accounts", () => {
    const base = { now: NOW, cardCount: 0, alreadySent: false, hasDevice: true, prefs: DEFAULT_PREFS };
    assert.equal(firstScanSkip({ ...base, createdAt: ago(2) }), "too_new");
    assert.equal(firstScanSkip({ ...base, createdAt: ago(19) }), "too_new");
    assert.equal(firstScanSkip({ ...base, createdAt: ago(24) }), null);
    assert.equal(firstScanSkip({ ...base, createdAt: ago(80) }), "too_old");
    assert.equal(firstScanSkip({ ...base, createdAt: "not a date" }), "too_new");
  });

  it("runs from the daily push sweep, with nothing applied to the database", () => {
    const route = readFileSync(join(process.cwd(), "app/api/cron/push-sweep/route.ts"), "utf8");
    assert.match(route, /firstScan: dispatcher && admin \? firstScanStore\(admin\) : null/);
    const sql = readFileSync(join(process.cwd(), "supabase/migrations/20261129120000_first_scan_reminders.sql"), "utf8");
    assert.match(sql, /^-- UNAPPLIED\. Needs review before running\./);
    assert.match(sql, /user_id uuid primary key/);
  });
});
