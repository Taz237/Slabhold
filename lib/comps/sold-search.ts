import type { SoldSearchPlan } from "./match";
import type { TrawlSoldResult } from "./types";

/** One page of Trawl sold results is about 50. A page this long is read as full. */
export const TRAWL_PAGE_SIZE = 50;
/** A card with this many exact sales has enough for an estimate: no second call. */
export const ENOUGH_EXACT_SALES = 3;
/** The most Trawl calls one refresh of one card makes. Each call costs credits. */
export const MAX_TRAWL_CALLS_PER_REFRESH = 2;

export type SoldSearchFetch = (
  query: string,
  options: { days: number; maxPages: number },
) => Promise<{ ok: true; body: { results?: TrawlSoldResult[] | null } } | { ok: false }>;

export type SoldSearchResult =
  | { ok: true; results: TrawlSoldResult[]; calls: number; queries: string[] }
  | { ok: false };

function mergeById(first: TrawlSoldResult[], second: TrawlSoldResult[]): TrawlSoldResult[] {
  const seen = new Set(first.map((result) => result.item_id));
  return [...first, ...second.filter((result) => !seen.has(result.item_id))];
}

/**
 * The sold search for one refresh: 1 Trawl call, and a second only when the first found fewer than
 * 3 exact sales and one of these holds:
 *   - the first page came back full, so more sales sit behind it: the same search, 2 pages;
 *   - the plan has a looser search and the first found fewer exact sales than it asks for (none
 *     for a respelled name, fewer than 3 for a title with no card number): that search, 1 page.
 * A search with no card number that only the checklist allows (plan.capped) also needs room under
 * the daily cap on those. Never a third call. A failed or refused second call keeps the first results.
 */
export async function runSoldSearch(input: {
  plan: SoldSearchPlan;
  fetchSold: SoldSearchFetch;
  /** How many of these results the strict matcher keeps for the card. */
  kept: (results: TrawlSoldResult[]) => number;
  /** The rate limit for a second call. False skips it. */
  allowSecond?: () => Promise<boolean>;
  /** The daily cap on searches with no card number (plan.capped). Missing or false skips it. */
  allowNumberless?: () => Promise<boolean>;
  days?: number;
}): Promise<SoldSearchResult> {
  const days = input.days ?? 90;
  const first = await input.fetchSold(input.plan.primary, { days, maxPages: 1 });
  if (!first.ok) return { ok: false };
  const results = first.body.results ?? [];
  const done: SoldSearchResult = { ok: true, results, calls: 1, queries: [input.plan.primary] };

  const exact = input.kept(results);
  if (exact >= ENOUGH_EXACT_SALES) return done;
  let second =
    results.length >= TRAWL_PAGE_SIZE
      ? { query: input.plan.primary, maxPages: 2 }
      : exact < (input.plan.looserBelow ?? 1) && input.plan.looser && input.plan.looser !== input.plan.primary
        ? { query: input.plan.looser, maxPages: 1 }
        : null;
  if (!second) return done;
  // The shared cap first: once it's used up, nobody spends their own hourly lookups on a search that won't run.
  if (input.plan.capped && second.query === input.plan.looser && !(await input.allowNumberless?.().catch(() => false))) {
    const before = input.plan.uncapped;
    if (!before || exact >= before.looserBelow || before.looser === input.plan.primary) return done;
    second = { query: before.looser, maxPages: 1 };
  }
  if (input.allowSecond && !(await input.allowSecond())) return done;

  const more = await input.fetchSold(second.query, { days, maxPages: second.maxPages }).catch(() => ({ ok: false as const }));
  if (!more.ok) return done;
  return {
    ok: true,
    results: mergeById(results, more.body.results ?? []),
    calls: 2,
    queries: [input.plan.primary, second.query],
  };
}
