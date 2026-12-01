import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  FIRST_SCAN_BODY,
  FIRST_SCAN_TITLE,
  firstScanPayload,
  firstScanSkip,
  inSendHours,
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

  describe("only between 10 AM and 8 PM in their own time zone", () => {
    const base = { cardCount: 0, alreadySent: false, hasDevice: true };
    const at = (utc: string) => Date.parse(utc);

    it("sends from 10:00 up to 7:59 PM local, never outside it", () => {
      const ny = { ...DEFAULT_PREFS, timeZone: "America/New_York" };
      // November: New York is UTC-5.
      for (const [utc, local, ok] of [
        ["2026-11-29T11:00:00Z", "6:00 AM", false],
        ["2026-11-29T14:59:00Z", "9:59 AM", false],
        ["2026-11-29T15:00:00Z", "10:00 AM", true],
        ["2026-11-29T19:30:00Z", "2:30 PM", true],
        ["2026-11-30T00:59:00Z", "7:59 PM", true],
        ["2026-11-30T01:00:00Z", "8:00 PM", false],
        ["2026-11-30T04:00:00Z", "11:00 PM", false],
      ] as const) {
        const now = at(utc);
        const skip = firstScanSkip({ ...base, now, createdAt: new Date(now - 30 * HOUR).toISOString(), prefs: ny });
        assert.equal(skip, ok ? null : "outside_hours", `${local} in New York`);
      }
    });

    it("uses the account's own zone", () => {
      const now = at("2026-11-29T11:00:00Z");
      const createdAt = new Date(now - 30 * HOUR).toISOString();
      // 11:00 UTC: 12 PM in Berlin, 3 AM in Los Angeles.
      assert.equal(firstScanSkip({ ...base, now, createdAt, prefs: { ...DEFAULT_PREFS, timeZone: "Europe/Berlin" } }), null);
      assert.equal(
        firstScanSkip({ ...base, now, createdAt, prefs: { ...DEFAULT_PREFS, timeZone: "America/Los_Angeles" } }),
        "outside_hours",
      );
    });

    it("falls back to New York with no zone, or one it can't read", () => {
      assert.equal(inSendHours("", at("2026-11-29T15:00:00Z")), true, "10 AM New York");
      assert.equal(inSendHours("", at("2026-11-29T11:00:00Z")), false, "6 AM New York");
      assert.equal(inSendHours("Not/AZone", at("2026-11-29T15:00:00Z")), true);
      assert.equal(inSendHours("Not/AZone", at("2026-11-29T11:00:00Z")), false);
      assert.equal(inSendHours(null, at("2026-11-29T15:00:00Z")), true);
    });

    it("a sweep outside hours sends nothing, and a later one inside the window sends it once", async () => {
      // Signed up 2026-11-28 13:00 UTC (8 AM New York). Sweeps at 11:00, 15:00 and 18:00 UTC.
      const { store } = fakeStore([{ id: "a", createdAt: "2026-11-28T13:00:00.000Z" }]);
      const out = recorder();
      const sweeps = [
        "2026-11-29T11:00:00Z",
        "2026-11-29T15:00:00Z",
        "2026-11-29T18:00:00Z",
        "2026-11-30T11:00:00Z",
        "2026-11-30T15:00:00Z",
        "2026-11-30T18:00:00Z",
      ];
      const sentAt: string[] = [];
      for (const utc of sweeps) {
        const before = out.sends.length;
        await runFirstScanReminders({ store, deliver: out.deliver, now: at(utc) });
        if (out.sends.length > before) sentAt.push(utc);
      }
      assert.deepEqual(sentAt, ["2026-11-29T15:00:00Z"], "26 hours in, at 10 AM their time, and never again");
    });

    it("every mainland US zone has a sweep in hours before the 72-hour window closes", () => {
      const sweepHours = JSON.parse(readFileSync(join(process.cwd(), "vercel.json"), "utf8"))
        .crons.filter((cron: { path: string }) => cron.path === "/api/cron/push-sweep")
        // The Sunday-only sweeps are the weekly recap's: this reminder can't count on them.
        .filter((cron: { schedule: string }) => !cron.schedule.endsWith(" 0"))
        .map((cron: { schedule: string }) => {
          const [minute, hour, ...rest] = cron.schedule.split(" ");
          assert.deepEqual([minute, ...rest], ["0", "*", "*", "*"], "daily, on the hour");
          return Number(hour);
        });
      // Hawaii is left out on purpose: no daily sweep time suits it and the mainland together.
      const zones = ["America/New_York", "America/Chicago", "America/Denver", "America/Phoenix", "America/Los_Angeles"];
      // Sign-ups at every hour of a winter and a summer day.
      for (const zone of zones) {
        for (const day of ["2026-01-15", "2026-07-15"]) {
          for (let h = 0; h < 24; h += 1) {
            const created = Date.parse(`${day}T${String(h).padStart(2, "0")}:00:00Z`);
            const ok = [0, 1, 2, 3, 4].some((d) =>
              sweepHours.some((hour: number) => {
                const sweep = Date.parse(`${day}T00:00:00Z`) + d * 24 * HOUR + hour * HOUR;
                const age = sweep - created;
                return age >= 20 * HOUR && age <= 72 * HOUR && inSendHours(zone, sweep);
              }),
            );
            assert.ok(ok, `${zone}: sign-up at ${day} ${h}:00 UTC gets a sweep in hours`);
          }
        }
      }
    });
  });

  it("runs from the daily push sweep, with nothing applied to the database", () => {
    const route = readFileSync(join(process.cwd(), "app/api/cron/push-sweep/route.ts"), "utf8");
    assert.match(route, /firstScan: dispatcher && admin \? firstScanStore\(admin\) : null/);
    const sql = readFileSync(join(process.cwd(), "supabase/migrations/20261129120000_first_scan_reminders.sql"), "utf8");
    assert.match(sql, /^-- UNAPPLIED\. Needs review before running\./);
    assert.match(sql, /user_id uuid primary key/);
  });
});
