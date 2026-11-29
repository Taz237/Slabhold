import { checklistProductFromCache } from "./checklist-cache";
import type { ChecklistProduct } from "./checklists";
import type { ChecklistCacheReader } from "./checklist-load";

/**
 * The phone's read of the checklist cache: GET /api/scan/checklists, for a year and set the store
 * has no file for. Text only goes up (the years, the set, the sport) and checklist rows come back,
 * each checked field by field. Any failure is an empty list: the scan goes on without it.
 */
export const fetchCachedChecklists: ChecklistCacheReader = async (card) => {
  const query = new URLSearchParams({ years: card.years.slice(0, 2).join(","), set: card.setBrand, sport: card.sport });
  const response = await fetch(`/api/scan/checklists?${query}`, { cache: "no-store" });
  if (!response.ok) return [];
  const body = (await response.json()) as { products?: unknown };
  if (!Array.isArray(body?.products)) return [];
  return body.products.map(checklistProductFromCache).filter((product): product is ChecklistProduct => Boolean(product));
};
