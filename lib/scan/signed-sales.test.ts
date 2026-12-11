import assert from "node:assert/strict";
import { test } from "node:test";

import { loadChecklistsFor } from "@/lib/cards/checklist-load";
import { loadProductData } from "@/lib/cards/product-data";
import type { TrawlSoldResult } from "@/lib/comps/types";
import { SCAN_DIRECTORY } from "@/lib/players/scan-directory";
import type { QuickCompIdentity } from "@/lib/quick-comp/identity";
import { cleanGroups } from "./clean-sales";
import { compIdentityFromMatch, compQueryString } from "./comp";
import { lookupScanComp } from "./comp-lookup";
import { respondScanComp } from "./comp-respond";
import { lookupLiveSolds, type LiveSoldsResult } from "./live-solds";
import { groupByParallel, scanSalesFor } from "./scan-sales";

/**
 * A signed card that shares its card # with the base card (an autograph of base #24) was priced
 * from every sale of #24: the unsigned ones filed under "Base" beside the signed ones, so the base
 * card's few dollars set the auto's price. A signed card's sales are only titles that say it is
 * signed. A printed signature ("facsimile auto") is not a signed sale. A card in an insert, or
 * with a letter code of its own (RA-JW), already has only its own sales and is left alone.
 * Typed lines and made-up titles. Nothing is fetched.
 */

let id = 0;
function sale(title: string, dollars: number): TrawlSoldResult {
  id += 1;
  return {
    title,
    sale_price: dollars,
    shipping_price: null,
    currency: "USD",
    condition: "Ungraded",
    condition_raw: null,
    date_sold: `2026-11-${String(1 + (id % 15)).padStart(2, "0")}T18:00:00.000Z`,
    buying_format: "Auction",
    item_id: `signed-${id}`,
    item_link: "",
    image_url: null,
    details: { grading: { graded: false, grader: null, grade: null, condition: null } },
  };
}

const UNSIGNED = [3, 3.5, 4, 3, 4.5, 3.25].map((price) => sale("2025-26 Panini Prizm Jaden Akins #24 RC Rookie", price));
const SIGNED = [
  sale("2025-26 Panini Prizm Jaden Akins #24 Rookie Auto", 40),
  sale("Jaden Akins 2025-26 Panini Prizm #24 RC Autograph", 45),
  sale("2025-26 Prizm Jaden Akins #24 Autographed Rookie Card", 42),
  sale("2025-26 Panini Prizm Jaden Akins #24 Signed RC", 44),
];
const PRINTED = [38, 39].map((price) => sale("2025-26 Panini Prizm Jaden Akins #24 Facsimile Auto RC", price));
const ALL = [...UNSIGNED, ...SIGNED, ...PRINTED];

const MATCH = { playerName: "Jaden Akins", cardNumber: "24", serialRun: null, yearLabel: "2025-26" };
const IDENTITY: QuickCompIdentity = { playerName: "Jaden Akins", year: 2025, yearLabel: "2025-26", setBrand: "Panini Prizm", cardNumber: "24", parallel: "Base", grade: "Raw" };
const SIGNED_IDENTITY: QuickCompIdentity = { ...IDENTITY, isAuto: true };

const LEGAL = "© 2025 PANINI AMERICA, INC. PRINTED IN THE USA.";
const BASE_CARD = { lines: ["PRIZM"], backLines: ["NO. 24", "JADEN AKINS", "2025-26 PANINI PRIZM BASKETBALL", LEGAL] };
const AUTO_CARD = { lines: ["PRIZM", "AUTOGRAPH"], backLines: ["NO. 24", "JADEN AKINS", "2025-26 PANINI PRIZM BASKETBALL", LEGAL] };

async function scan(card: { lines: string[]; backLines: string[] }, sold: TrawlSoldResult[]): Promise<LiveSoldsResult> {
  return lookupLiveSolds({ capture: { lines: card.lines, backLines: card.backLines, kind: "card", look: null }, rows: [] }, "signed-sales", {
    directory: SCAN_DIRECTORY,
    products: loadProductData,
    checklists: (key) => loadChecklistsFor(key),
    cachedTitles: async () => [],
    quickCompCache: async () => null,
    liveSearch: async () => ({ ok: true, results: sold, fetchedAt: "2026-11-28T20:00:00.000Z" }),
    storeQuickComp: async () => {},
  });
}

// --- fixed ---

test("a signed card keeps only the sales that say it is signed: never the base card's, never a printed signature's", () => {
  const { kept } = scanSalesFor(MATCH, SIGNED_IDENTITY, ALL, SCAN_DIRECTORY);
  assert.deepEqual(kept.map((item) => item.title).sort(), SIGNED.map((item) => item.title).sort());
});

test("a signed card's Base row is its own signed sales that name no parallel", () => {
  const groups = new Map(groupByParallel(scanSalesFor(MATCH, SIGNED_IDENTITY, ALL, SCAN_DIRECTORY).kept).map((group) => [group.label, group.sales.map((item) => item.price).sort()]));
  assert.deepEqual([...groups.keys()], ["Base"]);
  assert.deepEqual(groups.get("Base"), [40, 42, 44, 45]);
});

test("scanning a signed card prices it from signed sales only (about $43), not the base card's $3", async () => {
  const result = await scan(AUTO_CARD, ALL);
  assert.equal(result.matches[0]?.isAuto, true);
  assert.equal(result.comp.status, "ok");
  if (result.comp.status === "ok") {
    assert.equal(result.comp.nSales, SIGNED.length);
    assert.ok(result.comp.medianCents != null && result.comp.medianCents >= 4000 && result.comp.medianCents <= 4500, String(result.comp.medianCents));
  }
});

test("a signed card with only unsigned sales has no price: open, never the base card's price", async () => {
  const result = await scan(AUTO_CARD, [...UNSIGNED, ...PRINTED]);
  assert.equal(result.matches[0]?.isAuto, true);
  assert.notEqual(result.comp.status, "ok");
});

test("the price lookup carries the signed mark: the match, the query string and the route", async () => {
  const identity = compIdentityFromMatch({ playerName: "Jaden Akins", yearLabel: "2025-26", setBrand: "Panini Prizm", cardNumber: "24", parallel: "", isAuto: true } as never, "Raw")!.identity;
  assert.equal(identity.isAuto, true);
  const query = compQueryString(identity, null, "Jaden Akins Prizm 24 auto");
  assert.match(query, /(?:^|&)auto=1(?:&|$)/);
  let seen: QuickCompIdentity | null = null;
  await respondScanComp(new Request(`https://slabhold.app/api/scan/comp?${query}`), {
    enabled: () => true,
    userId: async () => "user-1",
    allow: async () => true,
    lookup: async (got) => {
      seen = got;
      return { status: "none" };
    },
  });
  assert.equal((seen as QuickCompIdentity | null)?.isAuto, true);
});

test("picking a version of a signed card prices from its signed sales only", async () => {
  const result = await lookupScanComp(SIGNED_IDENTITY, "user-1", {
    quickCompCache: async () => ({ comps: ALL.map((item) => ({ soldPrice: item.sale_price, soldDate: item.date_sold, title: item.title })), fetchedAt: "2026-11-28T20:00:00.000Z" }),
    collectionSales: async () => [],
    directory: SCAN_DIRECTORY,
  });
  assert.equal(result.status, "ok");
  if (result.status === "ok") assert.equal(result.nSales, SIGNED.length);
  assert.deepEqual(cleanGroups(SIGNED_IDENTITY, ALL, SCAN_DIRECTORY, null).map((group) => [group.label, group.sales.length]), [["Base", SIGNED.length]]);
});

// --- unchanged ---

test("unchanged: a card not marked signed keeps its sales exactly as before", () => {
  const { kept } = scanSalesFor(MATCH, IDENTITY, ALL, SCAN_DIRECTORY);
  assert.equal(kept.length, ALL.length);
});

test("unchanged: a base card with only base sales is priced from them", async () => {
  const result = await scan(BASE_CARD, UNSIGNED);
  assert.equal(result.matches[0]?.isAuto, false);
  assert.equal(result.comp.status, "ok");
  if (result.comp.status === "ok") {
    assert.equal(result.comp.nSales, UNSIGNED.length);
    assert.equal(result.comp.parallel, "Base");
  }
});

test("unchanged: a card that is not signed sends no signed mark", () => {
  const identity = compIdentityFromMatch({ playerName: "Jaden Akins", yearLabel: "2025-26", setBrand: "Panini Prizm", cardNumber: "24", parallel: "", isAuto: false } as never, "Raw")!.identity;
  assert.equal(identity.isAuto, undefined);
  assert.doesNotMatch(compQueryString(identity, null, "Jaden Akins Panini Prizm 24"), /auto=/);
});

test("unchanged: a signed card in an insert keeps every sale that names the insert, with or without 'auto'", () => {
  const sales = [sale("2025-26 Panini Prizm Jaden Akins Rookie Penmanship #24", 30), sale("2025-26 Prizm Rookie Penmanship Jaden Akins #24 Auto", 32), sale("2025-26 Panini Prizm Jaden Akins #24 RC Rookie", 3)];
  const { kept } = scanSalesFor(MATCH, { ...SIGNED_IDENTITY, insertName: "Rookie Penmanship" }, sales, SCAN_DIRECTORY);
  assert.deepEqual(kept.map((item) => item.price).sort(), [30, 32]);
});

test("unchanged: a signed card with a letter code of its own keeps the sales that name its code", () => {
  const sales = [sale("2026 Topps Chrome Jackson Holliday RA-JH Orioles", 60), sale("2026 Topps Chrome Jackson Holliday Rookie Auto RA-JH", 65)];
  const { kept } = scanSalesFor({ playerName: "Jackson Holliday", cardNumber: "RA-JH", serialRun: null, yearLabel: "2026" }, { playerName: "Jackson Holliday", year: 2026, yearLabel: "2026", setBrand: "Topps Chrome", cardNumber: "RA-JH", parallel: "Base", grade: "Raw", isAuto: true }, sales, SCAN_DIRECTORY);
  assert.equal(kept.length, 2);
});
