import { CACHE_TTL_MS } from "@/lib/comps/cache-ttl";
import { quickCompIdentityKey, type QuickCompIdentity } from "./identity";
import type { QuickCompLimitReason } from "./limits";

export const QUICK_COMP_CACHE_TAG = "quick-comp";
/** Six hours, the same freshness as the card page's sold comps. */
export const QUICK_COMP_REVALIDATE_SECONDS = CACHE_TTL_MS / 1000;

/**
 * Shared across users: the key has no user id, so a hit is free for everyone. v2: sales are matched
 * by version. v3: every reader and writer shares one entry (makeKeyedCache), so entries stored
 * under the old per-caller keys are left behind.
 */
export function quickCompCacheKey(identity: QuickCompIdentity): string {
  return `quick-comp-v3|${quickCompIdentityKey(identity)}`;
}

/**
 * A cache-only read found nothing to return. Thrown from inside the loader so the miss is not
 * stored. Callers that only want a saved entry catch this and treat it as a miss.
 */
export class QuickCompCacheMiss extends Error {
  constructor() {
    super("miss");
    this.name = "QuickCompCacheMiss";
  }
}

function isCacheMiss(err: unknown): boolean {
  return err instanceof QuickCompCacheMiss || (err instanceof Error && err.name === "QuickCompCacheMiss");
}

/** Thrown from inside the loader so the cache never stores it. */
export class QuickCompFailure extends Error {
  readonly kind: QuickCompLimitReason | "unavailable";
  readonly resetAt: string | null;

  constructor(kind: QuickCompLimitReason | "unavailable", resetAt: string | null = null) {
    super(kind);
    this.name = "QuickCompFailure";
    this.kind = kind;
    this.resetAt = resetAt;
  }
}

/** The shape of next/cache `unstable_cache`, injected so tests use a Map. */
export type CacheFn = <T>(
  load: () => Promise<T>,
  keyParts: string[],
  options: { tags: string[]; revalidate: number },
) => () => Promise<T>;

/**
 * One shared read-through entry per identity. The cap and Trawl run inside
 * `load`, so only a miss spends anything. A throw is never stored.
 */
export function loadSharedQuickComp<T>(
  identity: QuickCompIdentity,
  load: () => Promise<T>,
  cache: CacheFn,
): Promise<T> {
  return cache(load, [quickCompCacheKey(identity)], {
    tags: [QUICK_COMP_CACHE_TAG],
    revalidate: QUICK_COMP_REVALIDATE_SECONDS,
  })();
}

/**
 * The saved entry for this card, or null when there isn't one. A miss is not an error and is not
 * stored. This does not search.
 */
export async function readSharedQuickComp<T>(identity: QuickCompIdentity, cache: CacheFn): Promise<T | null> {
  try {
    return await loadSharedQuickComp<T>(identity, async () => {
      throw new QuickCompCacheMiss();
    }, cache);
  } catch (err) {
    if (isCacheMiss(err)) return null;
    throw err;
  }
}

/** next/cache `unstable_cache` as we call it: the callback, the key parts, the options; the returned function takes the callback's arguments. */
export type UnstableCache = <T, A extends unknown[]>(
  cb: (...args: A) => Promise<T>,
  keyParts: string[],
  options: { tags: string[]; revalidate: number },
) => (...args: A) => Promise<T>;

/**
 * The one callback every shared entry is stored and read with. Next keys an `unstable_cache` entry
 * by the callback's own source text as well as the key parts, so a writer and a reader that pass
 * different callbacks never meet: the reader misses every time. This callback is the same text for
 * everyone and names nothing outside itself (so a build can't shorten it two ways). The loader is
 * handed in as its argument; a function isn't part of the key (it serializes to nothing).
 */
const runLoader = <T>(load: () => Promise<T>): Promise<T> => load();

const CLOCK_SKEW_MS = 60_000;

type Stored<T> = { storedAt: number; value: T };

function isStored<T>(entry: unknown): entry is Stored<T> {
  if (!entry || typeof entry !== "object" || !("storedAt" in entry) || !("value" in entry)) return false;
  return typeof (entry as { storedAt: unknown }).storedAt === "number";
}

/** Still the saved answer: not older than the window, and not from a clock that jumped ahead. */
function withinWindow(storedAt: number, nowMs: number, ttlMs: number): boolean {
  const age = nowMs - storedAt;
  return age <= ttlMs && age >= -CLOCK_SKEW_MS;
}

/** Entries stored before the window id: the payload's own fetch time, when it has one. */
function freshFetchedAt(entry: unknown, nowMs: number, ttlMs: number): boolean {
  if (!entry || typeof entry !== "object" || !("fetchedAt" in entry)) return false;
  const fetchedAt = (entry as { fetchedAt: unknown }).fetchedAt;
  if (typeof fetchedAt !== "string") return false;
  const at = new Date(fetchedAt).getTime();
  return !Number.isNaN(at) && withinWindow(at, nowMs, ttlMs);
}

function readable<T>(entry: unknown, nowMs: number, ttlMs: number): { hit: true; value: T } | { hit: false } {
  if (isStored<T>(entry) && withinWindow(entry.storedAt, nowMs, ttlMs)) return { hit: true, value: entry.value };
  if (freshFetchedAt(entry, nowMs, ttlMs)) return { hit: true, value: entry as T };
  return { hit: false };
}

/**
 * A CacheFn whose entries depend on the key parts alone: whoever stores an entry, anyone asking
 * with the same key parts reads it. A loader that throws is still never stored.
 *
 * The window id is part of the key. Next keeps the previous bytes when a refresh throws, and a
 * cache-only read throws on a miss, so once the 6 hours pass that refresh would leave the old
 * sales in place. A new window is a miss instead: the loader runs and its result replaces what we
 * serve. The previous window is still read when it was stored inside the last 6 hours, so a search
 * is not repeated early. `now` is the clock (tests move it).
 */
export function makeKeyedCache(unstable: UnstableCache, now: () => number = Date.now): CacheFn {
  return <T>(load: () => Promise<T>, keyParts: string[], options: { tags: string[]; revalidate: number }) => {
    const ttlMs = options.revalidate * 1000;
    // Hold the bytes past two windows so a read of the previous one is a normal hit. Freshness is
    // storedAt, not this timer.
    const hold = { tags: options.tags, revalidate: options.revalidate * 2 + 120 };

    const readAt = async (
      parts: string[],
      nowMs: number,
      revalidate: number,
    ): Promise<{ hit: true; value: T } | { hit: false }> => {
      const cached = unstable(runLoader<unknown>, parts, { tags: options.tags, revalidate });
      try {
        const entry = await cached(async () => {
          throw new QuickCompCacheMiss();
        });
        return readable<T>(entry, nowMs, ttlMs);
      } catch (err) {
        if (isCacheMiss(err)) return { hit: false };
        throw err;
      }
    };

    return async () => {
      const nowMs = now();
      const windowId = Math.floor(nowMs / ttlMs);
      const current = await readAt([...keyParts, `w${windowId}`], nowMs, hold.revalidate);
      if (current.hit) return current.value;
      const previous = await readAt([...keyParts, `w${windowId - 1}`], nowMs, hold.revalidate);
      if (previous.hit) return previous.value;
      // Saved before the window id was added. Still inside 6 hours: serve it, no new search.
      const legacy = await readAt(keyParts, nowMs, options.revalidate);
      if (legacy.hit) return legacy.value;

      const value = await load();
      const storedAt = now();
      const write = unstable(runLoader<Stored<T>>, [...keyParts, `w${Math.floor(storedAt / ttlMs)}`], hold);
      await write(async () => ({ storedAt, value }));
      return value;
    };
  };
}
