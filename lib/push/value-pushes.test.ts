import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { RecapDay } from "@/lib/collection/week-recap";
import { inSendHours } from "./first-scan";
import { DEFAULT_PREFS, type NotificationPrefs } from "./prefs";
import { localMinutes } from "./quiet-hours";
import type { PushPayload } from "./payload";
import {
  MOVED_MIN_PCT,
  cardPushLabel,
  movedBody,
  movedCards,
  recapBody,
  recapSunday,
  runValuePushes,
  type ValuePushClaim,
  type ValuePushStore,
} from "./value-pushes";
import { weekRecap } from "@/lib/collection/week-recap";

const HOUR = 60 * 60 * 1000;
/** Sunday 2026-11-29, 10:00 in New York. */
const SUNDAY_10 = Date.parse("2026-11-29T15:00:00.000Z");
/** Wednesday 2026-12-02, 10:00 in New York. */
const WEDNESDAY_10 = Date.parse("2026-12-02T15:00:00.000Z");
const DAY = 24 * HOUR;

function ymd(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** A card on the day before `now` and the day a week before that. */
function week(cardId: string, now: number, from: number, to: number, partial: Partial<RecapDay> = {}): RecapDay[] {
  const row = { cardId, nSales: 4, selfReported: false, status: "ok", held: true, ...partial };
  return [
    { ...row, date: ymd(now - 8 * DAY), median: from },
    { ...row, date: ymd(now - DAY), median: to },
  ];
}

type Account = {
  id: string;
  days: RecapDay[];
  prefs?: Partial<NotificationPrefs>;
  labels?: Record<string, string | null>;
};

function fakeStore(accounts: Account[]) {
  const log: ValuePushClaim[] = [];
  const store: ValuePushStore = {
    async deviceAccounts() {
      return accounts.map((account) => account.id);
    },
    async sentOn(userIds, date) {
      return log.filter((row) => userIds.includes(row.userId) && row.sentOn === date);
    },
    async recentMoved(userIds, since) {
      return log.filter((row) => row.kind === "card_moved" && userIds.includes(row.userId) && row.sentOn >= since);
    },
    async prefs(userId) {
      return { ...DEFAULT_PREFS, ...accounts.find((account) => account.id === userId)?.prefs };
    },
    async recapDays(userId, from, to) {
      const account = accounts.find((item) => item.id === userId);
      return (account?.days ?? []).filter((row) => row.date >= from && row.date <= to);
    },
    async cardLabel(userId, cardId) {
      const labels = accounts.find((account) => account.id === userId)?.labels;
      return labels && cardId in labels ? labels[cardId]! : `2024 Prizm ${cardId}`;
    },
    async claim(row) {
      if (log.some((item) => item.userId === row.userId && item.kind === row.kind && item.sentOn === row.sentOn)) {
        return false;
      }
      log.push(row);
      return true;
    },
    async prune() {},
  };
  return { store, log };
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

async function run(accounts: Account[], now: number, store = fakeStore(accounts)) {
  const { sends, deliver } = recorder();
  const counts = await runValuePushes({ store: store.store, deliver, now });
  return { sends, counts, store };
}

describe("card moved push: the 15% rule", () => {
  it("sends at 15% or more, up or down, and not under it", async () => {
    assert.equal(MOVED_MIN_PCT, 15);
    const up = await run([{ id: "u", days: week("Nabers", WEDNESDAY_10, 100, 118) }], WEDNESDAY_10);
    assert.equal(up.sends.length, 1);
    assert.equal(up.sends[0]!.payload.body, "Your 2024 Prizm Nabers is up 18% this week");
    assert.equal(up.sends[0]!.payload.url, "/cards/Nabers");
    assert.equal(up.sends[0]!.payload.kind, "moved");

    const exact = await run([{ id: "u", days: week("Nabers", WEDNESDAY_10, 100, 115) }], WEDNESDAY_10);
    assert.equal(exact.sends[0]?.payload.body, "Your 2024 Prizm Nabers is up 15% this week");

    const down = await run([{ id: "u", days: week("Nabers", WEDNESDAY_10, 100, 80) }], WEDNESDAY_10);
    assert.equal(down.sends[0]?.payload.body, "Your 2024 Prizm Nabers is down 20% this week");

    const under = await run([{ id: "u", days: week("Nabers", WEDNESDAY_10, 100, 114.9) }], WEDNESDAY_10);
    assert.equal(under.sends.length, 0);
    const underDown = await run([{ id: "u", days: week("Nabers", WEDNESDAY_10, 100, 85.1) }], WEDNESDAY_10);
    assert.equal(underDown.sends.length, 0);
  });

  it("never sends a change based on fewer than 2 sales", async () => {
    const thin = await run([{ id: "u", days: week("Nabers", WEDNESDAY_10, 100, 200, { nSales: 1 }) }], WEDNESDAY_10);
    assert.equal(thin.sends.length, 0);
    const oneSide = week("Nabers", WEDNESDAY_10, 100, 200);
    oneSide[0]!.nSales = 1;
    assert.equal((await run([{ id: "u", days: oneSide }], WEDNESDAY_10)).sends.length, 0);
  });

  it("picks the biggest mover", () => {
    const now = WEDNESDAY_10;
    const recap = weekRecap(
      [...week("a", now, 100, 120), ...week("b", now, 100, 60), ...week("c", now, 100, 110)],
      ymd(now - DAY),
    );
    assert.ok(recap);
    assert.deepEqual(movedCards(recap).map((move) => move.cardId), ["b", "a"]);
  });

  it("skips a card that is gone or sold, and uses the next one", async () => {
    const days = [...week("gone", WEDNESDAY_10, 100, 200), ...week("kept", WEDNESDAY_10, 100, 130)];
    const result = await run([{ id: "u", days, labels: { gone: null } }], WEDNESDAY_10);
    assert.equal(result.sends.length, 1);
    assert.equal(result.sends[0]!.payload.url, "/cards/kept");
  });
});

describe("card moved push: at most one per account per day", () => {
  it("sends one push when several cards moved, and none on a second sweep that day", async () => {
    const days = [...week("a", WEDNESDAY_10, 100, 150), ...week("b", WEDNESDAY_10, 100, 140)];
    const store = fakeStore([{ id: "u", days }]);
    const first = await run([], WEDNESDAY_10, store);
    assert.equal(first.sends.length, 1);
    assert.equal(first.sends[0]!.payload.url, "/cards/a");
    const second = await run([], WEDNESDAY_10 + 3 * HOUR, store);
    assert.equal(second.sends.length, 0);
    assert.equal(store.log.length, 1);
  });

  it("claims the day before it sends, so a failed send is not retried", async () => {
    const store = fakeStore([{ id: "u", days: week("a", WEDNESDAY_10, 100, 150) }]);
    const counts = await runValuePushes({
      store: store.store,
      deliver: async () => ({ delivered: 0 }),
      now: WEDNESDAY_10,
    });
    assert.equal(counts.failed, 1);
    assert.equal(store.log.length, 1);
    assert.equal((await run([], WEDNESDAY_10 + 3 * HOUR, store)).sends.length, 0);
  });

  it("the next day it sends the next card, not the same card again", async () => {
    const days = [
      ...week("a", WEDNESDAY_10, 100, 150),
      ...week("b", WEDNESDAY_10, 100, 140),
      ...week("a", WEDNESDAY_10 + DAY, 100, 150),
      ...week("b", WEDNESDAY_10 + DAY, 100, 140),
      ...week("a", WEDNESDAY_10 + 2 * DAY, 100, 150),
      ...week("b", WEDNESDAY_10 + 2 * DAY, 100, 140),
    ];
    const store = fakeStore([{ id: "u", days }]);
    assert.equal((await run([], WEDNESDAY_10, store)).sends[0]?.payload.url, "/cards/a");
    assert.equal((await run([], WEDNESDAY_10 + DAY, store)).sends[0]?.payload.url, "/cards/b");
    assert.equal((await run([], WEDNESDAY_10 + 2 * DAY, store)).sends.length, 0);
  });

  it("is one per account, not one for everybody", async () => {
    const result = await run(
      [
        { id: "u1", days: week("a", WEDNESDAY_10, 100, 150) },
        { id: "u2", days: week("b", WEDNESDAY_10, 100, 50) },
      ],
      WEDNESDAY_10,
    );
    assert.deepEqual(result.sends.map((send) => send.userId).sort(), ["u1", "u2"]);
  });
});

describe("weekly recap push", () => {
  it("sends Sunday from 10 AM New York time, with the change and the cards up", async () => {
    const days = [
      ...week("a", SUNDAY_10, 100, 130),
      ...week("b", SUNDAY_10, 50, 60),
      ...week("c", SUNDAY_10, 40, 44.4),
      ...week("d", SUNDAY_10, 30, 27.6),
    ];
    const result = await run([{ id: "u", days }], SUNDAY_10);
    assert.equal(result.sends.length, 1);
    const payload = result.sends[0]!.payload;
    assert.equal(payload.body, "Your collection this week: +$42 (3 cards up)");
    assert.equal(payload.url, "/collection?week=1");
    assert.equal(payload.kind, "recap");
  });

  it("says how many cards are down in a down week", async () => {
    const result = await run([{ id: "u", days: week("a", SUNDAY_10, 100, 81.2) }], SUNDAY_10);
    assert.equal(result.sends[0]?.payload.body, "Your collection this week: −$19 (1 card down)");
  });

  it("does not send before 10 AM New York time or on another day", async () => {
    const days = [...week("a", SUNDAY_10 - HOUR, 100, 110), ...week("a", WEDNESDAY_10, 100, 110)];
    assert.equal(recapSunday(SUNDAY_10 - HOUR), null);
    assert.equal(recapSunday(SUNDAY_10), "2026-11-29");
    assert.equal(recapSunday(WEDNESDAY_10), null);
    // 10 AM in summer is 14:00 UTC.
    assert.equal(recapSunday(Date.parse("2026-07-12T14:00:00.000Z")), "2026-07-12");
    assert.equal((await run([{ id: "u", days }], SUNDAY_10 - 4 * HOUR)).sends.length, 0);
    assert.equal((await run([{ id: "u", days }], WEDNESDAY_10)).sends.length, 0);
  });

  it("skips a $0 week", async () => {
    const flat = await run([{ id: "u", days: week("a", SUNDAY_10, 100, 100) }], SUNDAY_10);
    assert.equal(flat.sends.length, 0);
    assert.equal(flat.store.log.length, 0);
    // Up $10 and down $10: the total did not move.
    const wash = await run(
      [{ id: "u", days: [...week("a", SUNDAY_10, 100, 110), ...week("b", SUNDAY_10, 100, 90)] }],
      SUNDAY_10,
    );
    assert.equal(wash.sends.length, 0);
    // Under 50 cents reads "$0": not sent either.
    const cents = await run([{ id: "u", days: week("a", SUNDAY_10, 100, 100.4) }], SUNDAY_10);
    assert.equal(cents.sends.length, 0);
    assert.equal(recapBody({ delta: 0.4, up: 1, down: 0 }), null);
    assert.equal(recapBody({ delta: 0, up: 0, down: 0 }), null);
  });

  it("rounds a 50-cent week the same way up and down", async () => {
    assert.equal(recapBody({ delta: 0.5, up: 1, down: 0 }), "Your collection this week: +$1 (1 card up)");
    assert.equal(recapBody({ delta: -0.5, up: 0, down: 1 }), "Your collection this week: −$1 (1 card down)");
    assert.equal(recapBody({ delta: -1.5, up: 0, down: 2 }), "Your collection this week: −$2 (2 cards down)");
    assert.equal(recapBody({ delta: 1.5, up: 2, down: 0 }), "Your collection this week: +$2 (2 cards up)");
    // Under 50 cents still reads $0 either way: not sent.
    assert.equal(recapBody({ delta: 0.49, up: 1, down: 0 }), null);
    assert.equal(recapBody({ delta: -0.49, up: 0, down: 1 }), null);
    const down = await run([{ id: "u", days: week("a", SUNDAY_10, 100, 99.5) }], SUNDAY_10);
    assert.equal(down.sends[0]?.payload.body, "Your collection this week: −$1 (1 card down)");
  });

  it("skips an account with no cards", async () => {
    assert.equal((await run([{ id: "u", days: [] }], SUNDAY_10)).sends.length, 0);
    const sold = week("a", SUNDAY_10, 100, 130, { held: false });
    assert.equal((await run([{ id: "u", days: sold }], SUNDAY_10)).sends.length, 0);
  });

  it("sends once a week, and no card moved push the same Sunday", async () => {
    const store = fakeStore([{ id: "u", days: week("a", SUNDAY_10, 100, 150) }]);
    const first = await run([], SUNDAY_10, store);
    assert.deepEqual(first.sends.map((send) => send.payload.kind), ["recap"]);
    assert.equal((await run([], SUNDAY_10 + 3 * HOUR, store)).sends.length, 0);
    // The early Sunday sweep (6 AM New York) holds the card moved push back too.
    const early = await run([{ id: "u", days: week("a", SUNDAY_10, 100, 150) }], SUNDAY_10 - 4 * HOUR);
    assert.equal(early.sends.length, 0);
  });
});

describe("quiet hours", () => {
  const days = [...week("a", SUNDAY_10, 100, 150), ...week("a", WEDNESDAY_10, 100, 150)];

  it("sends nothing inside the account's own quiet hours", async () => {
    const prefs = { quietEnabled: true, quietStart: "09:00", quietEnd: "12:00", timeZone: "America/New_York" };
    assert.equal((await run([{ id: "u", days, prefs }], SUNDAY_10)).sends.length, 0);
    assert.equal((await run([{ id: "u", days, prefs }], WEDNESDAY_10)).sends.length, 0);
  });

  it("only sends from 10 AM up to 8 PM in the account's time zone", async () => {
    const prefs = { timeZone: "America/Los_Angeles" };
    const store = fakeStore([{ id: "u", days, prefs }]);
    // 15:00 UTC is 7 AM in Los Angeles.
    assert.equal((await run([], SUNDAY_10, store)).sends.length, 0);
    assert.equal(store.log.length, 0);
    // 18:00 UTC is 10 AM there: the later sweep sends it.
    assert.equal((await run([], SUNDAY_10 + 3 * HOUR, store)).sends.length, 1);

    const late = { timeZone: "Europe/Berlin" };
    // 20:00 UTC is 9 PM in Berlin.
    assert.equal((await run([{ id: "u", days, prefs: late }], WEDNESDAY_10 + 5 * HOUR)).sends.length, 0);
  });
});

describe("settings toggles", () => {
  const days = [...week("a", SUNDAY_10, 100, 150), ...week("a", WEDNESDAY_10, 100, 150)];

  it("both are on by default", () => {
    assert.equal(DEFAULT_PREFS.recap, true);
    assert.equal(DEFAULT_PREFS.moved, true);
  });

  it("weekly recap off: no recap, and Sunday's card moved push goes out instead", async () => {
    const result = await run([{ id: "u", days, prefs: { recap: false } }], SUNDAY_10);
    assert.deepEqual(result.sends.map((send) => send.payload.kind), ["moved"]);
  });

  it("card moves off: no card moved push, the recap still sends", async () => {
    assert.equal((await run([{ id: "u", days, prefs: { moved: false } }], WEDNESDAY_10)).sends.length, 0);
    const sunday = await run([{ id: "u", days, prefs: { moved: false } }], SUNDAY_10);
    assert.deepEqual(sunday.sends.map((send) => send.payload.kind), ["recap"]);
  });

  it("both off: nothing, and the collection is not even read", async () => {
    const store = fakeStore([{ id: "u", days, prefs: { recap: false, moved: false } }]);
    let reads = 0;
    const recapDays = store.store.recapDays;
    store.store.recapDays = async (...args) => {
      reads += 1;
      return recapDays(...args);
    };
    assert.equal((await run([], SUNDAY_10, store)).sends.length, 0);
    assert.equal(reads, 0);
  });
});

describe("copy", () => {
  it("names a card by year, set and last name", () => {
    assert.equal(cardPushLabel({ year: 2024, yearLabel: "", set: "Panini Prizm", player: "Malik Nabers" }), "2024 Prizm Nabers");
    assert.equal(cardPushLabel({ year: 2026, yearLabel: "2026-27", set: "Topps Chrome", player: "Cooper Flagg" }), "2026-27 Topps Chrome Flagg");
    assert.equal(cardPushLabel({ year: 2018, yearLabel: "", set: "Prizm", player: "Ronald Acuna Jr." }), "2018 Prizm Acuna");
    assert.equal(cardPushLabel({ year: 2020, yearLabel: "", set: "Panini", player: "Ja" }), "2020 Panini Ja");
    assert.equal(movedBody("2024 Prizm Nabers", 18.4), "Your 2024 Prizm Nabers is up 18% this week");
    assert.equal(recapBody({ delta: 1240.2, up: 12, down: 3 }), "Your collection this week: +$1,240 (12 cards up)");
  });

  it("never uses the words we don't say", () => {
    const banned = /\b(best|free|ai|number one|flip\w*|mail\w*)\b/i;
    const lines = [
      recapBody({ delta: 42, up: 3, down: 0 }),
      recapBody({ delta: -42, up: 0, down: 2 }),
      movedBody("2024 Prizm Nabers", 18),
      movedBody("2024 Prizm Nabers", -18),
      ...["components/week-strip.tsx", "lib/push/prefs.ts"].map((file) => readFileSync(join(process.cwd(), file), "utf8")),
    ];
    for (const line of lines) assert.doesNotMatch(String(line), banned);
  });
});

describe("the Sunday sweeps", () => {
  type Cron = { path: string; schedule: string };
  const crons = (JSON.parse(readFileSync(join(process.cwd(), "vercel.json"), "utf8")).crons as Cron[]).filter(
    (cron) => cron.path === "/api/cron/push-sweep",
  );
  /** Sweep times on a Sunday, in ms: the daily ones and the Sunday-only ones. */
  function sundaySweeps(day: string): number[] {
    return crons.map((cron) => {
      const [minute, hour, dayOfMonth, month, weekday] = cron.schedule.split(" ");
      assert.deepEqual([minute, dayOfMonth, month], ["0", "*", "*"], cron.schedule);
      assert.ok(weekday === "*" || weekday === "0", `daily or Sunday only: ${cron.schedule}`);
      return Date.parse(`${day}T${hour!.padStart(2, "0")}:00:00Z`);
    });
  }
  // A winter and a summer Sunday (standard and daylight time).
  const SUNDAYS = ["2026-12-06", "2026-07-12"];

  it("one runs at 10 AM New York time all year", () => {
    for (const day of SUNDAYS) {
      const atTen = sundaySweeps(day).filter((sweep) => localMinutes(new Date(sweep), "America/New_York") === 600);
      assert.equal(atTen.length, 1, `${day}: a sweep at 10 AM in New York`);
      assert.equal(recapSunday(atTen[0]!), day);
    }
  });

  it("every US zone, Alaska and Hawaii included, gets one in its hours while the recap is due", () => {
    const zones = [
      "America/New_York",
      "America/Chicago",
      "America/Denver",
      "America/Phoenix",
      "America/Los_Angeles",
      "America/Anchorage",
      "Pacific/Honolulu",
    ];
    for (const day of SUNDAYS) {
      for (const zone of zones) {
        const ok = sundaySweeps(day).some((sweep) => recapSunday(sweep) === day && inSendHours(zone, sweep));
        assert.ok(ok, `${zone} on ${day}`);
      }
    }
  });

  it("the two extra sweeps are Sunday only", () => {
    assert.deepEqual(
      crons.filter((cron) => cron.schedule.endsWith(" 0")).map((cron) => cron.schedule),
      ["0 14 * * 0", "0 21 * * 0"],
    );
  });
});

describe("wiring", () => {
  it("runs from the push sweep, and the SQL is an unapplied migration", () => {
    const route = readFileSync(join(process.cwd(), "app/api/cron/push-sweep/route.ts"), "utf8");
    assert.match(route, /valuePushes: dispatcher && admin \? valuePushStore\(admin\) : null/);
    const sql = readFileSync(
      join(process.cwd(), "supabase/migrations/20261201120000_weekly_recap_card_moved_push.sql"),
      "utf8",
    );
    assert.match(sql, /^-- UNAPPLIED\. Needs review before running\./);
    assert.match(sql, /push_weekly_recap boolean not null default true/);
    assert.match(sql, /push_card_moved boolean not null default true/);
    assert.match(sql, /unique \(user_id, kind, sent_on\)/);
  });
});
