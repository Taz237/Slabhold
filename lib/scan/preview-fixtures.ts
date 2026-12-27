import type { QuickCompIdentity } from "@/lib/quick-comp/identity";
import { compIdentityFromMatch, scanCompGrade, summarizeSales, type ScanCompResult, type SoldsState } from "./comp";
import type { LiveSoldsResult } from "./live-solds";
import type { ScanMatch } from "./match";

/**
 * Made-up scan results for the sheet preview (/scan/preview). Real player
 * names on generic cards, no logos, and certs that are not real.
 */

/** A plain card drawn in SVG: a silver frame, a dark panel and a light sweep. No logos or marks. */
export const PREVIEW_PHOTO = `data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 250 350">
<defs>
<linearGradient id="frame" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f4f4f5"/><stop offset=".45" stop-color="#a1a1aa"/><stop offset=".55" stop-color="#e4e4e7"/><stop offset="1" stop-color="#71717a"/></linearGradient>
<linearGradient id="panel" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3f3f46"/><stop offset="1" stop-color="#18181b"/></linearGradient>
<linearGradient id="sweep" x1="0" y1="0" x2="1" y2="1"><stop offset=".35" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".18"/><stop offset=".65" stop-color="#fff" stop-opacity="0"/></linearGradient>
</defs>
<rect width="250" height="350" rx="14" fill="url(#frame)"/>
<rect x="14" y="14" width="222" height="322" rx="8" fill="url(#panel)"/>
<circle cx="125" cy="140" r="46" fill="#52525b"/>
<path d="M55 300c8-62 44-92 70-92s62 30 70 92z" fill="#52525b"/>
<rect x="14" y="14" width="222" height="322" rx="8" fill="url(#sweep)"/>
<rect x="30" y="296" width="120" height="14" rx="3" fill="#e4e4e7"/>
</svg>`,
)}`;

/** A made-up card back: a code, a name bar and lines of text. No logos, no photo. */
export const PREVIEW_BACK_PHOTO = `data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 250 350">
<rect width="250" height="350" rx="14" fill="#27272a"/>
<rect x="14" y="14" width="222" height="322" rx="8" fill="#3f3f46"/>
<rect x="100" y="34" width="50" height="14" rx="3" fill="#e4e4e7"/>
<rect x="60" y="120" width="130" height="14" rx="3" fill="#f4f4f5"/>
<rect x="72" y="142" width="106" height="10" rx="3" fill="#a1a1aa"/>
<rect x="40" y="186" width="170" height="7" rx="3" fill="#71717a"/>
<rect x="46" y="200" width="158" height="7" rx="3" fill="#71717a"/>
<rect x="40" y="214" width="170" height="7" rx="3" fill="#71717a"/>
<rect x="56" y="228" width="138" height="7" rx="3" fill="#71717a"/>
<rect x="40" y="300" width="170" height="5" rx="2" fill="#52525b"/>
<rect x="60" y="310" width="130" height="5" rx="2" fill="#52525b"/>
</svg>`,
)}`;

const SURE = { player: "sure", year: "sure", set: "sure", number: "sure", parallel: "sure" } as const;

export const PREVIEW_SLAB: ScanMatch = {
  catalogId: "preview-luka",
  playerName: "Luka Doncic",
  sport: "Basketball",
  yearLabel: "2018-19",
  setBrand: "Panini Prizm",
  cardNumber: "280",
  parallel: "Silver",
  serialRun: null,
  serialNo: "",
  isRookie: true,
  isAuto: false,
  grade: { company: "PSA", number: "10", qualifier: "", certNumber: "00000000", authentic: false, autoGrade: "" },
  score: 125,
  sureness: SURE,
  parallelOptions: [{ name: "Silver", serialRun: null }],
};

/** A slab whose label named no parallel: the sheet asks "Which version?". A made-up player and card. */
export const PREVIEW_SLAB_VERSION: ScanMatch = {
  ...PREVIEW_SLAB,
  catalogId: null,
  playerName: "Fixture Player",
  sport: "Football",
  yearLabel: "2025",
  setBrand: "Topps Chrome",
  cardNumber: "306",
  parallel: "",
  sureness: { ...SURE, parallel: "unsure" },
  parallelOptions: [
    { name: "Base", serialRun: null },
    { name: "Refractor", serialRun: null },
    { name: "X-Fractor", serialRun: null },
    { name: "Prism Refractor", serialRun: null },
  ],
};

/** A slab whose grader didn't read (the logo is a picture): the sheet asks "Which grader?". Nothing is priced. */
export const PREVIEW_SLAB_GRADER: ScanMatch = {
  ...PREVIEW_SLAB_VERSION,
  parallel: "X-Fractor",
  sureness: { ...SURE },
  parallelOptions: [{ name: "X-Fractor", serialRun: null }],
  grade: { company: "", number: "10", qualifier: "", certNumber: "00000000", authentic: false, autoGrade: "" },
};

/** A slab whose label was cut off under the grader: "Which grade?". */
export const PREVIEW_SLAB_GRADE: ScanMatch = {
  ...PREVIEW_SLAB_GRADER,
  grade: { company: "PSA", number: "", qualifier: "", certNumber: "", authentic: false, autoGrade: "" },
};

/** The same slab after X-Fractor was picked and the read again failed: the pick stays, prices say unavailable. */
export const PREVIEW_SLAB_VERSION_PICKED: ScanMatch = {
  ...PREVIEW_SLAB_VERSION,
  parallel: "X-Fractor",
  sureness: { ...PREVIEW_SLAB_VERSION.sureness, parallel: "sure" },
};

const RAW_OPTIONS = [
  { name: "Base", serialRun: null },
  { name: "Silver", serialRun: null },
  { name: "Red", serialRun: 299 },
  { name: "Blue", serialRun: 199 },
  { name: "Purple", serialRun: 99 },
  { name: "Gold", serialRun: 10 },
];

export const PREVIEW_RAW: ScanMatch[] = [
  {
    catalogId: "preview-wemby-prizm",
    playerName: "Victor Wembanyama",
    sport: "Basketball",
    yearLabel: "2023-24",
    setBrand: "Panini Prizm",
    cardNumber: "136",
    parallel: "",
    serialRun: null,
    serialNo: "",
    isRookie: true,
    isAuto: false,
    grade: null,
    score: 83,
    sureness: { player: "sure", year: "likely", set: "likely", number: "unsure", parallel: "unsure" },
    parallelOptions: RAW_OPTIONS,
  },
  {
    catalogId: "preview-wemby-select",
    playerName: "Victor Wembanyama",
    sport: "Basketball",
    yearLabel: "2023-24",
    setBrand: "Panini Select",
    cardNumber: "87",
    parallel: "",
    serialRun: null,
    serialNo: "",
    isRookie: true,
    isAuto: false,
    grade: null,
    score: 61,
    sureness: { player: "sure", year: "likely", set: "unsure", number: "unsure", parallel: "unsure" },
    parallelOptions: [{ name: "Base", serialRun: null }, { name: "Silver", serialRun: null }],
  },
  {
    catalogId: "preview-wemby-hoops",
    playerName: "Victor Wembanyama",
    sport: "Basketball",
    yearLabel: "2023-24",
    setBrand: "Hoops",
    cardNumber: "277",
    parallel: "",
    serialRun: null,
    serialNo: "",
    isRookie: true,
    isAuto: false,
    grade: null,
    score: 58,
    sureness: { player: "sure", year: "likely", set: "unsure", number: "unsure", parallel: "unsure" },
    parallelOptions: [{ name: "Base", serialRun: null }],
  },
];

/** A numbered parallel read from the serial stamp: one checklist parallel fits. */
export const PREVIEW_NUMBERED: ScanMatch = {
  ...PREVIEW_RAW[0],
  parallel: "Gold",
  serialRun: 10,
  serialNo: "7",
  score: 130,
  sureness: SURE,
  parallelOptions: [{ name: "Gold", serialRun: 10 }],
};

/**
 * A numbered card (4/10) in a set we have no version list for, whose sales name no version: there
 * is nothing to pick, so the sheet says so and Add still works ("Parallel (not sure)", run kept).
 */
export const PREVIEW_NO_LIST: ScanMatch = {
  ...PREVIEW_NUMBERED,
  catalogId: null,
  playerName: "Josh Allen",
  sport: "Football",
  yearLabel: "2025",
  setBrand: "Panini Revolution",
  cardNumber: "16",
  parallel: "",
  serialRun: 10,
  serialNo: "4",
  isRookie: false,
  sureness: { ...SURE, parallel: "unsure" },
  parallelOptions: [],
  versions: undefined,
};

/** A raw card from before parallels existed: Base, settled by its era, with nothing asked. */
export const PREVIEW_ERA: ScanMatch = {
  ...PREVIEW_RAW[0],
  catalogId: null,
  playerName: "Ken Griffey Jr.",
  sport: "Baseball",
  yearLabel: "1989",
  setBrand: "Upper Deck",
  cardNumber: "1",
  parallel: "Base",
  serialRun: null,
  serialNo: "",
  isRookie: true,
  sureness: { ...SURE, set: "likely", parallel: "likely" },
  parallelOptions: [{ name: "Base", serialRun: null }],
  versions: undefined,
  parallelSource: "era",
};

/** Made-up cached sales for the scan-to-comp preview, by card, parallel and grade. */
export async function previewCompLookup(identity: QuickCompIdentity): Promise<ScanCompResult> {
  await new Promise((resolve) => setTimeout(resolve, 250));
  const key = `${identity.playerName}|${identity.parallel}|${identity.grade}`;
  const day = (n: number) => `2026-10-${String(n).padStart(2, "0")}T12:00:00Z`;
  const sales: Record<string, number[]> = {
    "Luka Doncic|Silver|PSA 10": [880, 910, 940, 1010, 1060, 1100],
    "Luka Doncic|Silver|Raw": [190, 205, 210, 220],
    "Victor Wembanyama|Base|Raw": [18, 21],
    "Ken Griffey Jr.|Base|Raw": [52, 55, 61, 58],
    "Victor Wembanyama|Silver|Raw": [140, 150, 152, 149, 165],
    "Victor Wembanyama|Base|PSA 10": [95, 102, 99, 110],
  };
  const prices = sales[key];
  if (!prices) return { status: "none" };
  return summarizeSales(
    prices.map((price, index) => ({ price, soldAt: day(index * 4 + 1) })),
    { asOf: day(28), source: "quick-comp" },
  );
}

/** The slab's last eBay solds, as the live lookup returns them. */
export const PREVIEW_SOLDS: SoldsState = {
  status: "done",
  comp: summarizeSales(
    [880, 910, 940, 1010, 1060, 1100].map((price, index) => ({ price, soldAt: `2026-11-${String(index + 1).padStart(2, "0")}T12:00:00Z` })),
    { asOf: "2026-11-08T12:00:00Z", source: "live" },
  ),
  query: "preview",
};

/** A raw numbered card whose parallel came from its recent sold titles. */
export const PREVIEW_FROM_SALES: ScanMatch = {
  ...PREVIEW_NUMBERED,
  parallel: "Pink/Red",
  serialRun: 299,
  serialNo: "137",
  sureness: { ...PREVIEW_NUMBERED.sureness, parallel: "likely" },
  parallelOptions: [{ name: "Pink/Red", serialRun: 299 }],
  parallelSource: "sales",
};

/** Its last solds: the Pink/Red /299 group only. */
export const PREVIEW_SOLDS_PARALLEL: SoldsState = {
  status: "done",
  comp: {
    ...summarizeSales(
      [34.99, 36, 38].map((price, index) => ({ price, soldAt: `2026-10-${String(20 + index * 4).padStart(2, "0")}T12:00:00Z` })),
      { asOf: "2026-11-08T12:00:00Z", source: "live" },
    ),
    ...{ parallel: "Pink/Red", groups: [{ label: "Pink/Red", nSales: 3 }] },
  } as ScanCompResult,
  query: "preview",
};

/** A numbered card whose sales name no color: priced from its run's sales, the parallel left open. */
export const PREVIEW_RUN_ONLY: ScanMatch = {
  ...PREVIEW_FROM_SALES,
  parallel: "",
  parallelSource: undefined,
  sureness: { ...PREVIEW_FROM_SALES.sureness, parallel: "unsure" },
  parallelOptions: [],
};

export const PREVIEW_SOLDS_RUN_ONLY: SoldsState = {
  status: "done",
  comp: {
    ...summarizeSales(
      [30, 32].map((price, index) => ({ price, soldAt: `2026-11-${String(3 + index * 5).padStart(2, "0")}T12:00:00Z` })),
      { asOf: "2026-11-08T12:00:00Z", source: "live" },
    ),
    ...{ parallel: "/299, parallel not named", groups: [{ label: "/299, parallel not named", nSales: 2 }] },
  } as ScanCompResult,
  query: "preview",
};

/** An unnumbered base Prizm: priced from Base sales, the parallel left open. */
export const PREVIEW_UNNUMBERED: ScanMatch = {
  ...PREVIEW_NUMBERED,
  parallel: "",
  serialRun: null,
  serialNo: "",
  parallelSource: undefined,
  sureness: { ...PREVIEW_NUMBERED.sureness, parallel: "unsure" },
  parallelOptions: [],
};

/** Its Base sales, with the Silver sales offered to tap. */
export const PREVIEW_SOLDS_BASE_OFFERS: SoldsState = {
  status: "done",
  comp: {
    ...summarizeSales(
      [8, 9, 10].map((price, index) => ({ price, soldAt: `2026-11-${String(5 + index * 2).padStart(2, "0")}T12:00:00Z` })),
      { asOf: "2026-11-12T12:00:00Z", source: "live" },
    ),
    ...{ parallel: "Base", groups: [{ label: "Silver", nSales: 10 }, { label: "Base", nSales: 3 }] },
  } as ScanCompResult,
  query: "preview",
};

/**
 * The 2026-27 Topps Rookie Code #RC-3 (TestFlight 7): the insert named from its front, its version
 * open. "Pick your card" lists it above his Bounce insert; its sales show by version, never as Base.
 */
export const PREVIEW_ROOKIE_CODE: ScanMatch[] = [
  {
    catalogId: null,
    playerName: "Cameron Boozer",
    sport: "Basketball",
    yearLabel: "2026-27",
    setBrand: "Topps",
    cardNumber: "RC-3",
    insertName: "Rookie Code",
    parallel: "",
    serialRun: null,
    serialNo: "",
    isRookie: true,
    isAuto: false,
    grade: null,
    score: 70,
    sureness: { player: "sure", year: "sure", set: "likely", number: "likely", parallel: "unsure" },
    parallelOptions: [
      { name: "Base", serialRun: null },
      { name: "Rainbow Foilboard", serialRun: null },
      { name: "Purple Rainbow", serialRun: 250 },
      { name: "Gold Rainbow", serialRun: 50 },
    ],
  },
  {
    catalogId: null,
    playerName: "Cameron Boozer",
    sport: "Basketball",
    yearLabel: "2026-27",
    setBrand: "Topps",
    cardNumber: "TB-18",
    insertName: "Bounce",
    parallel: "",
    serialRun: null,
    serialNo: "",
    isRookie: true,
    isAuto: false,
    grade: null,
    score: 40,
    sureness: { player: "sure", year: "sure", set: "likely", number: "unsure", parallel: "unsure" },
    parallelOptions: [],
  },
];

/** The Rookie Code's sales by version: the plain insert and its Refractor, never priced as Base. */
export const PREVIEW_SOLDS_ROOKIE_CODE: SoldsState = {
  status: "done",
  comp: {
    status: "split",
    groups: [
      { label: "Base", nSales: 3, lastPriceCents: 700, lastSoldAt: "2026-11-14T12:00:00Z" },
      { label: "Refractor", nSales: 2, lastPriceCents: 1700, lastSoldAt: "2026-11-13T12:00:00Z" },
    ],
  },
  query: "preview",
};

/** Only Silver sales came back: no Base price. */
export const PREVIEW_SOLDS_NO_BASE: SoldsState = {
  status: "done",
  comp: { status: "split", missing: "Base", groups: [{ label: "Silver", nSales: 10, lastPriceCents: 6500, lastSoldAt: "2026-11-12T12:00:00Z" }] },
  query: "preview",
};

/** Two sales more than 10x apart: shown on Quick Comp, never a "Last sold" on Add card. */
export const PREVIEW_SOLDS_UNCLEAN: SoldsState = {
  status: "done",
  comp: {
    ...summarizeSales(
      [
        { price: 45, soldAt: "2026-11-12T12:00:00Z" },
        { price: 3, soldAt: "2026-11-10T12:00:00Z" },
      ],
      { asOf: "2026-11-12T12:00:00Z", source: "live" },
    ),
    ...{ parallel: "Base", unclean: true },
  } as ScanCompResult,
  query: "preview",
};

export const PREVIEW_SOLDS_LOOKING: SoldsState = { status: "looking" };

/** A brand-new card: a player new to us, numbered /10, no parallel named, no sales yet. Made up. */
export const PREVIEW_NEW_PRODUCT: ScanMatch = {
  ...PREVIEW_RAW[0],
  catalogId: null,
  playerName: "Wayne Knight",
  sport: "Football",
  yearLabel: "2026",
  setBrand: "Bowman U Chrome",
  cardNumber: "BCP-68",
  parallel: "",
  serialRun: 10,
  serialNo: "3",
  isRookie: false,
  isAuto: false,
  firstBowman: true,
  playerNew: true,
  sureness: { player: "likely", year: "likely", set: "likely", number: "sure", parallel: "unsure" },
  parallelOptions: [],
};

/** "No sales yet", with last year's similar cards and last year's /10 parallels to tap. Made-up sales. */
export const PREVIEW_SOLDS_ESTIMATE: SoldsState = {
  status: "done",
  comp: { status: "none", searched: true },
  query: "preview",
  similar: {
    estimate: {
      basis: "2025 Bowman U Chrome /10 1st Bowman",
      nSales: 6,
      medianCents: 14500,
      lowCents: 9000,
      highCents: 31000,
      examples: [
        { player: "Player One", priceCents: 16500, soldAt: "2026-10-28T18:00:00.000Z" },
        { player: "Player Two", priceCents: 12500, soldAt: "2026-10-19T18:00:00.000Z" },
        { player: "Player Three", priceCents: 31000, soldAt: "2026-10-02T18:00:00.000Z" },
      ],
    },
    parallels: ["Black", "Sapphire Black", "Gold Wave"],
  },
};
export const PREVIEW_SOLDS_NONE: SoldsState = { status: "done", comp: { status: "none", searched: true }, query: "preview" };
export const PREVIEW_SOLDS_LIMITED: SoldsState = {
  status: "done",
  comp: { status: "limited", reason: "daily", resetAt: "2026-11-13T00:00:00.000Z" },
  query: null,
};

/** The live lookup for the preview and tests: the same matches, the made-up sales for the top one. */
export async function previewSolds(_capture: unknown, matches: ScanMatch[]): Promise<LiveSoldsResult> {
  const top = matches[0];
  const target = top ? compIdentityFromMatch(top, scanCompGrade(top)) : null;
  const comp = target ? await previewCompLookup(target.identity) : { status: "none" as const, searched: true };
  return { matches, comp: comp.status === "none" ? { status: "none", searched: true } : comp, query: "preview" };
}

/** "Or one of these" with listing photos: the top match and one alternate have one, one has none. Made up. */
export const PREVIEW_WITH_PHOTOS: ScanMatch[] = [
  { ...PREVIEW_RAW[0], listing: { imageUrl: "/quick-comp/sample-card.svg", soldAt: "2026-11-02T18:00:00.000Z" } },
  ...PREVIEW_RAW.slice(1).map((match, index) =>
    index === 0 ? { ...match, listing: { imageUrl: "/quick-comp/sample-card.svg", soldAt: "2026-10-20T18:00:00.000Z" } } : match,
  ),
];

/** Knight as read with nothing saying Sapphire: plain Bowman U Chrome, with the Sapphire question. Made up. */
export const PREVIEW_SAPPHIRE_ASK: ScanMatch = { ...PREVIEW_NEW_PRODUCT, sapphireOption: "Bowman U Chrome Sapphire" };

/** The same card once most sold titles (or the collector) say Sapphire. */
export const PREVIEW_SAPPHIRE: ScanMatch = { ...PREVIEW_NEW_PRODUCT, setBrand: "Bowman U Chrome Sapphire", setSource: "sales" };

/** One sale, and it names a parallel: "Black · 1 sale $40.00". The parallel stays open until it is tapped. */
export const PREVIEW_SOLDS_NAMES_BLACK: SoldsState = {
  status: "done",
  comp: { status: "split", groups: [{ label: "Black", nSales: 1, lastPriceCents: 4000, lastSoldAt: "2026-11-08T18:00:00.000Z" }] },
  query: "preview",
};

/**
 * A patch auto whose sideways serial didn't read (the 2023 Illusions First Impressions #131, /10):
 * the version is open, and "Pick your version" lists every version on the checklist.
 */
export const PREVIEW_VERSIONS: ScanMatch = {
  ...PREVIEW_UNNUMBERED,
  catalogId: null,
  playerName: "Sam LaPorta",
  sport: "Football",
  yearLabel: "2023",
  setBrand: "Panini Illusions",
  cardNumber: "131",
  insertName: "First Impressions",
  isRookie: true,
  isAuto: true,
  isRelic: true,
  grade: null,
  versions: [
    { name: "Base", serialRun: 399 },
    { name: "Red", serialRun: 199 },
    { name: "Blue", serialRun: 99 },
    { name: "Black", serialRun: 50 },
    { name: "FOTL Black Ice", serialRun: 50 },
    { name: "Gold", serialRun: 25 },
    { name: "FOTL Green", serialRun: 10 },
    { name: "Green", serialRun: 10 },
    { name: "FOTL Purple", serialRun: 1 },
    { name: "Purple", serialRun: 1 },
  ],
};

/** Its recent sales: two versions named, the rest not. */
export const PREVIEW_SOLDS_VERSIONS: SoldsState = {
  status: "done",
  comp: {
    status: "split",
    groups: [
      { label: "Base", nSales: 3, lastPriceCents: 4200, lastSoldAt: "2026-11-10T12:00:00Z" },
      { label: "Red", nSales: 2, lastPriceCents: 6100, lastSoldAt: "2026-11-08T12:00:00Z" },
    ],
  },
  query: "preview",
};

/** A raw rookie with a long version list and no number read: "Is it numbered?", then its color. Made-up sales. */
export const PREVIEW_ASK: ScanMatch = {
  ...PREVIEW_UNNUMBERED,
  catalogId: null,
  playerName: "Jaxson Dart",
  sport: "Football",
  yearLabel: "2025",
  setBrand: "Panini Prizm",
  cardNumber: "332",
  isRookie: true,
  isAuto: false,
  isRelic: false,
  grade: null,
  parallel: "",
  parallelSource: undefined,
  parallelOptions: [],
  serialRun: null,
  serialNo: "",
  versions: [
    ...["Base", "Silver", "Hyper", "Disco", "No Huddle", "Snakeskin", "Red White and Blue", "Green", "Green Ice", "Green Wave", "Orange Ice", "Pink", "Pink Wave", "Black and White Checker", "Blue Ice", "Purple Pulsar"].map((name) => ({ name, serialRun: null })),
    { name: "Orange Lazer", serialRun: 299 },
    { name: "Red", serialRun: 299 },
    { name: "Blue Wave", serialRun: 230 },
    { name: "Blue", serialRun: 199 },
    { name: "Hyper Blue", serialRun: 199 },
    { name: "Red Wave", serialRun: 149 },
    { name: "Purple", serialRun: 125 },
    { name: "Purple Ice", serialRun: 99 },
    { name: "Purple Wave", serialRun: 99 },
    { name: "Orange", serialRun: 75 },
    { name: "Red Shimmer", serialRun: 35 },
    { name: "Green Shimmer", serialRun: 25 },
    { name: "Gold", serialRun: 10 },
    { name: "Gold Shimmer", serialRun: 10 },
    { name: "Black", serialRun: 5 },
    { name: "Black Finite", serialRun: 1 },
    { name: "Gold Vinyl", serialRun: 1 },
  ],
};

/** Its recent sales: three versions named. */
export const PREVIEW_SOLDS_ASK: SoldsState = {
  status: "done",
  comp: {
    status: "split",
    groups: [
      { label: "Base", nSales: 21, lastPriceCents: 600, lastSoldAt: "2026-11-10T12:00:00Z" },
      { label: "Silver", nSales: 6, lastPriceCents: 4200, lastSoldAt: "2026-11-10T12:00:00Z" },
      { label: "Green Wave", nSales: 2, lastPriceCents: 1800, lastSoldAt: "2026-11-08T12:00:00Z" },
    ],
  },
  query: "preview",
};

/** Hit reveals (lib/scan/hit.ts), on made-up cards. A 1/1: Crystal Shatter, the full show. */
export const PREVIEW_HIT_ONE_OF_ONE: ScanMatch = {
  ...PREVIEW_NUMBERED,
  playerName: "Fixture Player",
  parallel: "Gold Vinyl",
  serialRun: 1,
  runRead: 1,
  serialNo: "1",
  parallelOptions: [{ name: "Gold Vinyl", serialRun: 1 }],
};

/** An on-card auto with a patch: Storm Strike. */
export const PREVIEW_HIT_AUTO: ScanMatch = {
  ...PREVIEW_NUMBERED,
  playerName: "Fixture Player",
  parallel: "Base",
  serialRun: 99,
  serialNo: "41",
  isAuto: true,
  isRelic: true,
  subset: "Rookie Patch Autographs",
  parallelOptions: [{ name: "Base", serialRun: 99 }],
};

/** Numbered /25: Pixel Rebuild, the quick version. Also the card the "first hit" preview plays. */
export const PREVIEW_HIT_NUMBERED: ScanMatch = {
  ...PREVIEW_NUMBERED,
  playerName: "Fixture Player",
  parallel: "Orange",
  serialRun: 25,
  runRead: 25,
  serialNo: "12",
  parallelOptions: [{ name: "Orange", serialRun: 25 }],
};

/** A plain card with small sales: not a hit, so it gets the normal reveal. */
export const PREVIEW_PLAIN: ScanMatch = {
  ...PREVIEW_NUMBERED,
  playerName: "Fixture Player",
  parallel: "Base",
  serialRun: null,
  serialNo: "",
  parallelOptions: [{ name: "Base", serialRun: null }],
};

export const PREVIEW_SOLDS_SMALL: SoldsState = {
  status: "done",
  comp: summarizeSales(
    [4, 5, 5, 6].map((price, index) => ({ price, soldAt: `2026-11-${String(index + 1).padStart(2, "0")}T12:00:00Z` })),
    { asOf: "2026-11-08T12:00:00Z", source: "live" },
  ),
  query: "preview",
};

/** A raw numbered card, 16/99, for the card reveal sheet. Made up, and under the hit line. */
export const PREVIEW_SERIAL: ScanMatch = {
  ...PREVIEW_RAW[0],
  parallel: "Blue",
  serialRun: 99,
  serialNo: "16",
  score: 130,
  sureness: SURE,
  parallelOptions: [{ name: "Blue", serialRun: 99 }],
};

/** Six recent sales: enough for a value. */
export const PREVIEW_SOLDS_SERIAL: SoldsState = {
  status: "done",
  comp: summarizeSales(
    [58, 62, 64, 70, 75, 82].map((price, index) => ({ price, soldAt: `2026-11-${String(index + 2).padStart(2, "0")}T12:00:00Z` })),
    { asOf: "2026-11-08T12:00:00Z", source: "live" },
  ),
  query: "preview",
};

/** Two recent sales: "Not enough recent sales for a value yet", with the sales themselves. */
export const PREVIEW_SOLDS_FEW: SoldsState = {
  status: "done",
  comp: summarizeSales(
    [64, 71].map((price, index) => ({ price, soldAt: `2026-11-${String(index + 4).padStart(2, "0")}T12:00:00Z` })),
    { asOf: "2026-11-08T12:00:00Z", source: "live" },
  ),
  query: "preview",
};

/** Sales for PREVIEW_NO_LIST whose titles name no version: never a price while the version is open. */
export const PREVIEW_SOLDS_NO_VERSION: SoldsState = {
  status: "done",
  comp: summarizeSales(
    [120, 135, 150].map((price, index) => ({ price, soldAt: `2026-11-${String(index + 3).padStart(2, "0")}T12:00:00Z` })),
    { asOf: "2026-11-08T12:00:00Z", source: "live" },
  ),
  query: "preview",
};
