import "@/lib/test/server-only-stub";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CACHE_TTL_MS } from "@/lib/comps/cache-ttl";
import {
  loadSharedQuickComp,
  makeKeyedCache,
  QUICK_COMP_REVALIDATE_SECONDS,
  readSharedQuickComp,
  type UnstableCache,
} from "./cache";
import type { QuickCompIdentity } from "./identity";
import { QUICK_COMP_DAY_MS, windowResetAt } from "./limits";
import { getQuickComp, type QuickCompDeps } from "./lookup";
import { QUICK_COMP_DAILY_MESSAGE, QUICK_COMP_HOURLY_MESSAGE, quickCompLimitMessage } from "./respond";

const identity: QuickCompIdentity = {
  playerName: "Fixture Player",
  year: 2023,
  yearLabel: "2023",
  setBrand: "Prizm",
  cardNumber: "12",
  parallel: "Base",
  grade: "PSA 10",
};

/**
 * Next's shared cache: a value inside the window is returned and the loader is not called.
 * Once the window has passed, the loader runs. If that loader throws, the old value stays and is
 * served as current. That is the bug a cache-only read hits, because its loader refuses.
 */
function nextStaleCache(now: () => number) {
  const store = new Map<string, { value: unknown; at: number }>();
  const unstable: UnstableCache = (cb, keyParts, options) => {
    const fixedKey = `${cb.toString()}-${keyParts.join(",")}`;
    return async (...args) => {
      const key = `${fixedKey}-${JSON.stringify(args)}`;
      const hit = store.get(key);
      const ttlMs = options.revalidate * 1000;
      if (hit && now() - hit.at <= ttlMs) return hit.value as Awaited<ReturnType<typeof cb>>;
      try {
        const value = await cb(...args);
        store.set(key, { value, at: now() });
        return value;
      } catch (err) {
        if (hit) {
          hit.at = now();
          return hit.value as Awaited<ReturnType<typeof cb>>;
        }
        throw err;
      }
    };
  };
  return { unstable, store };
}

function clockCache(now: () => number) {
  return makeKeyedCache(nextStaleCache(now).unstable, now);
}

/** A value stored before the window id, keyed the old way (no `w` part). */
function legacyCache(now: () => number, legacy: { value: unknown; at: number } | null) {
  const inner = nextStaleCache(now);
  const unstable: UnstableCache = (cb, keyParts, options) => {
    const read = inner.unstable(cb, keyParts, options);
    const oldKey = !keyParts.some((part) => /^w-?\d+$/.test(part));
    return async (...args) => {
      if (oldKey && legacy && now() - legacy.at <= options.revalidate * 1000) {
        return legacy.value as Awaited<ReturnType<typeof cb>>;
      }
      return read(...args);
    };
  };
  return makeKeyedCache(unstable, now);
}

const aligned = Math.floor(Date.parse("2026-12-01T00:00:00.000Z") / CACHE_TTL_MS) * CACHE_TTL_MS;

describe("quick comp cache refresh", () => {
  it("a missing entry is a plain miss and is not stored", async () => {
    const now = () => aligned;
    const cache = clockCache(now);
    assert.equal(await readSharedQuickComp(identity, cache), null);
    assert.equal(await readSharedQuickComp(identity, cache), null);
    let loads = 0;
    const value = await loadSharedQuickComp(identity, async () => {
      loads += 1;
      return { price: 12.64 };
    }, cache);
    assert.equal(loads, 1);
    assert.deepEqual(value, { price: 12.64 });
    assert.deepEqual(await readSharedQuickComp(identity, cache), { price: 12.64 });
  });

  it("an expired entry is refreshed and the new sales replace the old", async () => {
    const now = { t: aligned };
    const cache = clockCache(() => now.t);
    let loads = 0;
    const first = await loadSharedQuickComp(identity, async () => {
      loads += 1;
      return { price: 25 };
    }, cache);
    assert.deepEqual(first, { price: 25 });
    assert.equal(loads, 1);

    now.t = aligned + 60 * 60 * 1000;
    const inside = await loadSharedQuickComp(identity, async () => {
      loads += 1;
      return { price: 99 };
    }, cache);
    assert.equal(loads, 1, "a fresh entry is served and does not search");
    assert.deepEqual(inside, { price: 25 });

    // Written a minute before the window rolls, still inside 6 hours a minute after.
    const boundary = { t: aligned + CACHE_TTL_MS - 60_000 };
    const boundaryCache = clockCache(() => boundary.t);
    let boundaryLoads = 0;
    await loadSharedQuickComp(identity, async () => {
      boundaryLoads += 1;
      return { price: 25 };
    }, boundaryCache);
    boundary.t = aligned + CACHE_TTL_MS + 60_000;
    const still = await loadSharedQuickComp(identity, async () => {
      boundaryLoads += 1;
      return { price: 99 };
    }, boundaryCache);
    assert.equal(boundaryLoads, 1);
    assert.deepEqual(still, { price: 25 });

    now.t = aligned + CACHE_TTL_MS + 1;
    assert.equal(await readSharedQuickComp<typeof first>(identity, cache), null);
    const replaced = await loadSharedQuickComp(identity, async () => {
      loads += 1;
      return { price: 12.64 };
    }, cache);
    assert.equal(loads, 2);
    assert.deepEqual(replaced, { price: 12.64 });
    assert.deepEqual(await readSharedQuickComp(identity, cache), { price: 12.64 });
    assert.equal(QUICK_COMP_REVALIDATE_SECONDS * 1000, CACHE_TTL_MS);
  });

  it("an entry stored the old way is served inside the window and refreshed after it", async () => {
    const now = { t: aligned + 60 * 60 * 1000 };
    const fresh = legacyCache(() => now.t, {
      value: { price: 25, fetchedAt: new Date(aligned).toISOString() },
      at: aligned,
    });
    let loads = 0;
    const served = await loadSharedQuickComp(identity, async () => {
      loads += 1;
      return { price: 99, fetchedAt: new Date(now.t).toISOString() };
    }, fresh);
    assert.equal(loads, 0);
    assert.deepEqual(served, { price: 25, fetchedAt: new Date(aligned).toISOString() });

    const later = { t: aligned + CACHE_TTL_MS + 1 };
    const stale = legacyCache(() => later.t, {
      value: { price: 25, fetchedAt: new Date(aligned).toISOString() },
      at: aligned,
    });
    const replaced = await loadSharedQuickComp(identity, async () => {
      loads += 1;
      return { price: 12.64, fetchedAt: new Date(later.t).toISOString() };
    }, stale);
    assert.equal(loads, 1);
    assert.deepEqual(replaced, { price: 12.64, fetchedAt: new Date(later.t).toISOString() });
    assert.deepEqual(await readSharedQuickComp(identity, stale), replaced);
  });
});

function sold(price: number) {
  return {
    ok: true as const,
    rateLimitRemaining: null,
    body: {
      site: "EBAY_US",
      currency: "USD",
      query: [] as string[],
      count: 1,
      credits_charged: 2,
      results: [
        {
          title: "2023 Prizm Fixture Player #12 PSA 10",
          sale_price: price,
          shipping_price: 0,
          currency: "USD",
          condition: "Graded",
          condition_raw: null,
          date_sold: "2026-11-28",
          buying_format: "AUCTION",
          item_id: `fixture-${price}`,
          item_link: "https://example.test/item",
          image_url: null,
          details: { grading: { graded: true, grader: "PSA", grade: "10", condition: null } },
        },
      ],
    },
  };
}

describe("quick comp lookup after the window", () => {
  it("serves a fresh entry with no search, then replaces it once the window has passed", async () => {
    const now = { t: aligned };
    const cache = clockCache(() => now.t);
    const fetched: number[] = [];
    const deps = (): Partial<QuickCompDeps> => ({
      source: () => "trawl",
      hasTrawlKey: () => true,
      cache,
      now: () => now.t,
      limits: { consumeDaily: async () => true, consumeHourly: async () => true },
      fetchSold: async () => {
        const price = fetched.length === 0 ? 25 : 12.64;
        fetched.push(price);
        return sold(price);
      },
    });

    const first = await getQuickComp(identity, "fixture-user", deps());
    assert.equal(first.ok, true);
    if (first.ok) assert.equal(first.payload.comps[0]?.soldPrice, 25);
    assert.deepEqual(fetched, [25]);

    now.t = aligned + 60 * 60 * 1000;
    const again = await getQuickComp(identity, "fixture-user", deps());
    assert.equal(again.ok, true);
    if (again.ok) assert.equal(again.payload.comps[0]?.soldPrice, 25);
    assert.deepEqual(fetched, [25]);

    now.t = aligned + CACHE_TTL_MS + 1;
    assert.equal(await readSharedQuickComp(identity, cache), null);
    const refreshed = await getQuickComp(identity, "fixture-user", deps());
    assert.equal(refreshed.ok, true);
    if (refreshed.ok) assert.equal(refreshed.payload.comps[0]?.soldPrice, 12.64);
    assert.deepEqual(fetched, [25, 12.64]);
    const saved = await readSharedQuickComp<{ comps: { soldPrice?: number }[] }>(identity, cache);
    assert.ok(saved);
    assert.equal(saved.comps[0]?.soldPrice, 12.64);
  });

  it("a cap hit after the window still gives the cap message and does not serve the old sales", async () => {
    const now = { t: aligned };
    const cache = clockCache(() => now.t);
    let fetched = 0;
    let blockDaily = false;
    let dailyCalls = 0;
    let hourlyCalls = 0;
    const deps = (): Partial<QuickCompDeps> => ({
      source: () => "trawl",
      hasTrawlKey: () => true,
      cache,
      now: () => now.t,
      limits: {
        consumeDaily: async () => {
          dailyCalls += 1;
          return !blockDaily;
        },
        consumeHourly: async () => {
          hourlyCalls += 1;
          return true;
        },
      },
      fetchSold: async () => {
        fetched += 1;
        return sold(25);
      },
    });

    const first = await getQuickComp(identity, "fixture-user", deps());
    assert.equal(first.ok, true);
    assert.equal(fetched, 1);
    assert.equal(dailyCalls, 1);
    assert.equal(hourlyCalls, 1);

    now.t = aligned + CACHE_TTL_MS + 1;
    blockDaily = true;
    const capped = await getQuickComp(identity, "fixture-user", deps());
    assert.deepEqual(capped, { ok: false, reason: "daily", resetAt: windowResetAt(QUICK_COMP_DAY_MS, now.t) });
    assert.equal(quickCompLimitMessage("daily"), QUICK_COMP_DAILY_MESSAGE);
    assert.equal(QUICK_COMP_DAILY_MESSAGE, "You've used today's comps. Saved ones still open");
    assert.equal(quickCompLimitMessage("hourly"), QUICK_COMP_HOURLY_MESSAGE);
    assert.equal(QUICK_COMP_HOURLY_MESSAGE, "You're checking comps quickly. Try again in a few minutes");
    assert.equal(fetched, 1, "a cap hit does not search");
    assert.equal(dailyCalls, 2);
    assert.equal(hourlyCalls, 1, "the daily cap stops before the hourly cap");
    assert.equal(await readSharedQuickComp(identity, cache), null);
  });
});
