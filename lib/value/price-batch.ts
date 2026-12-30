import { CompsResultError } from "@/lib/comps/comps-result-cache";
import { recentSales, withoutOldBesideNew } from "@/lib/comps/match";
import { sharedCompValue } from "@/lib/comps/shared-value";
import type { CleanedSale, SoldCompCard } from "@/lib/comps/types";
import type { CardValueSale } from "@/lib/value/types";

/** A cent. Anything smaller is not a price. */
export const MIN_SALE_PRICE = 0.01;

/**
 * How long a sale borrowed from another card's saved batch can count.
 * A sale exactly this old still counts. The card's own batch is not limited.
 */
export const BORROWED_SALE_MAX_AGE_DAYS = 90;

const DAY_MS = 24 * 60 * 60 * 1000;

/** A fallback sale still carrying its item id, so flags and dedupe can see it. */
export type FallbackSale = CardValueSale & { itemId?: string | null };

/** One sold_comps_cache row. Only the newest fetched_at batch is used. */
export type CachedCompRow = {
  item_id?: string | null;
  title?: string | null;
  price?: number | string | null;
  currency?: string | null;
  sold_at?: string | null;
  grader?: string | null;
  grade?: string | null;
  url?: string | null;
  fetched_at?: string | null;
};

/**
 * Shared read across similar cards. The subject's own batch and identical
 * copies are not part of this cap: a busy neighbor cannot push them out.
 */
export const SOLD_CACHE_ROW_LIMIT = 480;

/**
 * Hosted Supabase PostgREST max_rows. A higher `.limit()` still comes back
 * with at most this many rows, and the cut is silent.
 */
export const POSTGREST_MAX_ROWS = 1000;

/** How many exact keys fit in one response at the shared per-key page size. */
const EXACT_KEYS_PER_READ = Math.max(1, Math.floor(POSTGREST_MAX_ROWS / SOLD_CACHE_ROW_LIMIT));

/** Chunk reads in flight at once. Enough to overlap, not one query per key. */
export const PRICE_BATCH_READ_CONCURRENCY = 4;

const SALE_COLUMNS =
  "query_key, item_id, title, price, currency, sold_at, grader, grade, url, fetched_at";

type CacheReadRow = CachedCompRow & { query_key?: string | null };

type CacheResponse = { data: unknown; error: { message: string } | null };

interface CacheFilter extends PromiseLike<CacheResponse> {
  in(column: string, values: readonly string[]): CacheFilter;
  order(column: string, options?: { ascending?: boolean }): CacheFilter;
  limit(count: number): CacheFilter;
}

/** The Supabase builder gains filters only after select. */
export type SoldCacheClient = {
  from(table: string): unknown;
};

function cacheFilter(client: SoldCacheClient): CacheFilter {
  const query = client.from("sold_comps_cache") as { select(columns: string): CacheFilter };
  return query.select(SALE_COLUMNS);
}

function groupByQueryKey(rows: readonly CacheReadRow[]): Map<string, CacheReadRow[]> {
  const grouped = new Map<string, CacheReadRow[]>();
  for (const row of rows) {
    const key = String(row.query_key ?? "");
    if (!key) continue;
    const list = grouped.get(key) ?? [];
    list.push(row);
    grouped.set(key, list);
  }
  return grouped;
}

function storeNewest(out: Map<string, CachedCompRow[]>, rows: readonly CacheReadRow[]): void {
  for (const [key, batch] of groupByQueryKey(rows)) {
    if (!out.has(key)) continue;
    out.set(key, newestBatchRows(batch));
  }
}

/**
 * Keys a full page may have sliced. A missing key fell off the end.
 * A key whose newest row sits on the cutoff may have more of that batch.
 */
function cutQueryKeys(
  keys: readonly string[],
  rows: readonly CacheReadRow[],
  limit: number,
): string[] {
  if (rows.length < limit) return [];
  const grouped = groupByQueryKey(rows);
  const cutoff = String(rows[rows.length - 1]?.fetched_at ?? "");
  return keys.filter((key) => {
    const batch = grouped.get(key);
    if (!batch?.length) return true;
    let newest = "";
    for (const row of batch) {
      const fetched = String(row.fetched_at ?? "");
      if (fetched > newest) newest = fetched;
    }
    return newest <= cutoff;
  });
}

function chunkKeys(keys: readonly string[], size: number): string[][] {
  const chunks: string[][] = [];
  for (let index = 0; index < keys.length; index += size) {
    chunks.push(keys.slice(index, index + size));
  }
  return chunks;
}

/** One `.in` whose limit stays within the PostgREST cap. */
async function readInKeys(
  client: SoldCacheClient,
  queryKeys: readonly string[],
  rowLimit: number,
): Promise<CacheReadRow[]> {
  const { data, error } = await cacheFilter(client)
    .in("query_key", queryKeys)
    .order("fetched_at", { ascending: false })
    .limit(Math.min(rowLimit, POSTGREST_MAX_ROWS));
  if (error) throw new CompsResultError(error.message);
  return (data ?? []) as CacheReadRow[];
}

type ReadTask = { keys: readonly string[]; rowLimit: number; reread: boolean };

/**
 * Pages of keys that fit under 1000 rows. A full page may be missing the
 * oldest rows, so each cut key is queued on its own at the server cap.
 * Chunk reads and those re-reads share one queue of at most 4 workers.
 */
async function readKeysWithinCap(
  client: SoldCacheClient,
  keys: readonly string[],
  out: Map<string, CachedCompRow[]>,
): Promise<void> {
  const queue: ReadTask[] = chunkKeys(keys, EXACT_KEYS_PER_READ).map((chunk) => ({
    keys: chunk,
    rowLimit: Math.min(chunk.length * SOLD_CACHE_ROW_LIMIT, POSTGREST_MAX_ROWS),
    reread: false,
  }));
  if (!queue.length) return;

  let next = 0;
  let active = 0;
  let failed = false;
  let firstError: CompsResultError | null = null;
  const waiters: Array<() => void> = [];

  const wake = () => {
    const pending = waiters.splice(0);
    for (const resolve of pending) resolve();
  };

  const fail = (err: unknown) => {
    if (failed) return;
    failed = true;
    firstError =
      err instanceof CompsResultError
        ? err
        : new CompsResultError(err instanceof Error ? err.message : "comps unavailable");
  };

  const take = (): ReadTask | null => {
    if (failed || next >= queue.length) return null;
    const task = queue[next];
    next += 1;
    return task ?? null;
  };

  const run = async (task: ReadTask) => {
    const rows = await readInKeys(client, task.keys, task.rowLimit);
    storeNewest(out, rows);
    if (task.reread) return;
    const cap = Math.min(task.rowLimit, POSTGREST_MAX_ROWS);
    if (rows.length < cap) return;
    for (const key of cutQueryKeys(task.keys, rows, cap)) {
      // One key, capped at 1000 rows. That holds while Trawl max_pages=1,
      // because one fetch batch is not larger than that page.
      queue.push({ keys: [key], rowLimit: POSTGREST_MAX_ROWS, reread: true });
    }
  };

  const worker = async () => {
    while (!failed) {
      const task = take();
      if (!task) {
        if (failed || active === 0) return;
        await new Promise<void>((resolve) => {
          waiters.push(resolve);
        });
        continue;
      }
      active += 1;
      try {
        await run(task);
      } catch (err) {
        fail(err);
      } finally {
        active -= 1;
        wake();
      }
    }
  };

  const workers = Math.min(PRICE_BATCH_READ_CONCURRENCY, queue.length);
  await Promise.all(Array.from({ length: workers }, () => worker()));
  if (firstError) throw firstError;
}

/**
 * Newest batch for every key. Exact keys (this card and identical copies)
 * are read in chunks under the PostgREST cap, so a busy neighbor cannot
 * push them out and 59 copies are not 60 full-table queries. A page that
 * fills its limit is re-read per key, still under that cap.
 */
export async function readNewestBatches(
  client: SoldCacheClient,
  keys: readonly string[],
  protectedKeys: readonly string[] = [],
): Promise<Map<string, CachedCompRow[]>> {
  const unique = [...new Set([...keys, ...protectedKeys].filter(Boolean))];
  const keep = new Set(protectedKeys.filter(Boolean));
  const out = new Map<string, CachedCompRow[]>();
  for (const key of unique) out.set(key, []);
  if (!unique.length) return out;

  const exactKeys = unique.filter((key) => keep.has(key));
  const rest = unique.filter((key) => !keep.has(key));
  // Two lists with no key in common, so neither waits for the other.
  await Promise.all([readKeysWithinCap(client, exactKeys, out), readSharedCap(client, rest, out)]);
  return out;
}

/** Similar cards, in one read that shares SOLD_CACHE_ROW_LIMIT. A key the limit cut is re-read. */
async function readSharedCap(
  client: SoldCacheClient,
  rest: readonly string[],
  out: Map<string, CachedCompRow[]>,
): Promise<void> {
  if (!rest.length) return;
  const { data, error } = await cacheFilter(client)
    .in("query_key", rest)
    .order("fetched_at", { ascending: false })
    .limit(SOLD_CACHE_ROW_LIMIT);
  if (error) throw new CompsResultError(error.message);
  const rows = (data ?? []) as CacheReadRow[];
  storeNewest(out, rows);
  if (rows.length >= Math.min(SOLD_CACHE_ROW_LIMIT, POSTGREST_MAX_ROWS)) {
    const cutKeys = cutQueryKeys(rest, rows, SOLD_CACHE_ROW_LIMIT);
    if (cutKeys.length) await readKeysWithinCap(client, cutKeys, out);
  }
}

/** Rows from the latest fetch. Older batches and the empty marker are dropped. */
export function newestBatchRows<T extends { fetched_at?: string | null; item_id?: string | null }>(
  rows: readonly T[],
): T[] {
  let newest = "";
  for (const row of rows) {
    const fetched = row.fetched_at ?? "";
    if (fetched > newest) newest = fetched;
  }
  if (!newest) return [];
  return rows.filter((row) => row.fetched_at === newest && row.item_id !== "__empty__");
}

/**
 * True when a borrowed sale's sold date is within 90 days of now, including
 * exactly 90 days. A missing or unreadable date does not count. Do not use
 * this on the card's own batch.
 */
export function borrowedSaleCounts(soldAt: string | null | undefined, now: Date): boolean {
  if (typeof soldAt !== "string") return false;
  const text = soldAt.trim();
  if (!text) return false;
  const soldMs = Date.parse(text);
  if (!Number.isFinite(soldMs)) return false;
  return now.getTime() - soldMs <= BORROWED_SALE_MAX_AGE_DAYS * DAY_MS;
}

/** The rows of a borrowed batch that are still recent enough to use. */
export function limitBorrowedBatch(rows: readonly CachedCompRow[], now: Date): CachedCompRow[] {
  return rows.filter((row) => borrowedSaleCounts(row.sold_at, now));
}

export function cleanedFromCacheRows(rows: readonly CachedCompRow[]): CleanedSale[] {
  const sales: CleanedSale[] = [];
  for (const row of newestBatchRows(rows)) {
    const itemId = (row.item_id ?? "").trim();
    if (!itemId || itemId === "__empty__") continue;
    const price = typeof row.price === "number" ? row.price : Number(row.price);
    if (!Number.isFinite(price) || price < MIN_SALE_PRICE) continue;
    sales.push({
      itemId,
      title: (row.title ?? "").trim(),
      price,
      currency: row.currency ?? null,
      soldAt: row.sold_at ?? row.fetched_at ?? "",
      grader: row.grader ?? null,
      grade: row.grade ?? null,
      url: row.url ?? "",
    });
  }
  return sales;
}

/**
 * Fallback sales for one card.
 * The newest batch is re-matched with the current rules and gets the same
 * price-outlier pass as a fresh answer (sharedCompValue), then the owner's
 * flagged item ids are removed, the same order as the card page.
 */
export function fallbackSales(
  card: SoldCompCard,
  rows: readonly CachedCompRow[],
  flaggedItemIds: ReadonlySet<string>,
): FallbackSale[] {
  const matched = sharedCompValue(card, cleanedFromCacheRows(rows)).sales;
  return matched
    .filter(
      (sale) =>
        sale.itemId &&
        !flaggedItemIds.has(sale.itemId) &&
        sale.price >= MIN_SALE_PRICE,
    )
    .map((sale) => ({ itemId: sale.itemId, price: sale.price, soldAt: sale.soldAt }));
}

/**
 * One exact-sale list. The subject owner's flags apply to every batch,
 * including an identical public copy. Dedupe by item id, and by price plus
 * day only when the sale has no id. The id is dropped after that.
 */
export function mergeExactSales(
  subjectFlaggedItemIds: ReadonlySet<string>,
  groups: readonly (readonly FallbackSale[])[],
  now: Date = new Date(),
): CardValueSale[] {
  const seen = new Set<string>();
  const out: CardValueSale[] = [];
  for (const group of groups) {
    for (const sale of group) {
      const itemId = (sale.itemId ?? "").trim();
      if (itemId && subjectFlaggedItemIds.has(itemId)) continue;
      if (!Number.isFinite(sale.price) || sale.price < MIN_SALE_PRICE) continue;
      const day = (sale.soldAt ?? "").slice(0, 10);
      const key = itemId ? `item:${itemId}` : `price:${sale.price}|${day}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ price: sale.price, soldAt: sale.soldAt ?? null });
    }
  }
  return withoutOldBesideNew(recentSales(out), now.getTime());
}
