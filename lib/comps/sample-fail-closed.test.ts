import "@/lib/test/server-only-stub";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { compsSourceFor, getCompsSource, getSoldComps } from "./index";
import { getQuickComp } from "@/lib/quick-comp/lookup";
import type { SoldCompCard } from "./types";

const env = process.env as Record<string, string | undefined>;
const KEYS = ["NODE_ENV", "VERCEL_ENV", "COMPS_SOURCE", "TRAWL_API_KEY"] as const;
const saved = Object.fromEntries(KEYS.map((key) => [key, env[key]]));

const card: SoldCompCard = {
  id: "fixture-card",
  playerName: "Fixture Player",
  year: 2023,
  yearLabel: "2023",
  setBrand: "Panini Prizm",
  cardNumber: "12",
  parallel: "Base",
  conditionType: "graded",
  grade: "PSA 10",
};

const realFetch = globalThis.fetch;
const realWarn = console.warn;
let fetches = 0;
let warnings: string[] = [];

beforeEach(() => {
  for (const key of KEYS) delete env[key];
  fetches = 0;
  warnings = [];
  globalThis.fetch = (async () => {
    fetches += 1;
    throw new Error("no network in tests");
  }) as typeof fetch;
  console.warn = (...args: unknown[]) => {
    warnings.push(args.map(String).join(" "));
  };
});

afterEach(() => {
  globalThis.fetch = realFetch;
  console.warn = realWarn;
  for (const key of KEYS) {
    if (saved[key] == null) delete env[key];
    else env[key] = saved[key];
  }
});

describe("sample data fails closed in production (fix 11)", () => {
  it("logs one server warning, however many times the setting is read", () => {
    env.NODE_ENV = "production";
    assert.equal(getCompsSource(), "none");
    assert.equal(getCompsSource(), "none");
    assert.equal(getCompsSource(), "none");
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /COMPS_SOURCE/);
  });

  it("a missing setting is none in production, by NODE_ENV or VERCEL_ENV", () => {
    assert.equal(compsSourceFor({ NODE_ENV: "production" }), "none");
    assert.equal(compsSourceFor({ VERCEL_ENV: "production" }), "none");
    assert.equal(compsSourceFor({ NODE_ENV: "production", COMPS_SOURCE: "  " }), "none");
  });

  it("a set value is kept in production", () => {
    assert.equal(compsSourceFor({ NODE_ENV: "production", COMPS_SOURCE: "trawl" }), "trawl");
    assert.equal(compsSourceFor({ VERCEL_ENV: "production", COMPS_SOURCE: "sample" }), "sample");
  });

  it("local dev, preview and tests still fall back to sample data", () => {
    assert.equal(compsSourceFor({}), "sample");
    assert.equal(compsSourceFor({ NODE_ENV: "development" }), "sample");
    assert.equal(compsSourceFor({ NODE_ENV: "test" }), "sample");
    assert.equal(compsSourceFor({ VERCEL_ENV: "preview" }), "sample");
  });

  it("the card page gets the normal empty state in production, never sample listings", async () => {
    env.VERCEL_ENV = "production";
    const result = await getSoldComps(card);
    assert.ok(result.ok);
    assert.equal(result.payload.sample, false);
    assert.notEqual(result.payload.source, "sample");
    assert.notEqual(result.payload.source, "off");
    assert.deepEqual(result.payload.comps, []);
    assert.equal(result.payload.count, 0);
    assert.equal(result.payload.median, null);
    assert.equal(fetches, 0, "no Trawl or database call");
  });

  it("Quick Comp gets the normal empty state in production, never sample listings", async () => {
    env.NODE_ENV = "production";
    const result = await getQuickComp(
      { playerName: "Fixture Player", year: 2023, yearLabel: "2023", setBrand: "Prizm", cardNumber: "12", parallel: "Base", grade: "PSA 10" },
      "fixture-user",
    );
    assert.ok(result.ok);
    assert.equal(result.payload.sample, false);
    assert.deepEqual(result.payload.comps, []);
    assert.equal(result.payload.count, 0);
    assert.equal(fetches, 0, "no Trawl call");
  });

  it("local dev still gets labelled sample listings", async () => {
    env.NODE_ENV = "development";
    const result = await getSoldComps(card);
    assert.ok(result.ok);
    assert.equal(result.payload.sample, true);
    assert.equal(result.payload.source, "sample");
    assert.ok(result.payload.comps.length > 0);
    assert.equal(warnings.length, 0);
  });
});
