import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { checkScanNudge, endScanNudge, NUDGE_MAX_SHOWS, nudgeStep, parseNudgeState, scanNudgeKey, EMPTY_NUDGE } from "./scan-nudge";

function memory(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    key: (i: number) => [...data.keys()][i] ?? null,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, String(v)),
    removeItem: (k: string) => void data.delete(k),
  };
}

/** One device: localStorage lasts, each session gets a fresh sessionStorage. */
function device() {
  const local = memory();
  let session = memory();
  let n = 0;
  return {
    local,
    newSession() {
      session = memory();
    },
    look(day: string, cardCount = 0) {
      return checkScanNudge({
        userId: "u1",
        cardCount,
        local,
        session,
        now: new Date(`${day}T12:00:00`),
        makeId: () => `s${++n}`,
      });
    },
  };
}

describe("first-scan banner on Home", () => {
  it("never shows on the visit they signed up in", () => {
    const d = device();
    assert.equal(d.look("2026-11-29"), false);
    assert.equal(d.look("2026-11-29"), false, "a reload of the same visit");
    assert.equal(d.look("2026-11-30"), false, "same session past midnight");
  });

  it("shows on a later session, and stays up for that visit", () => {
    const d = device();
    d.look("2026-11-29");
    d.newSession();
    assert.equal(d.look("2026-11-30"), true);
    assert.equal(d.look("2026-11-30"), true, "back to Home in the same visit");
  });

  it("shows at most 2 times, on 2 different days", () => {
    const d = device();
    d.look("2026-11-29");
    d.newSession();
    assert.equal(d.look("2026-11-30"), true);
    d.newSession();
    assert.equal(d.look("2026-11-30"), false, "a second session the same day");
    d.newSession();
    assert.equal(d.look("2026-12-01"), true);
    for (const day of ["2026-12-02", "2026-12-05", "2027-01-01"]) {
      d.newSession();
      assert.equal(d.look(day), false, `never again on ${day}`);
    }
    assert.equal(parseNudgeState(d.local.getItem(scanNudgeKey("u1"))).days.length, NUDGE_MAX_SHOWS);
  });

  it("never comes back after X or Scan", () => {
    const d = device();
    d.look("2026-11-29");
    d.newSession();
    assert.equal(d.look("2026-11-30"), true);
    endScanNudge("u1", d.local);
    assert.equal(d.look("2026-11-30"), false, "hidden right away");
    d.newSession();
    assert.equal(d.look("2026-12-01"), false, "and on a later day");
  });

  it("an account with a card never sees it, and a first card ends it for good", () => {
    const has = device();
    has.look("2026-11-29", 3);
    has.newSession();
    assert.equal(has.look("2026-11-30", 3), false);

    const d = device();
    d.look("2026-11-29");
    d.newSession();
    assert.equal(d.look("2026-11-30", 1), false);
    d.newSession();
    assert.equal(d.look("2026-12-01", 0), false, "even after deleting that card");
  });

  it("blocked storage never shows it", () => {
    const blocked = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    };
    assert.equal(
      checkScanNudge({ userId: "u1", cardCount: 0, local: blocked, session: blocked, now: new Date(), makeId: () => "x" }),
      false,
    );
  });

  it("junk in storage reads as a fresh start", () => {
    assert.deepEqual(parseNudgeState("{nope"), EMPTY_NUDGE);
    assert.deepEqual(parseNudgeState("null"), EMPTY_NUDGE);
    assert.equal(nudgeStep(EMPTY_NUDGE, { sessionId: "a", today: "2026-11-29", cardCount: 0 }).show, false);
  });
});
