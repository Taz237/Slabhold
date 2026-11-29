import { checklistNumberKey, type ChecklistProduct, type ChecklistRow, type ChecklistSection } from "./checklists";

const CACHE_MAX_SECTIONS = 400;
const CACHE_MAX_CARDS = 12000;
const cacheText = (value: unknown, limit: number) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, limit) : "");

/**
 * A checklist from the cache table (public.checklist_cache), field by field: nothing is trusted as
 * it came. Text only: the set, year, sport, source, the day it was read and the card rows. Null
 * for anything that isn't a whole checklist.
 */
export function checklistProductFromCache(value: unknown): ChecklistProduct | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const sport = cacheText(raw.sport, 24);
  const yearLabel = cacheText(raw.yearLabel, 12);
  const product = cacheText(raw.product, 80);
  if (!sport || !product || !/^\d{4}(?:-\d{2})?$/.test(yearLabel)) return null;
  const teams = Array.isArray(raw.teams) ? raw.teams.slice(0, 2000).map((team) => cacheText(team, 80)) : [];
  if (!Array.isArray(raw.sections)) return null;
  const sections: ChecklistSection[] = [];
  let count = 0;
  for (const item of raw.sections.slice(0, CACHE_MAX_SECTIONS)) {
    if (!item || typeof item !== "object") continue;
    const section = item as Record<string, unknown>;
    const name = cacheText(section.name, 120);
    if (!name || !Array.isArray(section.cards)) continue;
    const cards: ChecklistRow[] = [];
    for (const row of section.cards) {
      if (count >= CACHE_MAX_CARDS) break;
      if (!Array.isArray(row)) continue;
      const number = cacheText(row[0], 20);
      const player = cacheText(row[1], 80);
      const team = typeof row[2] === "number" && Number.isInteger(row[2]) && row[2] >= 0 && row[2] < teams.length ? row[2] : -1;
      if (!checklistNumberKey(number) || !player) continue;
      cards.push([number, player, team]);
      count += 1;
    }
    if (cards.length > 0) sections.push({ name, cards });
  }
  if (sections.length === 0) return null;
  return { sport, yearLabel, product, source: cacheText(raw.source, 300), read: /^\d{4}-\d{2}-\d{2}$/.test(cacheText(raw.read, 10)) ? cacheText(raw.read, 10) : "", teams, sections };
}
