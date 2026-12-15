import assert from "node:assert/strict";
import { test } from "node:test";

import { loadChecklistsFor } from "@/lib/cards/checklist-load";
import { loadProductData } from "@/lib/cards/product-data";
import type { TrawlSoldResult } from "@/lib/comps/types";
import { SCAN_DIRECTORY } from "@/lib/players/scan-directory";
import hardCards from "./hard-cards-v1.json";
import { hardCardBack, type HardCard } from "./hard-cards";
import { lookupLiveSolds } from "./live-solds";
import type { ScanMatch } from "./match";
import { versionChoicesFor, versionFromSerial } from "./version-list";

/**
 * A9: a raw autograph or patch card is only ever offered its own versions: its checklist
 * section's list, or the product's rows for its own card code. With no list of its own it is
 * offered none, never the base card's parallels and never Base, and no read serial names a base
 * parallel for it. A patch whose serial didn't read is never given one price from mixed versions.
 * Typed lines, real lists, made-up sales. Nothing is fetched.
 */

type Lines = { kind?: "card" | "slab"; lines: string[]; backLines?: string[] | null };

const sold = (titles: readonly string[]): TrawlSoldResult[] =>
  titles.map((title, index) => ({
    title,
    sale_price: 50 + index,
    shipping_price: null,
    currency: "USD",
    condition: "Ungraded",
    condition_raw: null,
    date_sold: "2026-11-10T18:00:00.000Z",
    buying_format: "Auction",
    item_id: `sale-${index}`,
    item_link: "",
    image_url: null,
    details: { grading: { graded: false, grader: null, grade: null, condition: null } },
  }));

async function scan(over: Lines, titles: readonly string[] = []) {
  const result = await lookupLiveSolds({ capture: { lines: over.lines, backLines: over.backLines ?? null, kind: over.kind ?? "card", look: null }, rows: [] }, "auto-versions", {
    directory: SCAN_DIRECTORY,
    products: loadProductData,
    checklists: (key) => loadChecklistsFor(key),
    cachedTitles: async () => [],
    quickCompCache: async () => null,
    liveSearch: async () => ({ ok: true, results: sold(titles), fetchedAt: "2026-11-12T20:00:00.000Z" }),
    storeQuickComp: async () => {},
  });
  return { top: result.matches[0] as ScanMatch | undefined, comp: result.comp };
}

const names = (match: ScanMatch | undefined) => (match ? versionChoicesFor(match).map((option) => option.name) : []);
const topps = (year: string) => `© ${year} THE TOPPS COMPANY, INC. ALL RIGHTS RESERVED.`;
const CARDS = (hardCards as { cards: HardCard[] }).cards;
const hard = (id: string): Lines => {
  const item = CARDS.find((card) => card.id === id)!;
  return { lines: item.typical_ocr_front, backLines: hardCardBack(item) };
};
const hardTitles = (id: string) => CARDS.find((card) => card.id === id)!.listing_title_examples;

const GRIFFIN_BACK = ["CPA-KG", "KONNOR GRIFFIN", "SHORTSTOP", topps("2025")];
const GRIFFIN_FRONT = ["BOWMAN CHROME", "1ST BOWMAN", "KONNOR GRIFFIN", "PITTSBURGH PIRATES", "SS"];

// --- fixed: no list of its own, so nothing is offered ---

for (const [name, front] of Object.entries({
  "the certified autograph notice read": [...GRIFFIN_FRONT, "TOPPS CERTIFIED AUTOGRAPH ISSUE"],
  "only the code read": GRIFFIN_FRONT,
})) {
  test(`Griffin CPA-KG, ${name}: signed, and never offered Bowman Chrome's base parallels`, async () => {
    const { top } = await scan({ lines: front, backLines: GRIFFIN_BACK });
    assert.deepEqual([top?.playerName, top?.yearLabel, top?.setBrand, top?.cardNumber], ["Konnor Griffin", "2025", "Bowman Chrome", "CPA-KG"]);
    assert.equal(top?.isAuto, true);
    assert.equal(top?.parallel, "");
    assert.deepEqual(top?.parallelOptions, []);
    assert.deepEqual(names(top), []);
  });
}

test("Griffin CPA-KG with 03/5 read: the run is kept, and the base card's Red Refractor /5 is never named for the auto", async () => {
  const { top } = await scan({ lines: [...GRIFFIN_FRONT, "03/5"], backLines: GRIFFIN_BACK });
  assert.equal(top?.isAuto, true);
  assert.equal(top?.parallel, "");
  assert.deepEqual(names(top), []);
  assert.equal(top ? versionFromSerial(top) : null, null);
});

test("Griffin CPA-KG with sales: the versions its own sales name are offered, never the base list, and nothing is priced as Base", async () => {
  const { top, comp } = await scan({ lines: GRIFFIN_FRONT, backLines: GRIFFIN_BACK }, [
    "2025 Bowman Chrome Konnor Griffin 1st Bowman Auto CPA-KG Refractor /499 Pirates",
    "Konnor Griffin 2025 Bowman Chrome Prospect Autograph CPA-KG Blue Refractor /150",
    "2025 Bowman Chrome Konnor Griffin Auto CPA-KG Pirates",
  ]);
  assert.equal(top?.isAuto, true);
  assert.equal(top?.parallel, "");
  assert.equal(comp.status, "split");
  assert.ok(!names(top).some((name) => /geometric|raywave|rookie red/i.test(name)), names(top).join(", "));
});

test("Holliday RA-JH, only the code read: signed, never offered Topps Chrome's base parallels", async () => {
  const { top } = await scan({ lines: ["TOPPS CHROME", "JACKSON HOLLIDAY", "BALTIMORE ORIOLES"], backLines: ["RA-JH", "JACKSON HOLLIDAY", "SECOND BASE", topps("2024")] });
  assert.deepEqual([top?.playerName, top?.setBrand, top?.cardNumber, top?.isAuto], ["Jackson Holliday", "Topps Chrome", "RA-JH", true]);
  assert.deepEqual(top?.parallelOptions, []);
  assert.deepEqual(names(top), []);
});

for (const title of ["PRIZM SIGNATURES", "PRIZM AUTOGRAPHS"]) {
  test(`a raw Prizm card that prints ${title}: signed, never offered the base Prizm parallels`, async () => {
    const { top } = await scan({ lines: ["PRIZM"], backLines: ["NO. 24", "JADEN AKINS", title, "2025-26 PANINI PRIZM BASKETBALL"] });
    assert.equal(top?.isAuto, true);
    assert.deepEqual(top?.parallelOptions, []);
    assert.deepEqual(names(top), []);
  });
}

test("James Cook's certified autograph (hc-074), 05/15 read: the run is kept, the base card's /15 versions are not offered", async () => {
  const { top } = await scan(hard("hc-074"), hardTitles("hc-074"));
  // The back names no product. Resurgence and Cosmic Chrome both put him at #11, so the set stays open.
  assert.deepEqual([top?.playerName, top?.setBrand, top?.cardNumber, top?.isAuto, top?.serialRun], ["James Cook", "", "11", true, 15]);
  assert.equal(top?.parallel, "");
  assert.deepEqual(names(top), []);
});

// --- its own list: offered as before ---

test("Peterson LU-DP (Level Up Signatures): its own code's list, never Base", async () => {
  const { top } = await scan({ lines: ["TOPPS", "DARRYN PETERSON", "LEVEL UP SIGNATURES"], backLines: ["LU-DP", "DARRYN PETERSON", "2026-27 TOPPS BASKETBALL", topps("2026")] });
  assert.equal(top?.isAuto, true);
  assert.deepEqual(names(top), ["Rainbow Foilboard", "Green Rainbow", "Gold Rainbow", "Orange Rainbow", "Black Rainbow", "Red Rainbow", "FoilFractor"]);
});

test("the LaPorta patch auto, serial missed (hc-116): its own section's ten versions, and its sales split by version, never one price", async () => {
  const { top, comp } = await scan(hard("hc-116"), hardTitles("hc-116"));
  assert.deepEqual([top?.playerName, top?.setBrand, top?.cardNumber, top?.insertName], ["Sam LaPorta", "Panini Illusions", "131", "First Impressions"]);
  assert.equal(top?.isAuto && top?.isRelic, true);
  assert.equal(top?.parallel, "");
  assert.equal(top?.serialRun, null);
  assert.deepEqual(names(top), ["Base", "Red", "Blue", "Black", "FOTL Black Ice", "Gold", "FOTL Green", "Green", "FOTL Purple", "Purple"]);
  assert.equal(comp.status, "split");
  if (comp.status === "split") assert.deepEqual(comp.groups.map((group) => `${group.label} x${group.nSales}`).sort(), ["/10, parallel not named x2", "Blue x1", "Red x3", "Version not named x2"]);
});

test("the LaPorta patch auto with 03/10 read (hc-115): only its own two /10 versions", async () => {
  const { top } = await scan(hard("hc-115"));
  assert.equal(top?.serialRun, 10);
  assert.deepEqual(names(top), ["FOTL Green", "Green"]);
});

test("a patch auto with no list of ours and its serial missed (Daniels, National Treasures): nothing offered, nothing priced from mixed sales", async () => {
  const { top, comp } = await scan(
    {
      lines: ["NATIONAL TREASURES", "ROOKIE PATCH AUTOGRAPH", "JAYDEN DANIELS", "COMMANDERS"],
      backLines: ["No. 163", "JAYDEN DANIELS", "THE ENCLOSED PLAYER-WORN MATERIAL IS GUARANTEED BY PANINI AMERICA, INC.", "2024 PANINI - NATIONAL TREASURES FOOTBALL", "© 2024 Panini America, Inc. Printed in the USA."],
    },
    ["2024 National Treasures Jayden Daniels RPA Rookie Patch Auto #163 /99", "Jayden Daniels 2024 National Treasures Rookie Patch Autograph Gold #163 /10", "2024 Panini National Treasures Jayden Daniels RPA #163 Holo Silver /25"],
  );
  assert.equal(top?.isAuto && top?.isRelic, true);
  assert.equal(top?.parallel, "");
  assert.equal(top?.serialRun, null);
  assert.deepEqual(top?.parallelOptions, []);
  assert.equal(comp.status, "split");
});

// --- unchanged ---

test("the Lemon Inception auto is unchanged: no list, and Green once its own sales agree", async () => {
  const lines: Lines = {
    lines: ["INCEPTION", "MAKAI LEMON", "PHILADELPHIA EAGLES", "WR", "RC", "TOPPS CERTIFIED AUTOGRAPH ISSUE"],
    backLines: ["RAV-ML", "INCEPTION", "MAKAI LEMON", "ROOKIE AUTOGRAPH VARIATIONS CARD", "FROM 2026 TOPPS INCEPTION FOOTBALL", "© 2026 THE TOPPS COMPANY, INC."],
  };
  const none = await scan(lines);
  assert.equal(none.top?.isAuto, true);
  assert.deepEqual(names(none.top), []);
  const green = await scan(lines, ["Makai Lemon 2026 Topps Inception Variation Green Rookie RC Auto #RAV-ML", "2026 Topps Inception Makai Lemon Green Rookie Auto Variation RAV-ML Eagles"]);
  assert.equal(green.top?.parallel, "Green");
  assert.equal(green.comp.status, "ok");
});

test("a plain unsigned card is unchanged: Base and the set's parallels are offered", async () => {
  const { top } = await scan({ lines: ["PRIZM"], backLines: ["NO. 24", "JADEN AKINS", "2025-26 PANINI PRIZM BASKETBALL"] });
  assert.equal(top?.isAuto, false);
  assert.deepEqual(names(top).slice(0, 4), ["Base", "Green", "Hyper", "Orange Ice"]);
  assert.equal(names(top).length, 49);
});

test("a plain Bowman chrome prospect card (BCP-22) is unchanged: its own BCP list", async () => {
  const { top } = await scan({ lines: ["BOWMAN", "JJ WETHERHOLT", "ST. LOUIS CARDINALS"], backLines: ["BCP-22", "JJ WETHERHOLT", "INF-3B", topps("2025")] });
  assert.equal(top?.isAuto, false);
  assert.ok(names(top).some((name) => /refractor/i.test(name)), names(top).join(", "));
  assert.ok(names(top).length > 20);
});

test("a signed slab is unchanged: the label's own words and the set's list (a base card signed later keeps its parallels)", async () => {
  const nacua = await scan({ kind: "slab", lines: ["PSA", "2023 DONRUSS OPTIC", "#238", "PUKA NACUA", "AUTHENTIC", "STARS", "AUTO 10", "87654321"] });
  assert.equal(nacua.top?.isAuto, true);
  assert.deepEqual(names(nacua.top).slice(0, 3), ["Stars", "Red Stars", "Purple Stars"]);
  assert.equal(names(nacua.top).length, 39);
  const hardaway = await scan({ kind: "slab", lines: ["PSA", "2025 PANINI PRIZM", "#24", "ANFERNEE HARDAWAY", "LEGACY SIGNATURES", "GEM MT 10", "12345678"] });
  assert.equal(hardaway.top?.isAuto, true);
  assert.equal(names(hardaway.top).length, 49);
});

test("SIGNATURE SERIES and a facsimile signature are unchanged: not signed, the set's list offered", async () => {
  for (const title of ["SIGNATURE SERIES", "FACSIMILE SIGNATURE"]) {
    const { top } = await scan({ lines: ["PRIZM"], backLines: ["NO. 24", "JADEN AKINS", title, "2025-26 PANINI PRIZM BASKETBALL"] });
    assert.equal(top?.isAuto, false, title);
    assert.ok(names(top).length >= 48, title);
    assert.ok(names(top).includes("Green") && names(top).includes("Silver"), title);
  }
});
