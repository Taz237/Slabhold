import { checklistFileName, checklistPhrase } from "./checklists";

/**
 * Where a missing checklist can be read from, for scripts/heal-checklists.ts. Pure: it only names
 * the source; the script reads it through the importers the store was built with. Only these:
 *
 *   1. a checklist CSV already saved in scripts/checklist-csv/ (the maker's own download from
 *      paniniamerica.net/checklist.html, saved by hand: that page has no file a script may fetch);
 *   2. a Cardboard Connection product page, through 2023 (its later pages have no player list);
 *   3. a Checklist Insider page, 2024 on, and only when the team has said its terms allow it
 *      (`insiderOk`). Its Terms of Use license the pages for personal, non-commercial viewing, so
 *      this is off until the team decides.
 *
 * No source that fits: the set is skipped and the player stays open. Nothing is guessed.
 */

export type HealGap = { sport: string; year: string; set: string };

export type HealPlan =
  | { kind: "csv"; file: string }
  | { kind: "page"; urls: string[] }
  | { kind: "insider"; urls: string[] }
  | { kind: "skip"; why: string };

const LAST_PAGE_YEAR = 2023;
const HEAL_SPORTS = new Set(["baseball", "basketball", "football", "hockey"]);

const slug = (text: string) => text.toLowerCase().replace(/&/g, " ").replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** The product's name as the two sites spell it in a page address: maker first, "University" in full. */
function pageNames(set: string): string[] {
  const phrase = checklistPhrase(set);
  const full = phrase.replace(/^bowman u\b/, "bowman university");
  const names = new Set<string>();
  if (/^(?:topps|bowman|upper deck|leaf|score|donruss|hoops)\b/.test(full)) names.add(full);
  else names.add(`panini ${full}`);
  if (full === "hoops") names.add("nba hoops").add("topps nba hoops");
  if (full === "topps") names.add("topps series 1").add("topps flagship");
  if (/^topps(?: chrome)? update$/.test(full)) names.add(`${full} series`);
  if (full === "donruss optic" || full === "donruss") names.add(full);
  return [...names].map(slug);
}

/** A gap's plan: the saved CSV when there is one, else a page by its year, else skipped with the reason. */
export function healPlanFor(gap: HealGap, options: { csvFiles: readonly string[]; insiderOk?: boolean }): HealPlan {
  const sport = gap.sport.trim().toLowerCase();
  const start = Number(/^\d{4}/.exec(gap.year.trim())?.[0] ?? 0);
  if (!HEAL_SPORTS.has(sport) || !start || !checklistPhrase(gap.set)) return { kind: "skip", why: "Needs a sport, a year and a set." };
  const file = `${checklistFileName({ sport: gap.sport, yearLabel: gap.year, product: gap.set })}.csv`;
  const saved = options.csvFiles.find((name) => name.toLowerCase() === file) ?? options.csvFiles.find((name) => name.toLowerCase().endsWith(".csv") && sameCsv(name, gap));
  if (saved) return { kind: "csv", file: saved };
  const year = slug(gap.year);
  if (start <= LAST_PAGE_YEAR) {
    const league = sport === "football" ? ["-nfl", ""] : sport === "basketball" ? ["-nba", ""] : [""];
    return { kind: "page", urls: pageNames(gap.set).flatMap((name) => league.map((mark) => `https://www.cardboardconnection.com/${year}-${name}-${sport}${mark}-cards`)).slice(0, 4) };
  }
  if (!options.insiderOk) return { kind: "skip", why: "No saved CSV. A 2024+ page needs the team's OK on Checklist Insider's terms (--insider-ok)." };
  return { kind: "insider", urls: pageNames(gap.set).map((name) => `https://www.checklistinsider.com/${year}-${name}-${sport}`).slice(0, 4) };
}

/** A saved CSV named for this year, sport and product under another spelling of the set. */
function sameCsv(name: string, gap: HealGap): boolean {
  const match = /^(\d{4}(?:-\d{2})?)-(baseball|basketball|football|hockey)-(.+)\.csv$/.exec(name.toLowerCase());
  if (!match) return false;
  return match[1] === slug(gap.year) && match[2] === gap.sport.toLowerCase() && checklistPhrase(match[3].replace(/-/g, " ")) === checklistPhrase(gap.set);
}

/** Gaps from an export of public.checklist_gaps (JSON rows) or from "[checklist-gap] {...}" log lines. Most asked first. */
export function healGapsFrom(text: string): HealGap[] {
  const rows: Record<string, unknown>[] = [];
  const trimmed = text.trim();
  if (trimmed.startsWith("[") && !trimmed.startsWith("[checklist-gap]")) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (Array.isArray(parsed)) rows.push(...parsed.filter((row): row is Record<string, unknown> => Boolean(row) && typeof row === "object"));
    } catch {
      // Not JSON: read as log lines below.
    }
  }
  if (rows.length === 0) {
    for (const line of trimmed.split(/\r?\n/)) {
      const at = line.indexOf("[checklist-gap] ");
      if (at < 0) continue;
      try {
        rows.push(JSON.parse(line.slice(at + "[checklist-gap] ".length)) as Record<string, unknown>);
      } catch {
        // A cut-off line is skipped.
      }
    }
  }
  const counted = new Map<string, { gap: HealGap; asks: number }>();
  for (const row of rows) {
    const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
    const gap = { sport: text(row.sport), year: text(row.year_label ?? row.year), set: text(row.set_brand ?? row.set) };
    if (!gap.year || !gap.set) continue;
    const key = `${gap.sport.toLowerCase()}|${gap.year}|${checklistPhrase(gap.set)}`;
    const asks = typeof row.asks === "number" ? row.asks : 1;
    const seen = counted.get(key);
    if (seen) seen.asks += asks;
    else counted.set(key, { gap, asks });
  }
  return [...counted.values()].sort((a, b) => b.asks - a.asks).map((item) => item.gap);
}
