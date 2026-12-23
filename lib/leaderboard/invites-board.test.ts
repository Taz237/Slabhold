import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { LEADERBOARD_OPT_IN_HELP, LEADERBOARD_OPT_IN_LABEL } from "./opt-in";
import { BRAND_ACCOUNT_IDS } from "./brand-accounts";
import { scoreInvites, type BoardInvite, type InvitesSlice } from "./invites-board";
import { invitesBoard, presentLeaderboard } from "./present";
import {
  INVITES_BOARD_ID,
  INVITES_CARD_RULE,
  INVITES_OPT_IN_NOTE,
  INVITES_OPT_IN_RULE,
  INVITES_TAB,
  LEADERBOARD_TABS,
  boardCallToAction,
  leaderboardFocus,
  leaderboardPageTabs,
  openSpotsLabel,
  scoreUnit,
} from "./rules";
import type { BoardProfile } from "./score";
import { emptySnapshot } from "./snapshot";
import { monthContaining } from "./week";
import { closedPodiums } from "@/lib/badges/podium";

/** Dec 15, 2026, 1 PM ET. */
const NOW = new Date("2026-12-15T18:00:00.000Z");
const MONTH = monthContaining(NOW);
const IN_MONTH = "2026-12-10T15:00:00.000Z";

function profile(id: string, extra: Partial<BoardProfile> = {}): BoardProfile {
  return {
    id,
    username: id,
    displayName: `Name ${id}`,
    createdAt: "2026-01-01T00:00:00.000Z",
    isTest: false,
    avatarUrl: null,
    accent: "#7c5cff",
    ...extra,
  };
}

function invite(inviterId: string, inviteeId: string, createdAt = IN_MONTH): BoardInvite {
  return { inviterId, inviteeId, createdAt };
}

/** Every profile in the fixture opted in and has a card, unless a test passes its own sets. */
function score(
  invites: BoardInvite[],
  profiles: BoardProfile[],
  blockPairs: { blockerId: string; blockedId: string }[] = [],
  optedIn: ReadonlySet<string> = new Set(profiles.map((item) => item.id)),
  inviteesWithCard: ReadonlySet<string> = new Set(profiles.map((item) => item.id)),
) {
  return scoreInvites({ invites, profiles, blockPairs, optedIn, inviteesWithCard, month: MONTH, now: NOW });
}

function points(rows: ReturnType<typeof score>): Record<string, number> {
  return Object.fromEntries(rows.map((row) => [row.userId, row.contributions.reduce((sum, c) => sum + c.points, 0)]));
}

function slice(rows: ReturnType<typeof score>): InvitesSlice {
  return {
    start: MONTH.start.toISOString(),
    end: MONTH.end.toISOString(),
    label: MONTH.label,
    resetLabel: MONTH.resetLabel,
    rows,
  };
}

describe("the Invites board's month", () => {
  it("runs from the 1st to the 1st, 12 AM ET", () => {
    assert.equal(MONTH.start.toISOString(), "2026-12-01T05:00:00.000Z");
    assert.equal(MONTH.end.toISOString(), "2027-01-01T05:00:00.000Z");
    assert.equal(MONTH.label, "December");
    assert.equal(MONTH.resetLabel, "Jan 1");
  });

  it("puts 11 PM ET on the last day in that month, across daylight time too", () => {
    assert.equal(monthContaining(new Date("2026-12-01T04:30:00.000Z")).label, "November");
    const july = monthContaining(new Date("2026-07-04T12:00:00.000Z"));
    assert.equal(july.start.toISOString(), "2026-07-01T04:00:00.000Z");
    assert.equal(july.end.toISOString(), "2026-08-01T04:00:00.000Z");
    assert.equal(july.resetLabel, "Aug 1");
  });

  it("counts only this month's invites", () => {
    const rows = score(
      [
        invite("ada", "n1", "2026-12-01T05:00:00.000Z"),
        invite("ada", "n2", "2026-11-30T23:00:00.000Z"),
        invite("ada", "n3", "2026-12-31T23:00:00.000Z"),
        invite("ada", "n4", "not a date"),
      ],
      ["ada", "n1", "n2", "n3", "n4"].map((id) => profile(id)),
    );
    assert.deepEqual(points(rows), { ada: 1 }, "Nov 30 is last month, Dec 31 has not happened yet");
  });
});

describe("who is on the Invites board", () => {
  const people = ["ada", "bo", "n1", "n2", "n3"].map((id) => profile(id));

  it("gives one point per invited collector and names the inviter", () => {
    const rows = score([invite("ada", "n1"), invite("ada", "n2"), invite("bo", "n3")], people);
    assert.deepEqual(points(rows), { ada: 2, bo: 1 });
    const ada = rows.find((row) => row.userId === "ada");
    assert.equal(ada?.title, "Name ada");
    assert.equal(ada?.subtitle, "@ada");
    assert.equal(ada?.href, "/u/ada");
  });

  it("counts an invited account once, even if the row repeats", () => {
    const rows = score([invite("ada", "n1"), invite("ada", "n1"), invite("bo", "n1")], people);
    assert.deepEqual(points(rows), { ada: 1 });
  });

  it("hides test accounts, as inviters and as invites", () => {
    const rows = score(
      [
        invite("qa_host", "n1"),
        invite("flagged", "n2"),
        invite("ada", "test_guest"),
        invite("ada", "flagged_guest"),
        invite("ada", "n3"),
      ],
      [
        ...people,
        profile("qa_host"),
        profile("flagged", { isTest: true }),
        profile("test_guest"),
        profile("flagged_guest", { isTest: true }),
      ],
    );
    assert.deepEqual(points(rows), { ada: 1 });
  });

  it("hides the App Store review account, as an inviter and as an invite", () => {
    const review = profile("review", { username: "slabhold_review" });
    const rows = score([invite("review", "n1"), invite("ada", "review"), invite("ada", "n2")], [...people, review]);
    assert.deepEqual(points(rows), { ada: 1 });
  });

  it("hides official and brand accounts", () => {
    const brand = profile(BRAND_ACCOUNT_IDS[0], { username: "slabhold" });
    const updates = profile("updates", { username: "slabholdupdates" });
    const rows = score([invite(brand.id, "n1"), invite("updates", "n2"), invite("ada", "n3")], [...people, brand, updates]);
    assert.deepEqual(points(rows), { ada: 1 });
  });

  it("drops an invite when either account is gone, or the two blocked each other", () => {
    const rows = score(
      [invite("ada", "deleted"), invite("ghost", "n1"), invite("ada", "n2"), invite("ada", "n3"), invite("bo", "bo")],
      people,
      [{ blockerId: "n2", blockedId: "ada" }],
    );
    assert.deepEqual(points(rows), { ada: 1 });
  });

  it("shows only inviters who turned on Show me on leaderboards", () => {
    const invites = [invite("ada", "n1"), invite("ada", "n2"), invite("bo", "n3")];
    assert.deepEqual(points(score(invites, people, [], new Set(["bo"]))), { bo: 1 }, "ada has more invites and is not shown");
    assert.deepEqual(score(invites, people, [], new Set()), [], "nobody opted in: an empty board");
  });

  it("does not need the invited collector to opt in: they are counted, never named", () => {
    const rows = score([invite("ada", "n1"), invite("ada", "n2")], people, [], new Set(["ada"]));
    assert.deepEqual(points(rows), { ada: 2 });
    const shown = rows.map((row) => [row.id, row.title, row.subtitle, row.href]);
    assert.ok(!JSON.stringify(shown).includes("n1"));
  });

  it("counts an invite only once the invited collector has added a card", () => {
    const invites = [invite("ada", "n1"), invite("ada", "n2"), invite("bo", "n3")];
    const everyone = new Set(people.map((item) => item.id));
    assert.deepEqual(points(score(invites, people, [], everyone, new Set(["n1", "n3"]))), { ada: 1, bo: 1 });
  });

  it("leaves an inviter off the board when every signup they brought added nothing", () => {
    const invites = [invite("ada", "n1"), invite("ada", "n2"), invite("bo", "n3")];
    const everyone = new Set(people.map((item) => item.id));
    assert.deepEqual(points(score(invites, people, [], everyone, new Set(["n3"]))), { bo: 1 });
    assert.deepEqual(score(invites, people, [], everyone, new Set()), [], "all throwaways: an empty board");
  });

  it("does not count the inviter's own cards as an invite's", () => {
    const everyone = new Set(people.map((item) => item.id));
    assert.deepEqual(score([invite("ada", "n1")], people, [], everyone, new Set(["ada"])), []);
  });

  it("still hides an opted-in test, review or brand account", () => {
    const review = profile("review", { username: "slabhold_review" });
    const brand = profile(BRAND_ACCOUNT_IDS[0], { username: "slabhold" });
    const everyone = [...people, review, brand, profile("qa_host")];
    const rows = score([invite("review", "n1"), invite(brand.id, "n2"), invite("qa_host", "n3")], everyone);
    assert.deepEqual(rows, []);
  });

  it("is empty with no invites", () => {
    assert.deepEqual(score([], people), []);
  });
});

describe("the Invites board on the page", () => {
  const people = ["ada", "bo", "cy", "n1", "n2", "n3", "n4"].map((id) => profile(id));
  const rows = score([invite("ada", "n1"), invite("ada", "n2"), invite("bo", "n3"), invite("cy", "n4")], people);

  function board(viewer: { userId: string | null; hiddenIds: string[] }, week: "current" | "previous" = "current") {
    return invitesBoard({ slice: slice(rows), viewer, viewerHasSpot: viewer.userId != null, week, focusBoardId: null });
  }

  it("ranks the month's inviters, most invites first", () => {
    const result = board({ userId: null, hiddenIds: [] });
    assert.equal(result?.id, "invites");
    assert.equal(result?.label, "Invites");
    assert.deepEqual(result?.entries.map((entry) => [entry.rank, entry.userId, entry.score]), [
      [1, "ada", 2],
      [2, "bo", 1],
      [3, "cy", 1],
    ]);
    assert.equal(result?.entries[0].scoreLabel, "invites");
    assert.equal(result?.entries[1].scoreLabel, "invite");
    assert.deepEqual(result?.period, { label: "December", resets: "Resets Jan 1" });
  });

  it("marks nobody New and nobody moved: there is no last month to compare with", () => {
    const result = board({ userId: null, hiddenIds: [] });
    assert.ok(result?.entries.every((entry) => entry.isNew === false && entry.move === null));
    assert.deepEqual(result?.lastWeekTop, []);
  });

  it("hides an inviter the viewer blocked or muted, like the weekly boards", () => {
    const result = board({ userId: "viewer", hiddenIds: ["ada"] });
    assert.deepEqual(result?.entries.map((entry) => entry.userId), ["bo", "cy"]);
  });

  it("leaves a blocked or muted invite out of the inviter's count", () => {
    const result = board({ userId: "viewer", hiddenIds: ["n1"] });
    assert.equal(result?.entries.find((entry) => entry.userId === "ada")?.score, 1);
  });

  it("shows the viewer their own place, and the next step when they have none", () => {
    const ranked = board({ userId: "bo", hiddenIds: [] });
    assert.equal(ranked?.you?.rank, 2);
    assert.equal(ranked?.entries.find((entry) => entry.mine)?.userId, "bo");
    assert.equal(ranked?.yourSpot, null);
    const unranked = board({ userId: "n4", hiddenIds: [] });
    assert.equal(unranked?.yourSpot?.rank, 0);
    assert.equal(unranked?.yourSpot?.ctaLabel, "Invite a collector");
    assert.equal(unranked?.yourSpot?.gap, "Turn on Show me on leaderboards in Settings, then share your invite link.");
    assert.equal(unranked?.yourSpot?.ctaHref, "/settings/invite");
  });

  it("is a designed empty board when nobody has invited anyone this month", () => {
    const empty = invitesBoard({
      slice: slice([]),
      viewer: { userId: null, hiddenIds: [] },
      viewerHasSpot: false,
      week: "current",
      focusBoardId: null,
    });
    assert.deepEqual(empty?.entries, []);
    assert.equal(empty?.openRow?.title, "3 open spots. Invite a collector to join.");
    assert.equal(empty?.openRow?.ctaHref, "/settings/invite");
  });

  it("is not on Last week, and is left out when its read failed", () => {
    assert.equal(board({ userId: null, hiddenIds: [] }, "previous"), null);
    assert.equal(
      invitesBoard({ slice: undefined, viewer: { userId: null, hiddenIds: [] }, viewerHasSpot: false, week: "current", focusBoardId: null }),
      null,
    );
  });

  it("comes after the weekly boards on the page, with its rules in the sheet", () => {
    const snapshot = { ...emptySnapshot(NOW), invites: slice(rows) };
    const model = presentLeaderboard({
      snapshot,
      viewer: { userId: null, hiddenIds: [] },
      week: "current",
      focusBoardId: "invites",
      now: NOW,
    });
    assert.deepEqual(model.boards.map((item) => item.id), [...leaderboardPageTabs().map((tab) => tab.id), "invites"]);
    assert.equal(model.focusBoardId, "invites");
    assert.equal(model.rules.at(-1)?.label, "Invites");
    const last = presentLeaderboard({ snapshot, viewer: { userId: null, hiddenIds: [] }, week: "previous", focusBoardId: "invites", now: NOW });
    assert.ok(!last.boards.some((item) => item.id === "invites"));
    assert.equal(last.focusBoardId, null);
    assert.ok(!last.rules.some((rule) => rule.id === "invites"));
  });

  it("keeps the page as it was without an invites slice", () => {
    const model = presentLeaderboard({
      snapshot: emptySnapshot(NOW),
      viewer: { userId: null, hiddenIds: [] },
      week: "current",
      focusBoardId: null,
      now: NOW,
    });
    assert.deepEqual(model.boards.map((item) => item.id), leaderboardPageTabs().map((tab) => tab.id));
  });

  it("never feeds the weekly podiums or the Leaderboard badge", () => {
    assert.ok(!LEADERBOARD_TABS.some((tab) => (tab.id as string) === INVITES_BOARD_ID));
    const snapshot = { ...emptySnapshot(NOW), invites: slice(rows), scoredAt: "2027-01-10T00:00:00.000Z" };
    assert.deepEqual(closedPodiums(snapshot), []);
  });
});

describe("Invites board copy", () => {
  it("has its link, labels and units", () => {
    assert.equal(leaderboardFocus("invites"), "invites");
    assert.equal(scoreUnit("invites", 1), "invite");
    assert.equal(scoreUnit("invites", 2), "invites");
    assert.equal(openSpotsLabel(3, "invites"), "3 open spots. Invite a collector to join.");
    assert.deepEqual(boardCallToAction("invites", "current").href, "/settings/invite");
  });

  it("says an invite needs a first card", () => {
    assert.ok(INVITES_TAB.howTo.includes(INVITES_CARD_RULE));
    assert.match(INVITES_CARD_RULE, /adds their first card/);
    assert.match(INVITES_TAB.howTo[0], /joins and adds a card/);
  });

  it("says the board is opt-in, in the rules and on the switch", () => {
    assert.ok(INVITES_TAB.howTo.includes(INVITES_OPT_IN_RULE));
    assert.match(INVITES_OPT_IN_RULE, /Show me on leaderboards/);
    assert.equal(LEADERBOARD_OPT_IN_LABEL, "Show me on leaderboards");
    assert.match(LEADERBOARD_OPT_IN_HELP, /your name on the Invites and Face-off boards/);
    assert.match(LEADERBOARD_OPT_IN_HELP, /Off until you turn it on/);
  });

  it("reads the Value board's switch for the people it scores", () => {
    const source = readFileSync(join(process.cwd(), "lib/leaderboard/load.ts"), "utf8");
    assert.match(source, /is_test, leaderboard_opt_in"/);
    assert.match(source, /row\.leaderboard_opt_in === true/);
    assert.match(source, /scoreInvites\(\{ invites, profiles, blockPairs, optedIn, inviteesWithCard, month, now \}\)/);
  });

  it("keeps the banned words out", () => {
    const banned = /\b(best|free|ai|number one|flip|mail)\b/i;
    const cta = boardCallToAction("invites", "current");
    for (const line of [
      INVITES_TAB.label,
      INVITES_TAB.scoreLabel,
      ...INVITES_TAB.howTo,
      cta.label,
      cta.step,
      INVITES_OPT_IN_NOTE,
      LEADERBOARD_OPT_IN_HELP,
    ]) {
      assert.doesNotMatch(line, banned, line);
    }
  });
});
