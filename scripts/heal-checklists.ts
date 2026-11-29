/**
 * Fill the checklists scans asked for (the self-heal queue: lib/scan/checklist-heal.ts). Run by
 * the team, never by the web server, and never against the production database: it reads an
 * export of the queue and writes checklist files in the repo, for a PR.
 *
 *   npx tsx scripts/heal-checklists.ts --gaps gaps.json            what each gap would be read from
 *   npx tsx scripts/heal-checklists.ts --gaps gaps.json --run      read them, one at a time
 *   npx tsx scripts/heal-checklists.ts --sport Football --year 2024 --set "Panini Absolute" --run
 *
 * `--gaps` is rows exported from public.checklist_gaps (JSON), or a server log with
 * "[checklist-gap]" lines. Sets already in the store are left out.
 *
 * Sources, in order (lib/cards/checklist-heal-plan.ts), read through the same importer as the
 * rest of the store (scripts/import-checklist.ts):
 *   1. a CSV saved in scripts/checklist-csv/ (Panini's own download from
 *      paniniamerica.net/checklist.html, saved by hand);
 *   2. a Cardboard Connection page, through 2023.
 * No source: the set is skipped and the player stays open. The skip line names the file to save.
 *
 * Fetches are one at a time with a pause between them. Nothing is typed in by hand. Each import
 * writes its row in lib/cards/data/checklists/index.json; add the set to lib/cards/data/SOURCES.md.
 */
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { checklistFilesFor } from "@/lib/cards/checklist-load";
import { healGapsFrom, healPlanFor, type HealGap } from "@/lib/cards/checklist-heal-plan";
import type { ChecklistIndexEntry } from "@/lib/cards/checklists";
import { storedSetName } from "@/lib/cards/product-data";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const csvDir = join(root, "scripts", "checklist-csv");
const PAUSE_MS = 8000;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function flag(name: string): string {
  const at = process.argv.indexOf(`--${name}`);
  const value = at >= 0 ? process.argv[at + 1] : "";
  return value && !value.startsWith("--") ? value : "";
}

function tsx(script: string, args: string[]): boolean {
  const done = spawnSync("npx", ["tsx", join("scripts", script), ...args], { cwd: root, stdio: "inherit" });
  return done.status === 0;
}

/** The index file as it is on disk now: an import just run has written to it. */
const inStoreNow = (gap: HealGap) =>
  checklistFilesFor({ years: [gap.year], setBrand: gap.set, sport: gap.sport }, JSON.parse(readFileSync(join(root, "lib", "cards", "data", "checklists", "index.json"), "utf8")) as ChecklistIndexEntry[]).length > 0;
const inStore = (gap: HealGap) => checklistFilesFor({ years: [gap.year], setBrand: gap.set, sport: gap.sport }).length > 0;

async function heal(gap: HealGap, run: boolean): Promise<"loaded" | "skipped" | "planned"> {
  const product = storedSetName(gap.set);
  const label = `${gap.year} ${product} (${gap.sport})`;
  const plan = healPlanFor(gap, { csvFiles: readdirSync(csvDir) });
  const base = ["--sport", gap.sport, "--year", gap.year, "--product", product];
  if (plan.kind === "skip") {
    console.log(`skip    ${label}: ${plan.why}`);
    return "skipped";
  }
  if (plan.kind === "csv") {
    console.log(`csv     ${label}: scripts/checklist-csv/${plan.file}`);
    if (!run) return "planned";
    return tsx("import-checklist.ts", [...base, "--from", join("scripts", "checklist-csv", plan.file)]) && inStoreNow(gap) ? "loaded" : "skipped";
  }
  console.log(`page    ${label}: ${plan.urls.join(" , ")}`);
  if (!run) return "planned";
  for (const url of plan.urls) {
    tsx("import-checklist.ts", [...base, "--from", url]);
    await sleep(PAUSE_MS);
    if (inStoreNow(gap)) return "loaded";
  }
  return "skipped";
}

async function main() {
  const run = process.argv.includes("--run");
  const file = flag("gaps");
  const gaps: HealGap[] = file ? healGapsFrom(readFileSync(file, "utf8")) : flag("set") ? [{ sport: flag("sport"), year: flag("year"), set: flag("set") }] : [];
  if (gaps.length === 0) {
    console.error('Usage: npx tsx scripts/heal-checklists.ts --gaps <export.json | server.log> [--run]\n       npx tsx scripts/heal-checklists.ts --sport Football --year 2024 --set "Panini Absolute" [--run]');
    process.exit(1);
  }
  const todo = gaps.filter((gap) => !inStore(gap));
  console.log(`${gaps.length} asked for, ${gaps.length - todo.length} already in the store.${run ? "" : " Dry run: add --run to read them."}`);
  const counts = { loaded: 0, skipped: 0, planned: 0 };
  for (const gap of todo) counts[await heal(gap, run)] += 1;
  console.log(run ? `${counts.loaded} loaded, ${counts.skipped} skipped (left open).` : `${counts.planned} with a source, ${counts.skipped} with none (left open).`);
}

void main();
