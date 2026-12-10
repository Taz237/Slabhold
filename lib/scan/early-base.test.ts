import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loadChecklistsFor } from "@/lib/cards/checklist-load";
import { parallelMatchKey } from "@/lib/cards/parallels";
import { loadProductData } from "@/lib/cards/product-data";
import { INDEXED_DIRECTORY } from "@/lib/players/directory";
import { SCAN_DIRECTORY } from "@/lib/players/scan-directory";
import { initialChoice } from "./confirm";
import { hadEarlyParallel } from "./early-parallels";
import { lookupLiveSolds, type LiveSoldsDeps } from "./live-solds";
import { rankScanMatches, scanChecklistKey, type ScanMatch, type SoldTitle } from "./match";
import { scanReadFrom } from "./session";
import { versionChoicesFor } from "./version-list";
import type { TrawlSoldResult } from "@/lib/comps/types";

/**
 * A raw card from before parallels existed comes back as Base, with no "Pick your version".
 * Only when nothing says otherwise: the set had no early parallel (Tiffany, Glossy, Gold), the
 * card shows no serial, parallel word, autograph or insert, its # read, and none of its sold
 * titles name another version. Everything else asks as before. Slabs are untouched.
 */

async function top(front: string[], options: { kind?: "card" | "slab"; back?: string[] | null; titles?: SoldTitle[] } = {}): Promise<ScanMatch | undefined> {
  const read = scanReadFrom({ lines: front, backLines: options.back ?? null, kind: options.kind ?? "card", image: null }, SCAN_DIRECTORY);
  const key = scanChecklistKey(read, SCAN_DIRECTORY);
  const checklists = key ? await loadChecklistsFor(key) : [];
  return rankScanMatches(read, [], { directory: SCAN_DIRECTORY, products: await loadProductData(), soldTitles: options.titles ?? [], checklists }).matches[0];
}

const names = (match: ScanMatch | undefined) => (match ? versionChoicesFor(match).map((option) => option.name) : []);
const isBase = (name: string) => parallelMatchKey(name) === "base";

const MANTLE = ["1952 TOPPS", "MICKEY MANTLE", "#311"];
const GRETZKY = ["1979-80 O-PEE-CHEE", "WAYNE GRETZKY", "#18"];
const JORDAN = ["1986-87 FLEER", "MICHAEL JORDAN", "#57"];
const GRIFFEY = ["1989 UPPER DECK", "KEN GRIFFEY JR", "#1"];

describe("a raw card from before parallels existed", () => {
  for (const front of [MANTLE, GRETZKY, JORDAN, GRIFFEY]) {
    it(`${front[0]} ${front[1]}: Base, likely, with nothing asked`, async () => {
      const match = await top(front);
      assert.equal(match?.parallel, "Base");
      assert.equal(match?.sureness.parallel, "likely");
      assert.equal(match?.parallelSource, "era");
      assert.equal(match?.serialRun, null);
      // The sheet opens on Base: no "Pick your version".
      assert.deepEqual(initialChoice(match!), { name: "Base", serialRun: null });
    });
  }

  it("a set that had an early parallel is still asked: 1987 Topps (Tiffany), 1992 Topps (Gold)", async () => {
    for (const front of [["1987 TOPPS", "BARRY BONDS", "#320"], ["1992 TOPPS", "CAL RIPKEN", "#40"]]) {
      const match = await top(front);
      assert.ok(match, front.join(" "));
      assert.equal(match.parallel, "", front.join(" "));
      assert.equal(match.sureness.parallel, "unsure", front.join(" "));
    }
  });

  it("a season that ends in -93 is never settled, in any brand", async () => {
    for (const front of [["1992-93 TOPPS", "SHAQUILLE O'NEAL", "#362"], ["1992-93 UPPER DECK", "SHAQUILLE O'NEAL", "#1"], ["1992-93 FLEER", "MICHAEL JORDAN", "#32"]]) {
      const match = await top(front);
      assert.ok(match, front.join(" "));
      assert.equal(match.parallel, "", front.join(" "));
    }
  });

  it("a sold title that names another version keeps it asked", async () => {
    for (const word of ["Tiffany", "Glossy", "Gold", "Desert Shield"]) {
      const titles: SoldTitle[] = [
        { title: "1989 Upper Deck Ken Griffey Jr #1 RC", price: 60 },
        { title: `1989 Upper Deck Ken Griffey Jr #1 ${word}`, price: 400 },
      ];
      const match = await top(GRIFFEY, { titles });
      assert.equal(match?.parallel, "", word);
    }
    // Titles that name no version change nothing.
    const plain = await top(GRIFFEY, { titles: [{ title: "1989 Upper Deck Ken Griffey Jr #1 RC Star Rookie", price: 60 }] });
    assert.equal(plain?.parallel, "Base");
  });

  it("1990 Donruss: Base alone is offered, never the modern Press Proofs", async () => {
    const match = await top(["1990 DONRUSS", "KEN GRIFFEY JR", "#365"]);
    assert.ok(match);
    assert.ok(names(match).every(isBase), names(match).join(", "));
    assert.ok(!(match.versions ?? []).some((option) => /press proof/i.test(option.name)));
    assert.ok(!match.parallelOptions.some((option) => /press proof/i.test(option.name)));
  });

  it("a set on the early-parallel list still offers Base alone, asked", async () => {
    const match = await top(["1988 FLEER", "TOM GLAVINE", "#539"]);
    assert.ok(match);
    assert.equal(match.parallel, "");
    assert.ok(names(match).every(isBase), names(match).join(", "));
  });

  it("nothing else moves: 1993 on, a card # not read, a numbered card", async () => {
    assert.equal((await top(["1993 TOPPS", "DEREK JETER", "#98"]))?.parallel, "");
    assert.equal((await top(["2011 TOPPS UPDATE", "MIKE TROUT", "#US175"]))?.parallel, "");
    // The card # is open: which of his cards this is isn't known, so neither is its version.
    assert.notEqual((await top(["1989 UPPER DECK", "KEN GRIFFEY JR"]))?.parallel, "Base");
    // A serial read: never Base.
    const numbered = await top([...GRIFFEY, "12/100"]);
    assert.notEqual(numbered?.parallel, "Base");
  });

  it("an autograph is never settled as Base", async () => {
    const signed = await top([...GRIFFEY, "CERTIFIED AUTOGRAPH"]);
    assert.ok(signed?.isAuto, "the fixture reads as an autograph");
    assert.notEqual(signed?.parallel, "Base");
  });

  it("slabs are as they were", async () => {
    // A label read whole, with no variety line, on a pre-1993 set with no list: Base, sure (as before).
    const slab = await top(["PSA", "1989 UPPER DECK", "KEN GRIFFEY JR", "#1", "GEM MT 10", "12345678"], { kind: "slab" });
    assert.ok(slab?.grade, "the fixture reads as a slab");
    assert.equal(slab?.parallel, "Base");
    assert.equal(slab?.sureness.parallel, "sure");
    assert.equal(slab?.parallelSource, undefined);
    // 1992-93 on a slab follows the slab's own rule, untouched by the raw one.
    const season = await top(["PSA", "1992-93 UPPER DECK", "SHAQUILLE O'NEAL", "#1", "GEM MT 10", "12345678"], { kind: "slab" });
    assert.equal(season?.parallel, "Base");
    assert.equal(season?.sureness.parallel, "sure");
    assert.equal(season?.parallelSource, undefined);
    // A slab of a 1990 Donruss keeps the list it had.
    const before = await top(["PSA", "1990 DONRUSS", "KEN GRIFFEY JR", "#365", "GEM MT 10", "12345678"], { kind: "slab" });
    assert.equal(before?.parallel, "Base");
    assert.equal(before?.sureness.parallel, "sure");
  });
});

describe("the early-parallel list", () => {
  it("names the sets that had one, by year", () => {
    assert.equal(hadEarlyParallel("1987", "Topps"), true);
    assert.equal(hadEarlyParallel("1984", "Topps Traded"), true);
    assert.equal(hadEarlyParallel("1992", "Topps"), true);
    assert.equal(hadEarlyParallel("1983", "Topps"), false);
    assert.equal(hadEarlyParallel("1989", "Bowman"), true);
    assert.equal(hadEarlyParallel("1988", "Fleer"), true);
    assert.equal(hadEarlyParallel("1989", "Fleer Update"), true);
    assert.equal(hadEarlyParallel("1986-87", "Fleer"), false);
    assert.equal(hadEarlyParallel("1988", "Score"), true);
    assert.equal(hadEarlyParallel("1992", "Leaf"), true);
    assert.equal(hadEarlyParallel("1991", "Wild Card"), true);
    assert.equal(hadEarlyParallel("1992", "Classic Four Sport"), true);
    assert.equal(hadEarlyParallel("1989", "Upper Deck"), false);
    assert.equal(hadEarlyParallel("1952", "Topps"), false);
    // Every brand, the season parallels arrived in.
    assert.equal(hadEarlyParallel("1992-93", "Upper Deck"), true);
    assert.equal(hadEarlyParallel("1992-93", "Fleer"), true);
    // The maker's name before the set doesn't hide it.
    assert.equal(hadEarlyParallel("1988", "Panini Score"), true);
  });
});

function sold(title: string, price: number, id: number): TrawlSoldResult {
  return {
    title,
    sale_price: price,
    shipping_price: null,
    currency: "USD",
    condition: "Ungraded",
    condition_raw: null,
    date_sold: "2026-11-10T18:00:00.000Z",
    buying_format: "Auction",
    item_id: `early-${id}`,
    item_link: "",
    image_url: null,
    details: { grading: { graded: false, grader: null, grade: null, condition: null } },
  };
}

function liveDeps(live: TrawlSoldResult[]): LiveSoldsDeps {
  return {
    directory: INDEXED_DIRECTORY,
    products: async () => [],
    cachedTitles: async () => [],
    quickCompCache: async () => null,
    liveSearch: async () => ({ ok: true, results: live, fetchedAt: "2026-11-12T16:00:00.000Z" }),
    storeQuickComp: async () => {},
  };
}

describe("live sold titles and a Base settled by its era", () => {
  it("titles that name no other version: Base stays, priced from its own sales", async () => {
    const live = [1, 2, 3].map((id) => sold("1989 Upper Deck Ken Griffey Jr #1 Star Rookie RC", 50 + id, id));
    const result = await lookupLiveSolds({ capture: { lines: GRIFFEY, backLines: null, kind: "card" }, rows: [] }, "user-1", liveDeps(live));
    assert.equal(result.matches[0]?.parallel, "Base");
    assert.equal(result.comp.status, "ok");
  });

  it("a title that names Tiffany: the version opens again, with a Tiffany row to pick", async () => {
    const live = [
      sold("1989 Upper Deck Ken Griffey Jr #1 Star Rookie RC", 50, 11),
      sold("1989 Upper Deck Ken Griffey Jr #1 Star Rookie RC", 55, 12),
      sold("1989 Upper Deck Ken Griffey Jr #1 Tiffany RC", 900, 13),
    ];
    const result = await lookupLiveSolds({ capture: { lines: GRIFFEY, backLines: null, kind: "card" }, rows: [] }, "user-1", liveDeps(live));
    const best = result.matches[0];
    assert.equal(best?.parallel, "");
    assert.equal(best?.sureness.parallel, "unsure");
    assert.equal(initialChoice(best!), null);
    const groups = result.comp.status === "ok" || result.comp.status === "split" ? (result.comp.groups ?? []) : [];
    assert.ok(groups.some((group) => group.label === "Tiffany"), JSON.stringify(result.comp));
    // The Tiffany sale never prices Base.
    assert.ok(groups.some((group) => group.label === "Base" && group.nSales === 2), JSON.stringify(groups));
  });
});
