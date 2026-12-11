/**
 * Take shop-link text ("Pelicans - Buy on eBay") off the team names already in the checklist store.
 * Nothing is fetched and no card is added or removed: a card keeps its number and player, and its
 * team loses only the link's words (lib/cards/checklist-import.ts, cleanTeamName).
 *
 *   npx tsx scripts/clean-checklist-teams.ts            write the files and print what changed
 *   npx tsx scripts/clean-checklist-teams.ts --dry-run  print what would change, write nothing
 */
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cleanTeamName } from "@/lib/cards/checklist-import";
import type { ChecklistProduct, ChecklistRow } from "@/lib/cards/checklists";

const dir = join(process.cwd(), "lib", "cards", "data", "checklists");
const dryRun = process.argv.includes("--dry-run");
let files = 0;
for (const name of readdirSync(dir).filter((file) => file.endsWith(".json") && file !== "index.json").sort()) {
  const path = join(dir, name);
  const product = JSON.parse(readFileSync(path, "utf8")) as ChecklistProduct;
  const cleaned = product.teams.map(cleanTeamName);
  if (cleaned.every((team, at) => team === product.teams[at])) continue;
  // The cleaned names, once each, in the order they were. A name that was only link text is no team.
  const teams = [...new Set(cleaned.filter(Boolean))];
  const moved = cleaned.map((team) => (team ? teams.indexOf(team) : -1));
  let cards = 0;
  const sections = product.sections.map((section) => ({
    ...section,
    cards: section.cards.map((card): ChecklistRow => {
      if (card[2] < 0) return card;
      if (product.teams[card[2]] !== cleaned[card[2]]) cards += 1;
      return [card[0], card[1], moved[card[2]]];
    }),
  }));
  const changed = product.teams.filter((team, at) => team !== cleaned[at]).map((team, at, all) => `"${team}" -> "${cleanTeamName(all[at])}"`);
  console.log(`${name}: ${cards} cards, ${changed.join(", ")}`);
  files += 1;
  if (!dryRun) writeFileSync(path, `${JSON.stringify({ ...product, teams, sections })}\n`);
}
console.log(`${files} files ${dryRun ? "would change" : "changed"}.`);
