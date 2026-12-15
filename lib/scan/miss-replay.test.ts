import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SCAN_DIRECTORY } from "@/lib/players/scan-directory";
import { indexFilesFor, replayMiss, summarizeReplay, type MissRow } from "./miss-replay";

/**
 * The miss replay, on rows shaped like public.scan_misses. These rows are made up, one per miss
 * class the audit looks for (no collector's scan is here): the real export is replayed with
 * scripts/replay-scan-misses.ts and is never committed. `searched.checklistFiles` is what the
 * scanner logged for that class before the matching fix.
 */

const PANINI_25 = "© 2025 Panini America, Inc.";
const ROWS: MissRow[] = [
  // A file we have, and a back read cell by cell: no checklist was loaded, so the # stayed open.
  { reason: "open_fields", kind: "card", front_lines: ["JAXSON DART", "GIANTS", "QB"], back_lines: ["2025 PANINI - PRIZM FOOTBALL", "332", "12", "2805", "24", "9", PANINI_25], player_name: "Jaxson Dart", sport: "Football", year_label: "2025", set_brand: "Panini Prizm", card_number: "", searched: { checklist: "", checklistFiles: 0 } },
  // A file we have, a shaky name and the # printed: the player stayed open.
  { reason: "open_fields", kind: "card", front_lines: ["JAXON DAAT", "GIANTS"], back_lines: ["2025 PANINI - PRIZM FOOTBALL", "NO. 332", PANINI_25], player_name: "", sport: "Football", year_label: "2025", set_brand: "Panini Prizm", card_number: "332", searched: { checklist: "2025 Panini Prizm Football", checklistFiles: 1 } },
  // A file we have, no name read: nothing was loaded and nothing was shown.
  { reason: "no_player", kind: "card", front_lines: ["NEW YORK GIANTS"], back_lines: ["2025 PANINI - PRIZM FOOTBALL", "332", "NEW YORK GIANTS", PANINI_25], player_name: "", sport: "Football", year_label: "", set_brand: "", card_number: "", searched: { checklist: "", checklistFiles: 0 } },
  // A set the store has no file for: still open, and now asked for. Chronicles has no 2024 football file.
  { reason: "open_fields", kind: "card", front_lines: ["JAYDEN DANIELS", "WASHINGTON COMMANDERS"], back_lines: ["2024 PANINI - CHRONICLES FOOTBALL", "NO. 105", "© 2024 Panini America, Inc."], player_name: "Jayden Daniels", sport: "Football", year_label: "2024", set_brand: "Panini Chronicles", card_number: "105", searched: { checklist: "2024 Panini Chronicles Football", checklistFiles: 0 } },
  // Front only: nothing for a checklist to settle.
  { reason: "player_only", kind: "card", front_lines: ["JAYDEN DANIELS", "COMMANDERS"], back_lines: [], player_name: "Jayden Daniels", sport: "Football", year_label: "", set_brand: "", card_number: "", searched: { checklist: "", checklistFiles: 0 } },
];

describe("replaying logged misses", () => {
  it("the audit says whether the store had a file for the year, set and sport a miss logged", () => {
    assert.deepEqual(indexFilesFor({ year_label: "2025", set_brand: "Panini Prizm", sport: "Football" }), ["2025-football-panini-prizm"]);
    assert.deepEqual(indexFilesFor({ year_label: "2025", set_brand: "PRIZM FOOTBALL", sport: "football" }), ["2025-football-panini-prizm"]);
    assert.deepEqual(indexFilesFor({ year_label: "2024", set_brand: "Panini Absolute", sport: "Football" }), ["2024-football-panini-absolute"]);
    assert.deepEqual(indexFilesFor({ year_label: "2024", set_brand: "Panini Chronicles", sport: "Football" }), []);
    assert.deepEqual(indexFilesFor({ year_label: "", set_brand: "Panini Prizm", sport: "Football" }), []);
  });

  it("a stat-table back whose file never loaded: it loads now, and the # is read", async () => {
    const replay = await replayMiss(ROWS[0], SCAN_DIRECTORY);
    assert.equal(replay.audit.indexHadFile, true);
    assert.equal(replay.before.checklistFiles, 0);
    assert.equal(replay.after.checklistFiles, 1);
    assert.equal(replay.after.number, "332");
    assert.deepEqual(replay.gained, ["number"]);
    assert.equal(replay.nowComplete, true);
  });

  it("a shaky name with the # printed: the player is the checklist's", async () => {
    const replay = await replayMiss(ROWS[1], SCAN_DIRECTORY);
    assert.equal(replay.after.player, "Jaxson Dart");
    assert.deepEqual(replay.gained, ["player"]);
    assert.deepEqual(replay.changed, []);
  });

  it("no name read, the team and a bare back number: the card", async () => {
    const replay = await replayMiss(ROWS[2], SCAN_DIRECTORY);
    assert.deepEqual([replay.after.player, replay.after.year, replay.after.set, replay.after.number], ["Jaxson Dart", "2025", "Panini Prizm", "332"]);
  });

  it("a set with no file stays as it was read, and is the gap to fill", async () => {
    const replay = await replayMiss(ROWS[3], SCAN_DIRECTORY);
    assert.equal(replay.audit.indexHadFile, false);
    assert.equal(replay.after.checklistFiles, 0);
    assert.deepEqual(replay.after.gap, { sport: "Football", year: "2024", set: "Panini Chronicles", reason: "no_checklist" });
    assert.deepEqual(replay.lost, []);
  });

  it("the summary counts what loaded then and now, and lists the missing sets", async () => {
    const replays = [];
    for (const row of ROWS) replays.push(await replayMiss(row, SCAN_DIRECTORY));
    const summary = summarizeReplay(replays);
    assert.equal(summary.misses, 5);
    assert.equal(summary.withBack, 4);
    assert.equal(summary.loadedZeroThen, 4);
    assert.equal(summary.hadFileButLoadedNone, 1);
    assert.equal(summary.noFileInStore, 1);
    assert.ok(summary.loadedZeroNow < summary.loadedZeroThen);
    assert.equal(summary.changedAField, 0, "nothing that was read then reads differently now");
    assert.deepEqual(summary.missingSets, [{ set: "2024 Panini Chronicles Football", misses: 1 }]);
    for (const replay of replays) assert.deepEqual(replay.lost, []);
  });
});
