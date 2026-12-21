import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { withProductList } from "@/lib/comps/known-run";
import { cleanedToCompListings } from "@/lib/comps/map";
import type { MatchCard } from "@/lib/comps/match";
import { sharedCompValue, valueFromShownSales } from "@/lib/comps/shared-value";
import type { TrawlSoldResult } from "@/lib/comps/types";
import type { ProductRecord } from "@/lib/cards/product-data";
import { SCAN_DIRECTORY } from "@/lib/players/scan-directory";
import type { QuickCompIdentity } from "@/lib/quick-comp/identity";
import { cardPagePrice, priceReadSpan, resolvePriceRead } from "@/lib/value/price-fallback";
import { saleSpanLabel } from "@/lib/value/sale-span";
import { cleanCompFor } from "./clean-sales";
import { lastSale, scanSaleSpanLabel, type ScanCompResult } from "./comp";
import { lookupScanComp, type ScanCompDeps } from "./comp-lookup";

/**
 * Pricing fix 8: the same sold listings give the same value, low, high, sale count and dates on the
 * scanner result sheet and on the card page. Each fixture runs through both: the scanner's
 * lookupScanComp (fake caches) and cleanCompFor, and the card page's sharedCompValue, then
 * resolvePriceRead, priceReadSpan and cardPagePrice with the on-screen sales.
 * Every card, title and price here is made up. Nothing is fetched.
 */

const NO_LIST: readonly ProductRecord[] = [];

type Card = { parallel: string; grade: string; serialRun?: number | null };

/** 2019 Panini Prizm #258 P.J. Washington, the made-up card these sales are for. */
function identity(card: Card): QuickCompIdentity {
  return {
    playerName: "P.J. Washington",
    year: 2019,
    yearLabel: "2019-20",
    setBrand: "Panini Prizm",
    cardNumber: "258",
    parallel: card.parallel,
    grade: card.grade,
  };
}

/** The card as the card page builds it (lib/comps/index.ts): the saved fields, then its product list. */
function pageCard(card: Card): MatchCard {
  const raw = card.grade === "Raw";
  return withProductList(
    {
      playerName: "P.J. Washington",
      year: 2019,
      yearLabel: "2019-20",
      setBrand: "Panini Prizm",
      cardNumber: "258",
      noNumber: false,
      parallel: card.parallel === "Base" ? undefined : card.parallel,
      serialRun: card.serialRun ?? null,
      conditionType: raw ? "raw" : "graded",
      grade: card.grade,
    },
    NO_LIST,
  );
}

let ids = 0;
function sold(title: string, price: number, day: string, grade?: [string, string]): TrawlSoldResult {
  ids += 1;
  return {
    title,
    sale_price: price,
    shipping_price: null,
    currency: "USD",
    condition: grade ? "Graded" : "Ungraded",
    condition_raw: null,
    date_sold: `${day}T18:00:00.000Z`,
    buying_format: "Auction",
    item_id: `fixture-${ids}`,
    item_link: "",
    image_url: null,
    details: {
      grading: grade ? { graded: true, grader: grade[0], grade: grade[1], condition: null } : { graded: false, grader: null, grade: null, condition: null },
    },
  };
}
const psa10 = (title: string, price: number, day: string) => sold(title, price, day, ["PSA", "10"]);
const psa9 = (title: string, price: number, day: string) => sold(title, price, day, ["PSA", "9"]);

const T = "2019 Panini Prizm PJ Washington #258";

/** The card page: one list, matched and priced, and what the page says about it. */
function cardPage(card: Card, listings: readonly TrawlSoldResult[]) {
  const valued = sharedCompValue(pageCard(card), [...listings]);
  const value = valueFromShownSales(cleanedToCompListings(valued.sales));
  const exactSales = valued.sales.map((sale) => ({ price: sale.price, soldAt: sale.soldAt }));
  const read = resolvePriceRead({ value, exactSales });
  const span = priceReadSpan({ value, exactSales }, read);
  return { valued, value, exactSales, read, span, label: saleSpanLabel(span), page: cardPagePrice({ value, exactSales }) };
}

function deps(overrides: Partial<ScanCompDeps>): ScanCompDeps {
  return {
    quickCompCache: async () => null,
    collectionSales: async () => [],
    directory: SCAN_DIRECTORY,
    products: async () => NO_LIST,
    ...overrides,
  };
}

/** The scanner sheet: the same listings as the scan's own live search, read back from the cache. */
async function scanner(card: Card, listings: readonly TrawlSoldResult[]) {
  const options = { serialRun: card.serialRun ?? null };
  const looked = await lookupScanComp(identity(card), "viewer", deps({ liveCache: async () => [...listings] }), { ...options, query: "fixture search" });
  const cleaned = cleanCompFor(identity(card), listings, SCAN_DIRECTORY, { ...options, asOf: null, source: "live", products: NO_LIST });
  return { looked, cleaned };
}

const cents = (dollars: number | null) => (dollars == null ? null : Math.round(dollars * 100));

/** Both screens show the same value, low, high, count, dates and sale-count line. */
function assertSame(sheet: ScanCompResult, page: ReturnType<typeof cardPage>, label: string) {
  assert.deepEqual(page.page.read, page.read, `${label}: cardPagePrice reads like resolvePriceRead`);
  if (page.valued.count === 0) {
    assert.notEqual(sheet.status, "ok", `${label}: no sales on the card page, none on the sheet`);
    assert.equal(page.span, null, label);
    assert.equal(page.label, "", label);
    return;
  }
  assert.ok(sheet.status === "ok", `${label}: ${JSON.stringify(sheet)}`);
  assert.equal(sheet.nSales, page.valued.count, `${label}: sale count`);
  assert.equal(sheet.nSales, page.span?.count, `${label}: sale count on the price line`);
  assert.equal(sheet.firstSoldAt, page.span?.first, `${label}: first sale`);
  assert.equal(sheet.lastSoldAt, page.span?.last, `${label}: last sale`);
  assert.equal(scanSaleSpanLabel(sheet), page.label, `${label}: "N sales, first to last"`);
  if (page.valued.count >= 3) {
    assert.equal(page.read.kind, "estimate", label);
    assert.equal(sheet.medianCents, cents(page.value.median), `${label}: value`);
    assert.equal(sheet.lowCents, cents(page.value.low), `${label}: low`);
    assert.equal(sheet.highCents, cents(page.value.high), `${label}: high`);
  } else {
    // One or two sales: no value on either screen, the sales themselves show.
    assert.equal(sheet.medianCents, null, label);
    assert.ok(page.read.kind === "range" || page.read.kind === "last_sale", label);
    const sheetPrices = sheet.sales.map((sale) => sale.priceCents).sort((a, b) => a - b);
    const pagePrices = page.exactSales.map((sale) => cents(sale.price)!).sort((a, b) => a - b);
    assert.deepEqual(sheetPrices, pagePrices, `${label}: the same sales`);
  }
}

async function bothScreens(card: Card, listings: readonly TrawlSoldResult[], label: string) {
  const page = cardPage(card, listings);
  const { looked, cleaned } = await scanner(card, listings);
  assertSame(looked, page, `${label} (lookupScanComp)`);
  assertSame(cleaned, page, `${label} (cleanCompFor)`);
  return { page, looked, cleaned };
}

const PSA10_BASE: Card = { parallel: "Base", grade: "PSA 10" };
const RAW_BASE: Card = { parallel: "Base", grade: "Raw" };

describe("pricing fix 8: the scanner sheet and the card page agree", () => {
  it("a. titles that skip the year or the set (not both): the same 3 sales on both (pricing fix 11)", async () => {
    const listings = [
      psa10("Prizm PJ Washington #258 PSA 10 Gem Mint", 40, "2026-11-01"),
      psa10("2019 PJ Washington RC 258 PSA 10 Hornets", 42, "2026-11-02"),
      psa10("2019 Panini PJ Washington Rookie #258 PSA 10", 44, "2026-11-03"),
      // Dropped by both before and after: another version, grade, grader, and a lot.
      psa10(`${T} Silver Prizm PSA 10`, 120, "2026-11-04"),
      psa9(`${T} PSA 9`, 20, "2026-11-05"),
      sold(`${T} BGS 10`, 60, "2026-11-06", ["BGS", "10"]),
      psa10(`Lot of 2 ${T} PSA 10`, 80, "2026-11-07"),
    ];
    const { looked, page } = await bothScreens(PSA10_BASE, listings, "skipped year or set");
    // Each prints #258 (or a bare 258), the player and PSA 10, and names no other set or year.
    assert.equal(page.valued.count, 3);
    assert.ok(looked.status === "ok");
    assert.deepEqual(looked.sales.map((sale) => sale.priceCents).sort((a, b) => a - b), [4000, 4200, 4400]);
  });

  it("a2. pricing fix 11: a title that skips the year or the set never lets another card in, on either screen", async () => {
    const wrong = [
      // Another card number, player, grade and parallel: each skips the year, so only the card is new.
      psa10("Prizm PJ Washington #259 PSA 10", 40, "2026-11-01"),
      psa10("Prizm Rui Hachimura #258 PSA 10", 41, "2026-11-02"),
      psa9("Prizm PJ Washington #258 PSA 9", 20, "2026-11-03"),
      psa10("Prizm PJ Washington #258 Silver PSA 10", 120, "2026-11-04"),
      // Both the year and the set missing.
      psa10("PJ Washington #258 Rookie PSA 10", 42, "2026-11-05"),
      // The year or set missing, and no card number.
      psa10("Prizm PJ Washington Rookie PSA 10", 43, "2026-11-06"),
      psa10("2019 PJ Washington Rookie PSA 10", 44, "2026-11-07"),
      // No "Prizm", and another set named.
      psa10("2019 Hoops PJ Washington #258 PSA 10", 45, "2026-11-08"),
      psa10("2019 Panini Mosaic PJ Washington #258 PSA 10", 46, "2026-11-09"),
      // No year in the card's form, but another year printed: that year's card.
      psa10("2021 Prizm PJ Washington #258 PSA 10", 47, "2026-11-10"),
      psa10("Prizm '21 PJ Washington #258 PSA 10", 48, "2026-11-11"),
    ];
    const { looked, page } = await bothScreens(PSA10_BASE, wrong, "other cards");
    assert.equal(page.valued.count, 0);
    assert.deepEqual(looked, { status: "none", searched: true });
  });

  it("b. a tight cluster with one wild price: one outlier pass, the same on both", async () => {
    // $150 is under the old scanner guard's 4x but over the card page's 2.5x.
    await bothScreens(PSA10_BASE, [
      psa10(`${T} PSA 10`, 40, "2026-10-01"),
      psa10(`${T} PSA 10 Rookie`, 42, "2026-10-15"),
      psa10(`${T} RC PSA 10`, 44, "2026-11-01"),
      psa10(`${T} PSA 10 Hornets`, 46, "2026-11-20"),
      psa10(`${T} PSA 10 Gem`, 150, "2026-12-10"),
    ], "one wild price");
    // The old double pass (4x, then 2.5x on what was left) kept 3 here; one pass keeps all 6,
    // because it would have dropped half. Both screens now say the same.
    const { page } = await bothScreens(PSA10_BASE, [
      psa10(`${T} PSA 10`, 20, "2026-10-01"),
      psa10(`${T} PSA 10 Rookie`, 50, "2026-10-15"),
      psa10(`${T} RC PSA 10`, 52, "2026-11-01"),
      psa10(`${T} PSA 10 Hornets`, 54, "2026-11-20"),
      psa10(`${T} PSA 10 Gem`, 500, "2026-12-01"),
      psa10(`${T} PSA 10 Gem Mint`, 600, "2026-12-10"),
    ], "half the sales far out");
    assert.equal(page.valued.count, 6);
  });

  it("c. exactly 2 sales, and exactly 1", async () => {
    const two = await bothScreens(PSA10_BASE, [psa10(`${T} PSA 10`, 40, "2026-11-01"), psa10(`${T} PSA 10 RC`, 46, "2026-11-12")], "2 sales");
    assert.equal(two.page.read.kind, "range");
    assert.equal(two.page.label, "2 sales, Nov 1 to Nov 12");
    const one = await bothScreens(PSA10_BASE, [psa10(`${T} PSA 10`, 40, "2026-11-01")], "1 sale");
    assert.equal(one.page.read.kind, "last_sale");
    assert.equal(one.page.label, "1 sale, Nov 1");
  });

  it("d. the same sale in Quick Comp's cache and the saved sold titles counts once", async () => {
    const same = { title: `${T} PSA 10`, price: 40, soldAt: "2026-11-01" };
    const others = [
      { title: `${T} PSA 10 RC`, price: 42, soldAt: "2026-11-05" },
      { title: `${T} PSA 10 Hornets`, price: 44, soldAt: "2026-11-09" },
    ];
    const looked = await lookupScanComp(
      identity(PSA10_BASE),
      "viewer",
      deps({
        quickCompCache: async () => ({ comps: [{ title: same.title, soldPrice: same.price, soldDate: same.soldAt }], fetchedAt: "2026-11-10T00:00:00.000Z" }),
        soldCache: async () => [same, ...others],
      }),
    );
    const page = cardPage(PSA10_BASE, [same, ...others].map((item) => psa10(item.title, item.price, item.soldAt)));
    assertSame(looked, page, "one sale in two sources");
    assert.ok(looked.status === "ok");
    assert.equal(looked.nSales, 3);
    assert.equal(looked.source, "quick-comp");
  });

  it("e. PSA 10, PSA 9 and raw sales: a PSA 10 card keeps PSA 10, a raw card keeps raw", async () => {
    const listings = [
      psa10(`${T} PSA 10`, 40, "2026-10-01"),
      psa10(`${T} PSA 10 RC`, 42, "2026-10-08"),
      psa10(`${T} PSA 10 Gem`, 44, "2026-10-15"),
      psa9(`${T} PSA 9`, 18, "2026-10-02"),
      psa9(`${T} PSA 9 Mint`, 19, "2026-10-09"),
      sold(`${T} RC Hornets`, 6, "2026-10-03"),
      sold(`${T} Rookie`, 7, "2026-10-10"),
      sold(`${T} RC`, 8, "2026-10-17"),
    ];
    const graded = await bothScreens(PSA10_BASE, listings, "PSA 10 card");
    assert.deepEqual(graded.page.exactSales.map((sale) => sale.price).sort((a, b) => a - b), [40, 42, 44]);
    const raw = await bothScreens(RAW_BASE, listings, "raw card");
    assert.deepEqual(raw.page.exactSales.map((sale) => sale.price).sort((a, b) => a - b), [6, 7, 8]);
  });

  it("f. another version's title never prices Base; a /50 parallel needs its run in the title", async () => {
    const base = await bothScreens(PSA10_BASE, [
      psa10(`${T} PSA 10`, 40, "2026-11-01"),
      psa10(`${T} Silver Prizm PSA 10`, 140, "2026-11-02"),
      psa10(`${T} Red Prizm PSA 10`, 220, "2026-11-03"),
    ], "Base among Silver and Red");
    assert.equal(base.page.valued.count, 1);
    const red: Card = { parallel: "Red", grade: "PSA 10", serialRun: 50 };
    const numbered = await bothScreens(red, [
      psa10(`${T} Red Prizm /50 PSA 10`, 220, "2026-11-03"),
      psa10(`${T} Red 12/50 PSA 10`, 230, "2026-11-04"),
      psa10(`${T} Red Prizm PSA 10`, 210, "2026-11-05"),
      psa10(`${T} PSA 10`, 40, "2026-11-01"),
    ], "Red /50");
    assert.deepEqual(numbered.page.exactSales.map((sale) => sale.price).sort((a, b) => a - b), [220, 230]);
  });
});

describe("the scanner's 'unclean' flag, from the shared list", () => {
  it("2 sales more than 10x apart: both show, neither is a clean last sold", async () => {
    const listings = [psa10(`${T} PSA 10`, 3, "2026-11-01"), psa10(`${T} PSA 10 RC`, 45, "2026-11-02")];
    const { looked, cleaned } = await bothScreens(PSA10_BASE, listings, "10x apart");
    for (const sheet of [looked, cleaned]) {
      assert.ok(sheet.status === "ok");
      assert.equal(sheet.sales.length, 2);
      assert.equal(sheet.unclean, true);
      assert.equal(lastSale(sheet), null);
    }
  });

  it("2 close sales are clean", async () => {
    const { cleaned } = await bothScreens(PSA10_BASE, [psa10(`${T} PSA 10`, 30, "2026-11-01"), psa10(`${T} PSA 10 RC`, 45, "2026-11-02")], "close");
    assert.ok(cleaned.status === "ok");
    assert.equal(cleaned.unclean, undefined);
    assert.notEqual(lastSale(cleaned), null);
  });
});

describe("a sale that is not in US dollars", () => {
  const other = (listing: TrawlSoldResult, currency: string): TrawlSoldResult => ({ ...listing, currency });
  const US = [psa10(`${T} PSA 10`, 40, "2026-11-01"), psa10(`${T} PSA 10 RC`, 42, "2026-11-02"), psa10(`${T} PSA 10 Hornets`, 44, "2026-11-03")];

  it("a mixed list gives the sheet and the card page the same US sales", async () => {
    const mixed = [...US, other(psa10(`${T} PSA 10 Gem`, 46, "2026-12-01"), "AU $"), other(psa10(`${T} PSA 10 Mint`, 48, "2026-12-02"), "CAD")];
    const { page, looked } = await bothScreens(PSA10_BASE, mixed, "US and non-US");
    assert.equal(page.valued.count, 3);
    assert.equal(page.value.median, 42);
    assert.equal(page.span?.last, "2026-11-03");
    assert.deepEqual(looked, (await bothScreens(PSA10_BASE, US, "US only")).looked);
  });

  it("only non-US sales is no sales on both", async () => {
    const { page, looked, cleaned } = await bothScreens(PSA10_BASE, [other(psa10(`${T} PSA 10`, 16.25, "2026-11-01"), "AU $")], "AU only");
    assert.equal(page.value.status, "no_sales");
    assert.deepEqual(looked, { status: "none", searched: true });
    assert.deepEqual(cleaned, { status: "none" });
  });

  it("a listing that sold twice, once in each currency, counts its US sale only on both", async () => {
    const twice = psa10(`${T} PSA 10`, 60, "2026-12-05");
    const listing: TrawlSoldResult = {
      ...twice,
      details: {
        ...twice.details,
        sales: [
          { date_sold: "2026-12-05T18:00:00.000Z", sale_price: 60, currency: "AU $" },
          { date_sold: "2026-11-04T18:00:00.000Z", sale_price: 41, currency: "$" },
        ],
      },
    };
    const { page } = await bothScreens(PSA10_BASE, [listing], "sold twice");
    assert.deepEqual(page.exactSales.map((sale) => sale.price), [41]);
  });
});
