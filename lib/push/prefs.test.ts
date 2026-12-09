import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEFAULT_PREFS,
  FOLLOWED_POST_TOGGLE,
  PUSH_TOGGLES,
  VALUE_TOGGLES,
  clockText,
  isMissingPrefsColumn,
  kindEnabled,
  prefsFromRow,
  prefsRowWithoutFollowedPost,
  prefsRowWithoutValueColumns,
  prefsToRow,
  pushKindOf,
} from "./prefs";
import { DAILY_CAP, PER_PERSON_HOURS } from "./followed-posts";

describe("notification prefs", () => {
  it("uses every default when there is no row", () => {
    const prefs = prefsFromRow(null);
    assert.deepEqual(prefs, DEFAULT_PREFS);
    for (const kind of ["follow", "like", "comment", "repost", "quote", "mention", "dm"]) {
      assert.equal(kindEnabled(prefs, kind), true, kind);
    }
    assert.equal(prefs.showPreviews, true);
    assert.equal(prefs.quietEnabled, false);
    assert.equal(prefs.quietStart, "22:00");
    assert.equal(prefs.quietEnd, "08:00");
  });

  it("turns off one type at a time", () => {
    const columns = {
      follow: "push_follow",
      like: "push_like",
      comment: "push_reply",
      repost: "push_repost",
      quote: "push_quote",
      mention: "push_mention",
      dm: "push_dm",
    } as const;
    for (const [kind, column] of Object.entries(columns)) {
      const prefs = prefsFromRow({ [column]: false });
      for (const other of Object.keys(columns)) {
        assert.equal(kindEnabled(prefs, other), other !== kind, `${column} off, ${other}`);
      }
    }
  });

  it("reads show previews off, quiet hours and Postgres times", () => {
    const prefs = prefsFromRow({
      show_previews: false,
      quiet_enabled: true,
      quiet_start: "23:30:00",
      quiet_end: "06:15:00",
      time_zone: "Europe/London",
    });
    assert.equal(prefs.showPreviews, false);
    assert.equal(prefs.quietEnabled, true);
    assert.equal(prefs.quietStart, "23:30");
    assert.equal(prefs.quietEnd, "06:15");
    assert.equal(prefs.timeZone, "Europe/London");
  });

  it("never pushes unknown kinds such as want alerts", () => {
    assert.equal(kindEnabled(DEFAULT_PREFS, "want_alert"), false);
    assert.equal(kindEnabled(DEFAULT_PREFS, "deal_confirm"), false);
    assert.equal(pushKindOf("comment"), "reply");
  });

  it("round-trips through the row shape and rejects bad clocks", () => {
    const row = prefsToRow("u1", { ...DEFAULT_PREFS, like: false });
    assert.equal(row.push_like, false);
    assert.deepEqual(prefsFromRow(row), { ...DEFAULT_PREFS, like: false });
    assert.equal(clockText("24:00"), null);
    assert.equal(clockText("7:00"), null);
    assert.equal(PUSH_TOGGLES.length, 7);
  });

  it("has a switch for the weekly recap and for card moves, both on by default", () => {
    assert.deepEqual(VALUE_TOGGLES.map((toggle) => toggle.kind), ["recap", "moved"]);
    assert.equal(prefsFromRow(null).recap, true);
    assert.equal(prefsFromRow(null).moved, true);
    // A row saved before the columns existed has neither: still on.
    assert.equal(prefsFromRow({ push_like: false }).recap, true);
    assert.equal(prefsFromRow({ push_weekly_recap: false }).recap, false);
    assert.equal(prefsFromRow({ push_weekly_recap: false }).moved, true);
    assert.equal(prefsFromRow({ push_card_moved: false }).moved, false);
    const row = prefsToRow("u1", { ...DEFAULT_PREFS, recap: false });
    assert.equal(row.push_weekly_recap, false);
    assert.equal(row.push_card_moved, true);
    assert.deepEqual(prefsFromRow(row), { ...DEFAULT_PREFS, recap: false });
  });

  it("can save without the two new columns while their migration has not run", () => {
    const legacy = prefsRowWithoutValueColumns(prefsToRow("u1", { ...DEFAULT_PREFS, like: false }));
    assert.equal("push_weekly_recap" in legacy, false);
    assert.equal("push_card_moved" in legacy, false);
    assert.equal(legacy.push_like, false);
    assert.equal(isMissingPrefsColumn({ code: "PGRST204", message: "" }), true);
    assert.equal(isMissingPrefsColumn({ code: "42703", message: "" }), true);
    assert.equal(isMissingPrefsColumn({ code: "42501", message: "permission denied" }), false);
    assert.equal(isMissingPrefsColumn(null), false);
  });

  it("has a switch for posts from people you follow, on by default, that states the limits", () => {
    assert.equal(prefsFromRow(null).followedPost, true);
    // A row saved before the column existed: still on.
    assert.equal(prefsFromRow({ push_like: false }).followedPost, true);
    assert.equal(prefsFromRow({ push_followed_post: false }).followedPost, false);
    const row = prefsToRow("u1", { ...DEFAULT_PREFS, followedPost: false });
    assert.equal(row.push_followed_post, false);
    assert.deepEqual(prefsFromRow(row), { ...DEFAULT_PREFS, followedPost: false });
    assert.equal(FOLLOWED_POST_TOGGLE.label, "Posts from people you follow");
    assert.equal(
      FOLLOWED_POST_TOGGLE.description,
      `Up to ${DAILY_CAP} a day, and one per person every ${PER_PERSON_HOURS} hours.`,
    );
  });

  it("can save without the followed-posts column while its migration has not run", () => {
    const legacy = prefsRowWithoutFollowedPost(prefsToRow("u1", { ...DEFAULT_PREFS, like: false }));
    assert.equal("push_followed_post" in legacy, false);
    assert.equal(legacy.push_like, false);
    assert.equal(legacy.push_weekly_recap, true);
  });
});
