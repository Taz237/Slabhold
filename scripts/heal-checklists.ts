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
 * Sources, in order (lib/cards/checklist-heal-plan.ts), read through the same importers as the
 * rest of the store (scripts/import-checklist.ts, scripts/checklist-insider-import.ts):
 *   1. a CSV saved in scripts/checklist-csv/ (Panini's own download from
 *      paniniamerica.net/checklist.html, saved by hand);
 *   2. a Cardboard Connection page, through 2023;
 *   3. a Checklist Insider page, 2024 on, only with --insider-ok. Its Terms of Use allow
 *      personal, non-commercial viewing: pass the flag only once the team has decided that is fine.
 * No source: the set is skipped and the player stays open.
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
import { checklistFileName } from "@/lib/cards/checklists";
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

const inStore = (gap: HealGap) => checklistFilesFor({ years: [gap.year], setBrand: gap.set, sport: gap.sport }).length > 0;
const titleFor = (gap: HealGap, product: string) => `${gap.year} ${product} ${gap.sport}`;

async function heal(gap: HealGap, run: boolean, insiderOk: boolean): Promise<"loaded" | "skipped" | "planned"> {
  const product = storedSetName(gap.set);
  const label = `${gap.year} ${product} (${gap.sport})`;
  const plan = healPlanFor(gap, { csvFiles: readdirSync(csvDir), insiderOk });
  const base = ["--sport", gap.sport, "--year", gap.year, "--product", product];
  if (plan.kind === "skip") {
    console.log(`skip    ${label}: ${plan.why}`);
    return "skipped";
  }
  if (plan.kind === "csv") {
    console.log(`csv     ${label}: scripts/checklist-csv/${plan.file}`);
    if (!run) return "planned";
    return tsx("import-checklist.ts", [...base, "--from", join("scripts", "checklist-csv", plan.file)]) && inStore(gap) ? "loaded" : "skipped";
  }
  console.log(`${plan.kind.padEnd(7)} ${label}: ${plan.urls.join(" , ")}`);
  if (!run) return "planned";
  for (const url of plan.urls) {
    if (plan.kind === "page") {
      tsx("import-checklist.ts", [...base, "--from", url]);
    } else {
      const maker = /^(?:topps|bowman)/i.test(product) ? "Topps" : /^upper deck/i.test(product) ? "Upper Deck" : "Panini";
      const read = tsx("checklist-insider-import.ts", [...base, "--manufacturer", maker, "--title", titleFor(gap, product), "--from", url]);
      const csv = join("scripts", "checklist-csv", `${checklistFileName({ sport: gap.sport, yearLabel: gap.year, product })}.csv`);
      if (read) tsx("import-checklist.ts", [...base, "--from", csv, "--source", url, "--read", new Date().toISOString().slice(0, 10)]);
    }
    await sleep(PAUSE_MS);
    if (JSON.parse(readFileSync(join(root, "lib", "cards", "data", "checklists", "index.json"), "utf8")).some((entry: { file: string }) => entry.file === checklistFileName({ sport: gap.sport, yearLabel: gap.year, product }))) return "loaded";
  }
  return "skipped";
}

async function main() {
  const run = process.argv.includes("--run");
  const insiderOk = process.argv.includes("--insider-ok");
  const file = flag("gaps");
  const gaps: HealGap[] = file ? healGapsFrom(readFileSync(file, "utf8")) : flag("set") ? [{ sport: flag("sport"), year: flag("year"), set: flag("set") }] : [];
  if (gaps.length === 0) {
    console.error('Usage: npx tsx scripts/heal-checklists.ts --gaps <export.json | server.log> [--run] [--insider-ok]\n       npx tsx scripts/heal-checklists.ts --sport Football --year 2024 --set "Panini Absolute" [--run]');
    process.exit(1);
  }
  const todo = gaps.filter((gap) => !inStore(gap));
  console.log(`${gaps.length} asked for, ${gaps.length - todo.length} already in the store.${run ? "" : " Dry run: add --run to read them."}`);
  const counts = { loaded: 0, skipped: 0, planned: 0 };
  for (const gap of todo) counts[await heal(gap, run, insiderOk)] += 1;
  console.log(run ? `${counts.loaded} loaded, ${counts.skipped} skipped (left open).` : `${counts.planned} with a source, ${counts.skipped} with none (left open).`);
}

void main();
