import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loadChecklistsFor } from "@/lib/cards/checklist-load";
import { loadProductData } from "@/lib/cards/product-data";
import { sameParallelLoosely } from "@/lib/cards/parallels";
import { listedParallelNames } from "@/lib/comps/known-run";
import { filterComps, titleHasCardNumber, type MatchCard } from "@/lib/comps/match";
import type { TrawlSoldResult } from "@/lib/comps/types";
import { SCAN_DIRECTORY } from "@/lib/players/scan-directory";
import type { QuickCompIdentity } from "@/lib/quick-comp/identity";
import {
  PHILON_NL22_GREEN_RAINBOW_SALES,
  PHILON_NL22_LIVE_TITLES,
  PHILON_NL22_WRONG_TITLES,
  TOPPS_MARK_BAKEOFF_CASES,
} from "./bakeoff-fixtures-topps-mark";
import { cleanCompFor, cleanGroups } from "./clean-sales";
import { checklistChoices, withPickedCard } from "./closest";
import { lookupLiveSolds, type LiveSoldsDeps } from "./live-solds";
import type { SoldTitle } from "./match";
import { groupByParallel, groupFor, groupForPick, scanSalesFor, titleParallel, type ParallelGroup } from "./scan-sales";

/**
 * The pricing hole #370 left: once the card is known (2026-27 Topps No Limit #NL-22, Green Rainbow
 * /99), its price came from other cards' sales: $1.50 and $6.49 on the device. Its own sales are
 * $24 and $21. Nothing here reaches Trawl: every title is a fixture.
 */

const PHILON = "Labaron Philon Jr.";
const [, PHILON_INSERT] = TOPPS_MARK_BAKEOFF_CASES;

function trawl(item: SoldTitle, index: number): TrawlSoldResult {
  return {
    title: item.title,
    sale_price: Number(item.price),
    shipping_price: null,
    currency: "USD",
    condition: "Ungraded",
    condition_raw: null,
    date_sold: "2026-11-28T18:00:00.000Z",
    buying_format: "Auction",
    item_id: `exact-card-${index}`,
    item_link: `https://example.test/item/exact-card-${index}`,
    image_url: null,
    details: { grading: { graded: false, grader: null, grade: null, condition: null } },
  };
}

const LIVE = PHILON_NL22_LIVE_TITLES.map(trawl);
const OWN_PRICES = [21, 24];
const prices = (sales: readonly { price: number }[]) => sales.map((sale) => sale.price).sort((a, b) => a - b);
const cents = (sales: readonly { priceCents: number }[]) => sales.map((sale) => sale.priceCents).sort((a, b) => a - b);

const IDENTITY: QuickCompIdentity = {
  playerName: PHILON,
  year: 2026,
  yearLabel: "2026-27",
  setBrand: "Topps",
  cardNumber: "NL-22",
  parallel: "Green Rainbow",
  grade: "Raw",
  insertName: "No Limit",
};

async function listed(): Promise<string[]> {
  return listedParallelNames(await loadProductData(), { yearLabel: "2026-27", year: 0, setBrand: "Topps", cardNumber: "NL-22", sport: "Basketball" });
}

function kept(options: { run: number | null; parallel: string; listedParallels?: readonly string[] }) {
  return scanSalesFor(
    { playerName: PHILON, cardNumber: "NL-22", serialRun: options.run, yearLabel: "2026-27" },
    { grade: "Raw", setBrand: "Topps", parallel: options.parallel, insertName: "No Limit", listedParallels: options.listedParallels },
    LIVE,
    SCAN_DIRECTORY,
  );
}

describe("the fixture holds the device's wrong prices", () => {
  it("lists the $1.50 and $6.49 titles beside the real $24 and $21", () => {
    assert.deepEqual(prices(PHILON_NL22_GREEN_RAINBOW_SALES.map((item) => ({ price: Number(item.price) }))), OWN_PRICES);
    const wrong = PHILON_NL22_WRONG_TITLES.map((item) => Number(item.price));
    assert.ok(wrong.includes(1.5) && wrong.includes(6.49));
  });
});

describe("the card # is exact", () => {
  it("NL-22 is not #22, and #22 is not NL-22, with or without the #", () => {
    assert.equal(titleHasCardNumber("2026-27 Topps Labaron Philon Jr #22 Gold /50", "NL-22"), false);
    assert.equal(titleHasCardNumber("2026-27 Topps Labaron Philon Jr 22 Gold /50", "NL-22"), false);
    assert.equal(titleHasCardNumber("2026-27 Topps Labaron Philon Jr. No Limit #NL-22", "22"), false);
    assert.equal(titleHasCardNumber("2026-27 Topps Labaron Philon Jr. No Limit NL-22 Green", "22"), false);
    for (const other of ["NS-22", "RC-22", "EX-22", "TJ-22"]) {
      assert.equal(titleHasCardNumber(`2026-27 Topps Labaron Philon Jr. #${other}`, "NL-22"), false, other);
      assert.equal(titleHasCardNumber(`2026-27 Topps Labaron Philon Jr. ${other}`, "NL-22"), false, other);
    }
    assert.equal(titleHasCardNumber("2026-27 Topps Labaron Philon Jr. No Limit #NL-22", "NL-22"), true);
    assert.equal(titleHasCardNumber("2026-27 Topps Labaron Philon Jr. No Limit NL-22", "NL-22"), true);
    assert.equal(titleHasCardNumber("2026-27 Topps Naji Marshall 22 Mavericks", "22"), true);
  });
});

describe("the parallel is exact", () => {
  it("a title's Green Rainbow is never read, grouped or loosely matched as Green", () => {
    const name = (title: string) => titleParallel(title, SCAN_DIRECTORY, "Topps");
    assert.equal(name("2026-27 Topps Labaron Philon Jr. No Limit #NL-22 Green Rainbow /99 RC 76ers"), "Green Rainbow");
    assert.equal(name("2026-27 Topps Labaron Philon Jr. No Limit #NL-22 Green /99 76ers"), "Green");
    assert.equal(name("2026-27 Topps Labaron Philon Jr. No Limit #NL-22 Green Rainbow Foil /99"), "Green Rainbow Foil");
    assert.equal(name("2026-27 Topps Labaron Philon Jr. No Limit #NL-22 Lime Green /99"), "Lime Green");
    assert.equal(name("2026-27 Topps Labaron Philon Jr. No Limit #NL-22 Neon Green /99 RC"), "Neon Green");
    assert.equal(sameParallelLoosely("Green Rainbow", "Green"), false);
    assert.equal(sameParallelLoosely("Green Rainbow", "Green Rainbow Foil"), false);
    // "Border" and "Refractor" stay the only optional words.
    assert.equal(sameParallelLoosely("Fuchsia Border", "Fuchsia"), true);
  });

  it("a pick never takes another green's group, even when it is most of the sales", () => {
    const sale = (parallel: string, price: number) => ({ itemId: `${parallel}-${price}`, title: parallel, price, soldAt: null, parallel });
    const greens: ParallelGroup[] = groupByParallel([sale("Green", 6.49), sale("Green", 6), sale("Green", 7), sale("Lime Green", 5)]);
    assert.equal(groupFor(greens, "Green Rainbow"), null);
    assert.equal(groupForPick(greens, "Green Rainbow", false), null);
    assert.equal(groupForPick(greens, "Green Rainbow", true), null, "the run's majority names another version");
    const longer: ParallelGroup[] = groupByParallel([sale("Green Rainbow Foil", 7), sale("Green Rainbow Foil", 8)]);
    assert.equal(groupForPick(longer, "Green Rainbow", true), null);
    // The run's majority under a name of its own still prices a run-picked card (Fuchsia Border /299).
    const pink: ParallelGroup[] = groupByParallel([sale("Pink/Red", 30), sale("Pink/Red", 32), sale("Base", 4)]);
    assert.equal(groupForPick(pink, "Fuchsia Border", true)?.label, "Pink/Red");
  });
});

describe("Green Rainbow /99 #NL-22 No Limit prices only from its own sales", () => {
  it("keeps the same card # , insert and run; the other cards, the /50, the unnumbered and the junk are out", async () => {
    const { kept: sales } = kept({ run: 99, parallel: "Green Rainbow", listedParallels: await listed() });
    for (const sale of sales) {
      assert.match(sale.title, /NL-22/);
      assert.match(sale.title, /No Limit/);
      assert.match(sale.title, /\/99\b/);
      assert.doesNotMatch(sale.title, /\blot\b|you pick/i);
    }
    const all = sales.map((sale) => sale.price);
    for (const wrong of [1.5, 9, 8, 8.5, 4.5, 4, 5, 38, 45, 2.5, 12, 3]) assert.ok(!all.includes(wrong), `$${wrong} is another card`);
  });

  it("the priced group is the $21 and the $24, whether or not the product list is known", async () => {
    for (const listedParallels of [await listed(), undefined]) {
      const groups = groupByParallel(kept({ run: 99, parallel: "Green Rainbow", listedParallels }).kept);
      for (const runPicked of [false, true]) {
        const group = groupForPick(groups, "Green Rainbow", runPicked);
        assert.ok(group, "its own group");
        assert.deepEqual(prices(group.sales), OWN_PRICES);
      }
      assert.deepEqual(prices(groupFor(groups, "Green")?.sales ?? []), [6.49], "Green /99 is its own row");
    }
  });

  it("the shared price (scan sheet, cached comps, add card) is $21 and $24, never $1.50 or $6.49", async () => {
    for (const runPicked of [false, true]) {
      const comp = cleanCompFor(IDENTITY, LIVE, SCAN_DIRECTORY, { serialRun: 99, asOf: null, source: "live", runPicked, listedParallels: await listed() });
      assert.equal(comp.status, "ok");
      if (comp.status !== "ok") return;
      assert.equal(comp.nSales, 2);
      assert.deepEqual(cents(comp.sales), [2100, 2400]);
    }
  });

  it("with no sale of its own, there is no price: the other greens never stand in", async () => {
    const others = PHILON_NL22_WRONG_TITLES.map(trawl);
    for (const runPicked of [false, true]) {
      const comp = cleanCompFor(IDENTITY, others, SCAN_DIRECTORY, { serialRun: 99, asOf: null, source: "live", runPicked, listedParallels: await listed() });
      assert.equal(comp.status, "none");
    }
  });
});

describe("the parallel still open after the card is picked", () => {
  it("its /99 sales show by version, and no price blends them", async () => {
    const groups = cleanGroups({ ...IDENTITY, parallel: "" }, LIVE, SCAN_DIRECTORY, 99, false, await listed());
    const byLabel = Object.fromEntries(groups.map((group) => [group.label, prices(group.sales)]));
    assert.deepEqual(byLabel, { "Green Rainbow": OWN_PRICES, Green: [6.49], "Lime Green": [5.25], "Neon Green": [5.75], "Green Rainbow Foil": [7.5] });
    const comp = cleanCompFor({ ...IDENTITY, parallel: "" }, LIVE, SCAN_DIRECTORY, { serialRun: 99, asOf: null, source: "live", listedParallels: await listed() });
    assert.equal(comp.status, "none");
  });
});

/** The server's lookup after the collector picks No Limit #NL-22 from the list. */
async function serverAfterPick(live: SoldTitle[]) {
  const capture = { lines: PHILON_INSERT.front, backLines: PHILON_INSERT.back, kind: "card" as const };
  const searches: string[] = [];
  const stored: { parallel: string; prices: number[] }[] = [];
  const deps: LiveSoldsDeps = {
    directory: SCAN_DIRECTORY,
    products: loadProductData,
    checklists: (card) => loadChecklistsFor(card),
    cachedTitles: async () => [],
    quickCompCache: async () => null,
    liveSearch: async (query) => {
      searches.push(query);
      return { ok: true, results: live.map(trawl), fetchedAt: "2026-11-30T16:00:00.000Z" };
    },
    storeQuickComp: async (identity, sales) => void stored.push({ parallel: identity.parallel, prices: sales.map((sale) => sale.price) }),
  };
  const open = await lookupLiveSolds({ capture, rows: [] }, "user-1", deps);
  const pick = checklistChoices(open.matches);
  assert.ok(pick, "the # is open: his cards to pick from");
  assert.deepEqual(searches, [], "#370: no sold search while the # is open");
  const card = pick.cards.find((item) => item.cardNumber === "NL-22");
  assert.ok(card);
  const result = await lookupLiveSolds({ capture: withPickedCard(capture, card), rows: [] }, "user-1", deps);
  return { result, top: result.matches[0], searches, stored };
}

describe("the scan, after the collector picks 2026-27 Topps No Limit #NL-22", () => {
  it("never prices from the $1.50, the $6.49 or any other card", async () => {
    const { result, top, stored } = await serverAfterPick(PHILON_NL22_LIVE_TITLES);
    assert.equal(top?.cardNumber, "NL-22");
    assert.equal(top?.serialRun, 99);
    // The /99 run picks Green Rainbow off the checklist; the price is that version's own two sales.
    assert.equal(top?.parallel, "Green Rainbow");
    const comp = result.comp;
    assert.equal(comp.status, "ok");
    if (comp.status !== "ok") return;
    assert.equal(comp.parallel, "Green Rainbow");
    assert.equal(comp.nSales, 2);
    assert.deepEqual(cents(comp.sales), [2100, 2400]);
    // The other greens show on their own rows, never in the price.
    const rows = Object.fromEntries((comp.groups ?? []).map((group) => [group.label, group.nSales]));
    assert.deepEqual(rows, { "Green Rainbow": 2, Green: 1, "Lime Green": 1, "Neon Green": 1, "Green Rainbow Foil": 1 });
    assert.equal(stored.length, 1);
    for (const row of stored) assert.deepEqual([...row.prices].sort((a, b) => a - b), OWN_PRICES);
  });

  it("with only other cards' sales, nothing is priced", async () => {
    const { result } = await serverAfterPick(PHILON_NL22_WRONG_TITLES);
    assert.notEqual(result.comp.status, "ok");
  });
});

describe("Collection and the card page agree with the scan", () => {
  const CARD: MatchCard = {
    playerName: PHILON,
    year: 2026,
    yearLabel: "2026-27",
    setBrand: "Topps",
    cardNumber: "NL-22",
    parallel: "Green Rainbow",
    serialRun: 99,
    conditionType: "raw",
    grade: "Raw",
    sport: "Basketball",
  };

  it("the same card's comps are the same two sales", async () => {
    const names = await listed();
    const scan = cleanCompFor(IDENTITY, LIVE, SCAN_DIRECTORY, { serialRun: 99, asOf: null, source: "live", listedParallels: names });
    assert.equal(scan.status, "ok");
    for (const otherParallels of [undefined, names.filter((name) => name !== "Green Rainbow")]) {
      const comps = filterComps({ ...CARD, otherParallels }, LIVE);
      assert.deepEqual(prices(comps), OWN_PRICES);
      if (scan.status === "ok") assert.deepEqual(cents(scan.sales), prices(comps).map((price) => price * 100));
    }
  });

  it("a card saved as #22 never takes the NL-22's sales", () => {
    const comps = filterComps({ ...CARD, cardNumber: "22", parallel: "Green Rainbow" }, [
      trawl({ title: "2026-27 Topps Labaron Philon Jr. No Limit NL-22 Green Rainbow /99", price: 24, soldAt: "2026-11-28" }, 900),
    ]);
    assert.deepEqual(comps, []);
  });
});
