import "@/lib/test/server-only-stub";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { join } from "node:path";
import {
  createTtlCache,
  MOVING_TODAY_CACHE_SECONDS,
  MOVING_TODAY_ERROR_CACHE_MS,
  movingTodayCacheControl,
} from "./cache";

function read(path: string) {
  return readFileSync(join(process.cwd(), path), "utf8");
}

describe("Moving today cache", () => {
  it("keeps a value for 30 minutes, shares one miss, and retries a failure", async () => {
    assert.equal(MOVING_TODAY_CACHE_SECONDS, 1800);
    assert.match(movingTodayCacheControl(), /s-maxage=1800/);
    assert.match(movingTodayCacheControl(), /max-age=0/);

    let now = 1_000;
    let loads = 0;
    const cache = createTtlCache<string>(MOVING_TODAY_CACHE_SECONDS * 1000, () => now);
    const first = cache.read(async () => {
      loads += 1;
      return "sales";
    });
    const second = cache.read(async () => {
      loads += 1;
      return "other";
    });
    assert.equal(await first, "sales");
    assert.equal(await second, "sales");
    assert.equal(loads, 1);

    now += MOVING_TODAY_CACHE_SECONDS * 1000 - 1;
    assert.equal(await cache.read(async () => "fresh"), "sales");
    now += 1;
    assert.equal(await cache.read(async () => "fresh"), "fresh");

    const flaky = createTtlCache<string>(MOVING_TODAY_CACHE_SECONDS * 1000, () => 0);
    await assert.rejects(flaky.read(async () => Promise.reject(new Error("db"))));
    assert.equal(await flaky.read(async () => "recovered"), "recovered");
  });

  it("retries a failed read after 60 seconds and keeps a success", async () => {
    assert.equal(MOVING_TODAY_ERROR_CACHE_MS, 60_000);
    let now = 5_000;
    let calls = 0;
    const cache = createTtlCache<string>(
      MOVING_TODAY_CACHE_SECONDS * 1000,
      () => now,
      MOVING_TODAY_ERROR_CACHE_MS,
    );
    await assert.rejects(
      cache.read(async () => {
        calls += 1;
        throw new Error("db");
      }),
    );
    assert.equal(calls, 1);
    now += MOVING_TODAY_ERROR_CACHE_MS - 1;
    await assert.rejects(
      cache.read(async () => {
        calls += 1;
        throw new Error("again");
      }),
    );
    assert.equal(calls, 1);
    now += 1;
    await assert.rejects(
      cache.read(async () => {
        calls += 1;
        throw new Error("still");
      }),
    );
    assert.equal(calls, 2);
    await assert.rejects(
      cache.read(async () => {
        calls += 1;
        return "";
      }),
    );
    assert.equal(calls, 2);

    now += MOVING_TODAY_ERROR_CACHE_MS;
    assert.equal(
      await cache.read(async () => {
        calls += 1;
        return "";
      }),
      "",
    );
    assert.equal(calls, 3);
    now += MOVING_TODAY_CACHE_SECONDS * 1000 - 1;
    assert.equal(
      await cache.read(async () => {
        calls += 1;
        return "fresh";
      }),
      "",
    );
    assert.equal(calls, 3);
  });

  it("caches the server read for 30 minutes and does not cache a failed response", () => {
    const load = read("lib/moving-today/load.ts");
    const route = read("app/api/moving-today/route.ts");
    assert.match(load, /unstable_cache/);
    assert.match(load, /revalidate: MOVING_TODAY_CACHE_SECONDS/);
    assert.match(load, /memoryCache\.read/);
    assert.match(route, /getMovingToday/);
    assert.match(route, /movingTodayCacheControl/);
    assert.match(route, /private, no-store/);
    const home = read("app/(app)/page.tsx");
    // Home renders per request now (the signed-in first screen); the movers
    // row keeps its own shared cache, and nothing per viewer is cached.
    assert.doesNotMatch(home, /export const revalidate|use cache|force-static/);
    assert.doesNotMatch(home, /cookies\(|no-store|connection\(/);
    assert.match(load, /freshenMovingToday/);
    assert.match(load, /MOVING_TODAY_ERROR_CACHE_MS/);
    const cachedCall = load.indexOf("unstable_cache(");
    const freshenCall = load.indexOf("return freshenMovingToday");
    assert.ok(cachedCall > 0 && freshenCall > cachedCall);
    // Home and the catalog feed don't read the movers; the share image and the API route do.
    assert.doesNotMatch(home, /getMovingToday|moving-today\/load/);
    assert.doesNotMatch(read("app/(app)/catalog/page.tsx"), /getMovingToday/);
    assert.match(read("app/api/moving-today/route.ts"), /getMovingToday\(\)/);
    const slot = read("components/home-feed.tsx");
    assert.doesNotMatch(slot, /connection\(/);
    assert.doesNotMatch(slot, /MovingToday/);
    assert.doesNotMatch(read("app/(app)/page.tsx"), /export const revalidate/);
    assert.match(load, /sold_comps_cache/);
    assert.match(load, /\["moving-today-v3"\]/);
    assert.doesNotMatch(load, /moving-today-v2/);
    assert.match(load, /from\("public_cards"\)\s*\.select\(NEWEST_COLUMNS\)\s*\.order\("created_at", \{ ascending: false \}\)\s*\.limit\(limit\)/);
    assert.match(load, /created_at, estimated_value/);
    assert.match(load, /MOVING_MONTH_DAYS/);
    assert.match(load, /readNewestPublicCards\(admin, MOVING_PUBLIC_CAP\)/);
    assert.match(load, /updatedAt/);
    assert.match(load, /T00:00:00Z/);
    assert.match(load, /comp_flags/);
    assert.match(load, /\.order\("sold_at", \{ ascending: false \}\)/);
    const historyQuery = load.slice(load.indexOf("const historyStart"));
    const historyOrder = historyQuery.indexOf('.order("sold_at", { ascending: false })');
    const historyLimit = historyQuery.indexOf(".limit(HISTORY_LIMIT)");
    assert.ok(historyOrder > 0 && historyOrder < historyLimit);
  });
});

describe("For You placement", () => {
  it("stays off the timeline, with Your collection today gone", () => {
    const feed = read("components/feed-view.tsx");
    const tabs = feed.indexOf("<LaneTabs");
    const grouping = feed.indexOf("presentForYouFeed(visible");
    const map = feed.indexOf("shownEntries.map");
    assert.ok(tabs > 0);
    assert.doesNotMatch(feed, /MovingToday|movingToday|MoversSignedIn/);
    assert.ok(grouping > 0 && grouping < map);
    assert.doesNotMatch(feed, /WhatsNewCard|whats-new/);
    assert.match(feed, /<NewPostsPill/);
    assert.match(feed, /showWelcome \? <HomeBrowse \/> : null/);
    assert.doesNotMatch(feed, /CollectionToday|collection-today/);
    assert.doesNotMatch(feed, /card_value_history|shouldShowYourCardsSinceYesterday/);
    assert.doesNotMatch(read("components/home-feed.tsx"), /CollectionToday/);
    const ui = read("components/timeline-ui.tsx");
    assert.match(ui, /For You/);
    assert.match(ui, /New posts/);
    assert.match(ui, /h-\[2px\]/);
    assert.match(ui, /rounded-full bg-\[#7C3AED\]" \/>/);
  });

  it("keeps the Collection value history", () => {
    assert.ok(read("components/charts/value-chart.tsx").length > 0);
    assert.match(read("components/portfolio-hero.tsx"), /<ValueChart/);
  });
});
