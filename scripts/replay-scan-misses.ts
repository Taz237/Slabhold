/**
 * Replay logged scan misses through today's scanner, offline, and print the audit.
 *
 *   npx tsx scripts/replay-scan-misses.ts misses.json
 *   npx tsx scripts/replay-scan-misses.ts misses.json --rows     one line per miss as well
 *
 * `misses.json` is a JSON export of public.scan_misses, taken by the team with a read-only SELECT
 * (this script never connects to a database):
 *
 *   select created_at, reason, kind, front_lines, back_lines, player_name, sport, year_label,
 *          set_brand, card_number, searched
 *   from public.scan_misses
 *   where created_at >= '2026-11-18'
 *   order by created_at desc
 *   limit 94;
 *
 * The export holds the text the phone read (no photos, no user ids). Keep it out of the repo.
 *
 * For each miss: the year, set and sport it logged, whether the store had a file for them, how
 * many checklist files it loaded then, and what the same lines read as now with the checklist
 * files in the repo. No catalog search and no sold titles are used, so "now" is the floor: the
 * live scanner has both on top.
 */
import { readFileSync } from "node:fs";
import { SCAN_DIRECTORY } from "@/lib/players/scan-directory";
import { replayMiss, summarizeReplay, type MissReplay, type MissRow } from "@/lib/scan/miss-replay";

async function main() {
  const file = process.argv[2];
  if (!file || file.startsWith("--")) {
    console.error("Usage: npx tsx scripts/replay-scan-misses.ts <misses.json> [--rows]");
    process.exit(1);
  }
  const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
  const rows = (Array.isArray(parsed) ? parsed : []) as MissRow[];
  const replays: MissReplay[] = [];
  for (const row of rows) replays.push(await replayMiss(row, SCAN_DIRECTORY));
  if (process.argv.includes("--rows")) {
    console.log("year | set | sport | file in store | files then | files now | open now | gained | changed");
    for (const replay of replays) {
      console.log(
        [
          replay.before.year || "-",
          replay.before.set || "-",
          replay.before.sport || "-",
          replay.audit.indexHadFile ? "yes" : "no",
          replay.before.checklistFiles,
          replay.after.checklistFiles,
          replay.after.open.join(",") || "none",
          replay.gained.join(",") || "-",
          replay.changed.join(",") || "-",
        ].join(" | "),
      );
    }
  }
  const summary = summarizeReplay(replays);
  console.log(`Misses replayed: ${summary.misses} (${summary.withBack} had the back)`);
  console.log(`Loaded 0 checklist files: ${summary.loadedZeroThen} then, ${summary.loadedZeroNow} now`);
  console.log(`  of those then: ${summary.hadFileButLoadedNone} had a file in the store that didn't load, ${summary.noFileInStore} read a year and set with no file`);
  console.log(`Every field read now (player, year, set, card #): ${summary.nowComplete}`);
  console.log(`Gained a field: ${summary.gainedAField}. Reads differently from the log (check by hand): ${summary.changedAField}`);
  console.log("Sets with no checklist, most missed first:");
  for (const item of summary.missingSets) console.log(`  ${item.misses}  ${item.set}`);
  if (summary.missingSets.length === 0) console.log("  none");
}

void main();
