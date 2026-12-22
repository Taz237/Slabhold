import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import type { SportsCard } from "@/lib/types";
import { nextCollectorBadge } from "./next-badge";

const ORIGIN = "https://project.supabase.co";
const previous = process.env.NEXT_PUBLIC_SUPABASE_URL;
process.env.NEXT_PUBLIC_SUPABASE_URL = ORIGIN;
after(() => {
  if (previous === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  else process.env.NEXT_PUBLIC_SUPABASE_URL = previous;
});

const NOW = new Date("2026-12-22T12:00:00Z");
const cards = (count: number, photo = true) =>
  Array.from({ length: count }, (_, i) => ({
    id: `c${i}`,
    playerName: `Player ${i}`,
    year: 2024,
    setBrand: "Prizm",
    parallel: "Base",
    conditionType: "raw",
    isPublic: false,
    photoDataUrl: photo ? `${ORIGIN}/storage/v1/object/public/card-photos/u1/${i}.jpg` : null,
    // One a day, so the daily cap never bites.
    createdAt: new Date(NOW.getTime() - (i + 1) * 864e5).toISOString(),
  })) as unknown as SportsCard[];

describe("the next badge on Collection", () => {
  it("shows from the first card, since Bronze is always within 10", () => {
    assert.deepEqual(nextCollectorBadge(cards(1), "u1", NOW, []), { tier: "bronze", count: 1, target: 10 });
  });

  it("shows only when it is close", () => {
    assert.equal(nextCollectorBadge(cards(12), "u1", NOW, ["bronze"]), null, "13 to go and under 60%");
    assert.deepEqual(nextCollectorBadge(cards(15), "u1", NOW, ["bronze"]), { tier: "silver", count: 15, target: 25 });
    assert.equal(nextCollectorBadge(cards(101), "u1", NOW, ["bronze", "silver", "gold", "platinum"]), null);
  });

  it("never promises a badge they already hold, after deleting a card", () => {
    assert.equal(nextCollectorBadge(cards(24), "u1", NOW, ["bronze", "silver"]), null);
  });

  it("says nothing when the badges they hold don't match the count, like an account that can't earn them", () => {
    assert.equal(nextCollectorBadge(cards(20), "u1", NOW, []), null);
  });

  it("counts what the badge counts: no photo, no credit", () => {
    assert.equal(nextCollectorBadge(cards(9, false), "u1", NOW, []), null);
    assert.equal(nextCollectorBadge([], "u1", NOW, []), null);
  });
});
