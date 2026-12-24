import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { saveTodayWhenIdle } from "@/lib/collection/save-today";
import { keptRows } from "@/lib/collection/use-value-history";
import { installDom } from "@/lib/test/dom";
import type { CardValueResult } from "@/lib/value/types";
import { forgetLastCardValues, resetCardValuesRateLimit, sameCardValues, useCardValues } from "@/lib/value/use-card-values";

installDom();
process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://localhost:5999";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= "fixture-key";


const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");
const priced = (median: number): CardValueResult => ({
  status: "ok",
  median,
  low: median - 5,
  high: median + 5,
  nSales: 4,
  matchedAt: "2026-12-01T00:00:00.000Z",
});

type Seen = ReturnType<typeof useCardValues>;
let root: Root;
let answer: () => Promise<Response>;
const ok = (values: Record<string, CardValueResult>) => async () => new Response(JSON.stringify({ values }), { status: 200 });

function open(ids: string[], keep = true) {
  const seen: Seen[] = [];
  function Probe(): ReactNode {
    seen.push(useCardValues(ids, null, { keep }));
    return null;
  }
  return { seen, element: createElement(Probe) };
}
const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 20)));

/** Opens Collection's price read, lets it land, and closes the screen. */
async function visit(ids: string[], keep = true) {
  const { seen, element } = open(ids, keep);
  root = createRoot(document.createElement("div"));
  await act(async () => root.render(element));
  await settle();
  await act(async () => root.unmount());
  return seen;
}

describe("opening Collection again", { concurrency: 1 }, () => {
  beforeEach(() => {
    forgetLastCardValues();
    (globalThis as { fetch?: unknown }).fetch = () => answer();
  });
  afterEach(() => forgetLastCardValues());

  it("draws the last prices at once, says they aren't checked yet, then takes the new ones", async () => {
    answer = ok({ a: priced(20) });
    const first = await visit(["a", "b"]);
    assert.equal(first[0].loading, true, "a first open waits");
    answer = ok({ a: priced(30) });
    const again = await visit(["a", "b"]);
    assert.equal(again[0].loading, false, "no skeleton, though b has no price");
    assert.equal(again[0].held, true);
    assert.equal(again[0].values.get("a")?.median, 20);
    assert.ok(again.every((state) => !state.loading), "never back to a skeleton");
    assert.equal(again.at(-1)?.held, false);
    assert.equal(again.at(-1)?.values.get("a")?.median, 30);
  });

  it("keeps the same map when nothing changed, so no tile redraws", async () => {
    answer = ok({ a: priced(20) });
    await visit(["a"]);
    const again = await visit(["a"]);
    assert.equal(again.at(-1)?.values, again[0].values);
  });

  it("starts clean for other cards, after an edit, and on screens that don't ask", async () => {
    answer = ok({ a: priced(20) });
    await visit(["a"]);
    assert.equal((await visit(["z"]))[0].values.size, 0, "another account's cards");
    await visit(["a"]);
    assert.equal((await visit(["a"], false))[0].loading, true);
    forgetLastCardValues();
    assert.equal((await visit(["a"]))[0].loading, true);
    assert.match(read("lib/value/use-card-values.ts"), /scheduleCardValueRefresh\(cardId: string\) \{\s*if \(!cardId\) return;\s*forgetLastCardValues\(\);/);
  });

  it("still says so when the new read fails", async () => {
    answer = ok({ a: priced(20) });
    await visit(["a"]);
    answer = async () => new Response("", { status: 429 });
    const again = await visit(["a"]);
    assert.equal(again.at(-1)?.error, true);
    assert.equal(again.at(-1)?.held, false);
    resetCardValuesRateLimit();
  });

  it("compares since your last look only against checked prices", () => {
    assert.match(read("components/dashboard.tsx"), /useSinceVisit\([^\n]*!valuesHeld/);
  });
});

describe("Collection does less work", () => {
  it("tells the same prices and rows from new ones", () => {
    const a = new Map([["a", priced(1)]]);
    assert.equal(sameCardValues(a, new Map([["a", priced(1)]])), true);
    assert.equal(sameCardValues(a, new Map([["a", priced(2)]])), false);
    assert.equal(sameCardValues(a, new Map([["b", priced(1)]])), false);
    const rows = [{ snapshot_date: "2026-12-01", value: 5 }];
    assert.equal(keptRows(rows, [{ snapshot_date: "2026-12-01", value: 5 }]), rows);
    const next = [{ snapshot_date: "2026-12-01", value: 6 }];
    assert.equal(keptRows(rows, next), next);
  });

  it("skips tiles off screen, but never cuts off a tile being touched", () => {
    const css = read("app/globals.css");
    const tile = css.slice(css.indexOf(".collection-grid > [data-tile] {"));
    assert.match(tile.slice(0, tile.indexOf("}")), /content-visibility: auto;\s*contain-intrinsic-block-size: auto /);
    assert.match(css, /\.collection-grid > \[data-tile\]:is\(:hover, :active, :focus-within\),\s*\.collection-grid > \[data-tile\]:has\(\[data-pressed\]\) \{\s*content-visibility: visible;/);
  });

  it("saves today's total when opened from inside the app, once the screen is idle", async () => {
    const calls: unknown[] = [];
    const send = (async (url: string, init?: RequestInit) => (calls.push([url, init?.method]), new Response(null, { status: 204 }))) as typeof fetch;
    let idle: (() => void) | null = null;
    (window as unknown as { requestIdleCallback: unknown }).requestIdleCallback = (work: () => void) => ((idle = work), 1);
    (window as unknown as { cancelIdleCallback: unknown }).cancelIdleCallback = () => {};
    saveTodayWhenIdle(send);
    assert.deepEqual(calls, []);
    (idle as (() => void) | null)?.();
    assert.deepEqual(calls, [["/api/collection/snapshot", "POST"]]);
    const route = read("app/api/collection/snapshot/route.ts");
    assert.match(route, /crossSiteRejection\(request\)/);
    assert.match(route, /if \(!userId\) return new Response\(null, \{ status: 401 \}\);/);
    assert.match(route, /runOncePerUser\(`open:\$\{userId\}`/);
  });
});
