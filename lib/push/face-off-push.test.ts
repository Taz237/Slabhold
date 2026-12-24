import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { FaceCard, Side, Votes } from "@/lib/face-off/game";
import type { ResultPair } from "@/lib/face-off/results";
import { apnsBody } from "./apns";
import { faceOffMessage, faceOffPayload, runFaceOffPushes, type FaceOffPrefs, type FaceOffPushStore } from "./face-off-push";
import type { PushPayload } from "./payload";
import { DEFAULT_PREFS, FACE_OFF_TOGGLE, prefsFromRow, prefsToRow } from "./prefs";
import type { ValuePushClaim } from "./value-pushes";

const card = (n: number) => ({ id: `c${n}`, player: `Player ${n}` }) as unknown as FaceCard;
const pair = (slot: number, votes: Votes, extra: { mine?: Side; owned?: Side } = {}): ResultPair => ({ id: `m${slot}`, slot, a: card(slot * 2 - 1), b: card(slot * 2), votes, mine: extra.mine ?? null, owned: extra.owned ?? null });
/** Thursday 2026-12-24, 10:00 in New York. */
const TEN = Date.parse("2026-12-24T15:00:00Z");
const DAY = "2026-12-23";

function setup(parts: Record<string, ResultPair[]>, options: { prefs?: Record<string, Partial<FaceOffPrefs>>; devices?: string[]; claim?: "refused"; broken?: boolean } = {}) {
  const log: ValuePushClaim[] = [];
  const sends: { userId: string; payload: PushPayload }[] = [];
  const asked: string[] = [];
  let reads = 0;
  const store: FaceOffPushStore = {
    async dayParts(day) {
      asked.push(day);
      if (options.broken) throw new Error("no table");
      return new Map(Object.entries(parts));
    },
    async withDevice(userIds) {
      reads += 1;
      return userIds.filter((userId) => !options.devices || options.devices.includes(userId));
    },
    async sentOn(userIds, date) {
      return log.filter((row) => userIds.includes(row.userId) && row.sentOn === date);
    },
    async prefs(userId) {
      return { ...DEFAULT_PREFS, zoneSaved: true, ...options.prefs?.[userId] };
    },
    async claim(row) {
      if (options.claim || log.some((item) => item.userId === row.userId && item.kind === row.kind && item.sentOn === row.sentOn)) return false;
      log.push(row);
      return true;
    },
  };
  const run = (now = TEN, budgetMs?: number) => runFaceOffPushes({ store, now, budgetMs, deliver: async (userId, payload) => (sends.push({ userId, payload }), { delivered: 1 }) });
  return { run, sends, log, asked, reads: () => reads };
}
const won = [pair(1, { a: 8, b: 3 }, { owned: "a" })];
const played = [pair(1, { a: 3, b: 0 }, { mine: "a" }), pair(2, { a: 3, b: 1 }, { mine: "b" })];

describe("Face-off push: what it says", () => {
  it("your card won comes before your calls", () => {
    assert.deepEqual(faceOffMessage([...won, ...played]), { title: "Your Player 1 won", body: "8 of 11 picks in yesterday's Face-off. Today's five are up." });
  });
  it("how many you called", () => {
    assert.deepEqual(faceOffMessage(played), { title: "You called 1 of 2", body: "Yesterday's Face-off results are in. Today's five are up." });
  });
  it("calling none is told gently, and a card that lost is never a push", () => {
    assert.equal(faceOffMessage([pair(1, { a: 3, b: 0 }, { mine: "b" })])?.title, "Yesterday's Face-off results are in");
    assert.equal(faceOffMessage([pair(1, { a: 1, b: 9 }, { owned: "a" })]), null);
  });
  it("nothing while too few people picked", () => {
    assert.equal(faceOffMessage([pair(1, { a: 2, b: 0 }, { owned: "a" }), pair(2, { a: 1, b: 1 }, { mine: "a" })]), null);
  });
  it("opens the finished day and leaves the app's unread badge alone", () => {
    const payload = faceOffPayload(DAY, { title: "T", body: "B" }, TEN);
    assert.equal(payload.url, "/face-off/results/2026-12-23");
    assert.equal(JSON.parse(apnsBody(payload)).aps.badge, undefined);
  });
  it("uses none of the words we don't", () => {
    for (const pairs of [won, played, [pair(1, { a: 3, b: 0 }, { mine: "b" })]]) {
      const message = faceOffMessage(pairs)!;
      assert.doesNotMatch(`${message.title} ${message.body}`, /\bbest\b|\bAI\b|\bfree\b|number one|#1\b|\bflip|!/i);
    }
  });
});

describe("Face-off push: when it goes out", () => {
  it("once per finished day, however many sweeps run", async () => {
    const { run, sends, asked, log } = setup({ owner: won, player: played });
    assert.deepEqual(await run(), { checked: 2, sent: 2, skipped: 0, failed: 0 });
    assert.deepEqual((await run(TEN + 3 * 3_600_000)).sent, 0);
    assert.equal(sends.length, 2);
    assert.deepEqual([...new Set(asked)], [DAY]);
    assert.ok(log.every((row) => row.kind === "face_off" && row.sentOn === DAY));
  });
  it("two sweeps at once still send one", async () => {
    const { run, sends } = setup({ owner: won });
    await Promise.all([run(), run()]);
    assert.equal(sends.length, 1);
  });
  it("only accounts with a device, and only 10 AM to 8 PM their time, outside quiet hours, with the switch on", async () => {
    const { run, sends } = setup(
      { owner: won, off: won, quiet: won, west: won, nodevice: won },
      { devices: ["owner", "off", "quiet", "west"], prefs: { off: { faceOff: false }, quiet: { quietEnabled: true, quietStart: "09:00", quietEnd: "12:00" }, west: { timeZone: "America/Los_Angeles" } } },
    );
    assert.deepEqual(await run(), { checked: 4, sent: 1, skipped: 3, failed: 0 });
    await run(Date.parse("2026-12-24T18:00:00Z"));
    assert.deepEqual(sends.map((send) => send.userId), ["owner", "quiet", "west"]);
  });
  it("with no time zone saved, waits until it's a fair hour on both coasts", async () => {
    const { run, sends } = setup({ owner: won }, { prefs: { owner: { zoneSaved: false } } });
    assert.equal((await run()).sent, 0, "10 AM in New York is 7 AM in Los Angeles");
    assert.equal((await run(Date.parse("2026-12-24T18:00:00Z"))).sent, 1);
    assert.equal(sends.length, 1);
  });
  it("starts nothing when the sweep has no time left", async () => {
    const { run, asked } = setup({ owner: won });
    assert.equal((await run(TEN, -1)).sent, 0);
    assert.equal(asked.length, 0);
    assert.equal((await run(TEN, 5000)).sent, 1);
  });
  it("sends nothing before its database change has run, when a read fails, or when nobody played", async () => {
    const refused = setup({ owner: won }, { claim: "refused" });
    assert.deepEqual(await refused.run(), { checked: 1, sent: 0, skipped: 1, failed: 0 });
    assert.equal(refused.sends.length, 0);
    assert.deepEqual(await setup({ owner: won }, { broken: true }).run(), { checked: 0, sent: 0, skipped: 0, failed: 0 });
    const quiet = setup({});
    await quiet.run();
    assert.equal(quiet.reads(), 0, "no other read on a day nobody played");
  });
});

describe("the Face-off results switch", () => {
  it("is on until it's turned off, and is saved apart from the rest", () => {
    assert.equal(prefsFromRow(null).faceOff, true);
    assert.equal(prefsFromRow({ push_face_off: false }).faceOff, false);
    assert.equal("push_face_off" in prefsToRow("u1", DEFAULT_PREFS), false);
    assert.match(FACE_OFF_TOGGLE.description, /Once a day at most/);
  });
});
