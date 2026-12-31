"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { SearchDoor } from "@/components/add-card/search-door";
import { CompSheet } from "@/components/scan/comp-sheet";
import { ScanHub } from "@/components/scan/scan-hub";
import { ConfirmSheet, type ConfirmSheetState } from "@/components/scan/confirm-sheet";
import { closestMatch } from "@/lib/scan/closest";
import { matchFromCatalog } from "@/lib/scan/miss-finder";
import { markFirstHit, resetFirstHit } from "@/lib/scan/hit-store";
import { saveScan, saveScanMatch } from "@/lib/capture";
import { newScanId, scanAddPath, scanHandoffFrom } from "@/lib/scan/handoff";
import type { ScanMatch } from "@/lib/scan/match";
import {
  PREVIEW_NUMBERED,
  PREVIEW_BACK_PHOTO,
  PREVIEW_PHOTO,
  PREVIEW_ERA,
  PREVIEW_RAW,
  PREVIEW_SLAB,
  PREVIEW_SLAB_VERSION,
  PREVIEW_SLAB_GRADER,
  PREVIEW_SLAB_GRADE,
  PREVIEW_SLAB_VERSION_PICKED,
  PREVIEW_FROM_SALES,
  PREVIEW_SOLDS,
  PREVIEW_SOLDS_PARALLEL,
  PREVIEW_RUN_ONLY,
  PREVIEW_UNNUMBERED,
  PREVIEW_SOLDS_BASE_OFFERS,
  PREVIEW_SOLDS_NO_BASE,
  PREVIEW_ROOKIE_CODE,
  PREVIEW_SOLDS_ROOKIE_CODE,
  PREVIEW_SOLDS_UNCLEAN,
  PREVIEW_SOLDS_RUN_ONLY,
  PREVIEW_SOLDS_LIMITED,
  PREVIEW_SOLDS_LOOKING,
  PREVIEW_SOLDS_NONE,
  PREVIEW_NEW_PRODUCT,
  PREVIEW_WITH_PHOTOS,
  PREVIEW_SAPPHIRE_ASK,
  PREVIEW_SAPPHIRE,
  PREVIEW_SOLDS_NAMES_BLACK,
  PREVIEW_SOLDS_ESTIMATE,
  PREVIEW_VERSIONS,
  PREVIEW_ASK,
  PREVIEW_SOLDS_ASK,
  PREVIEW_SOLDS_VERSIONS,
  PREVIEW_HIT_ONE_OF_ONE,
  PREVIEW_HIT_AUTO,
  PREVIEW_HIT_NUMBERED,
  PREVIEW_NO_LIST,
  PREVIEW_PLAIN,
  PREVIEW_SOLDS_SMALL,
  PREVIEW_SERIAL,
  PREVIEW_SOLDS_NO_VERSION,
  PREVIEW_SOLDS_SERIAL,
  PREVIEW_SOLDS_FEW,
  previewCompLookup,
} from "@/lib/scan/preview-fixtures";

export type PreviewKind =
  | "slab"
  | "raw"
  | "numbered"
  | "card-value"
  | "card-few"
  | "matching"
  | "reading"
  | "reveal"
  | "reveal-fast"
  | "versions"
  | "ask"
  | "ask-looking"
  | "hit-shatter"
  | "hit-storm"
  | "hit-pixel"
  | "hit-first"
  | "hit-late"
  | "hit-none"
  | "none"
  | "miss-read"
  | "closest"
  | "closest-number"
  | "closest-set"
  | "guess"
  | "pick-other-brand"
  | "unpinned"
  | "offline"
  | "comp"
  | "comp-raw"
  | "comp-era"
  | "comp-none"
  | "comp-looking"
  | "comp-limited"
  | "comp-estimate"
  | "new-product"
  | "photos"
  | "sapphire-ask"
  | "sapphire"
  | "comp-sapphire-ask"
  | "slab-looking"
  | "slab-version"
  | "slab-grader"
  | "slab-grade"
  | "comp-slab-grader"
  | "slab-version-unavailable"
  | "from-sales"
  | "comp-from-sales"
  | "comp-run-only"
  | "comp-unnumbered"
  | "comp-no-base"
  | "comp-rookie-code"
  | "comp-no-list"
  | "unclean"
  | "flip"
  | "comp-flip"
  | "hub"
  | "hub-comp"
  | "door";

const SCREENS = new Set<PreviewKind>(["hub", "hub-comp", "door"]);

const STATES: Record<Exclude<PreviewKind, "hub" | "hub-comp" | "door">, ConfirmSheetState> = {
  slab: { kind: "ready", matches: [PREVIEW_SLAB], solds: PREVIEW_SOLDS },
  "slab-looking": { kind: "ready", matches: [PREVIEW_SLAB], solds: PREVIEW_SOLDS_LOOKING },
  "slab-version": { kind: "ready", matches: [PREVIEW_SLAB_VERSION], solds: { status: "done", comp: { status: "version" }, query: null } },
  "slab-grader": { kind: "ready", matches: [PREVIEW_SLAB_GRADER], solds: { status: "done", comp: { status: "grade" }, query: null } },
  "slab-grade": { kind: "ready", matches: [PREVIEW_SLAB_GRADE], solds: { status: "done", comp: { status: "grade" }, query: null } },
  "comp-slab-grader": { kind: "ready", matches: [PREVIEW_SLAB_GRADER], solds: { status: "done", comp: { status: "grade" }, query: null } },
  "slab-version-unavailable": { kind: "ready", matches: [PREVIEW_SLAB_VERSION_PICKED], solds: { status: "done", comp: { status: "unavailable" }, query: null } },
  "from-sales": { kind: "ready", matches: [PREVIEW_FROM_SALES], solds: PREVIEW_SOLDS_PARALLEL },
  "comp-from-sales": { kind: "ready", matches: [PREVIEW_FROM_SALES], solds: PREVIEW_SOLDS_PARALLEL },
  "comp-run-only": { kind: "ready", matches: [PREVIEW_RUN_ONLY], solds: PREVIEW_SOLDS_RUN_ONLY },
  "comp-unnumbered": { kind: "ready", matches: [PREVIEW_UNNUMBERED], solds: PREVIEW_SOLDS_BASE_OFFERS },
  "comp-no-base": { kind: "ready", matches: [PREVIEW_UNNUMBERED], solds: PREVIEW_SOLDS_NO_BASE },
  "comp-rookie-code": { kind: "ready", matches: PREVIEW_ROOKIE_CODE, solds: PREVIEW_SOLDS_ROOKIE_CODE },
  "comp-no-list": { kind: "ready", matches: [PREVIEW_NO_LIST], solds: PREVIEW_SOLDS_NO_VERSION },
  unclean: { kind: "ready", matches: [PREVIEW_UNNUMBERED], solds: PREVIEW_SOLDS_UNCLEAN },
  raw: { kind: "ready", matches: PREVIEW_RAW, solds: PREVIEW_SOLDS_NONE },
  numbered: { kind: "ready", matches: [PREVIEW_NUMBERED, ...PREVIEW_RAW.slice(1)] },
  "card-value": { kind: "ready", matches: [PREVIEW_SERIAL], solds: PREVIEW_SOLDS_SERIAL },
  "card-few": { kind: "ready", matches: [PREVIEW_SERIAL], solds: PREVIEW_SOLDS_FEW },
  matching: { kind: "matching" },
  reading: { kind: "matching" },
  reveal: { kind: "matching" },
  "reveal-fast": { kind: "ready", matches: [PREVIEW_SLAB], solds: PREVIEW_SOLDS },
  versions: { kind: "ready", matches: [PREVIEW_VERSIONS], solds: PREVIEW_SOLDS_VERSIONS },
  ask: { kind: "ready", matches: [PREVIEW_ASK], solds: PREVIEW_SOLDS_ASK },
  "ask-looking": { kind: "ready", matches: [PREVIEW_ASK], solds: PREVIEW_SOLDS_LOOKING },
  "hit-shatter": { kind: "ready", matches: [PREVIEW_HIT_ONE_OF_ONE], solds: PREVIEW_SOLDS_NONE },
  "hit-storm": { kind: "ready", matches: [PREVIEW_HIT_AUTO], solds: PREVIEW_SOLDS_NONE },
  "hit-pixel": { kind: "ready", matches: [{ ...PREVIEW_SLAB, grade: null }], solds: PREVIEW_SOLDS },
  "hit-first": { kind: "ready", matches: [PREVIEW_HIT_NUMBERED], solds: PREVIEW_SOLDS_NONE },
  "hit-late": { kind: "ready", matches: [{ ...PREVIEW_SLAB, grade: null }], solds: PREVIEW_SOLDS_LOOKING },
  "hit-none": { kind: "ready", matches: [PREVIEW_PLAIN], solds: PREVIEW_SOLDS_SMALL },
  flip: { kind: "back", matches: [{ ...PREVIEW_RAW[0], yearLabel: "", cardNumber: "", sureness: { ...PREVIEW_RAW[0].sureness, year: "unsure", number: "unsure" } }] },
  "comp-flip": { kind: "back", matches: [{ ...PREVIEW_RAW[0], cardNumber: "", sureness: { ...PREVIEW_RAW[0].sureness, number: "unsure" } }] },
  none: { kind: "none" },
  "miss-read": { kind: "none", read: { player: "Luka Doncic", year: "2018-19", set: "Panini Prizm", number: "" } },
  closest: {
    kind: "none",
    read: { player: "Mario Lemieux", year: "", set: "", number: "" },
    closest: {
      player: "Mario Lemieux",
      cards: (
        [
          ["1985-86", "Topps", "9"],
          ["1985-86", "O-Pee-Chee", "9"],
          ["1986-87", "Topps", "122"],
          ["1986-87", "O-Pee-Chee", "122"],
          ["1987-88", "O-Pee-Chee", "15"],
        ] as const
      ).map(([yearLabel, setBrand, cardNumber]) => closestMatch({ playerName: "Mario Lemieux", sport: "Hockey", yearLabel, setBrand, cardNumber })),
      confirmed: [true, false, false, false, false],
    },
  },
  "closest-number": {
    kind: "none",
    read: { player: "Labaron Philon Jr.", year: "2026-27", set: "Topps", number: "" },
    closest: {
      player: "Labaron Philon Jr.",
      read: "2026-27 Topps",
      cards: (
        [
          ["277", ""],
          ["NL-22", "No Limit"],
          ["NS-22", "New School"],
          ["RC-22", "Rookie Code"],
          ["EX-22", "Crafted Excellence"],
          ["TJ-22", "The Journey"],
        ] as const
      ).map(([cardNumber, insertName]) => closestMatch({ playerName: "Labaron Philon Jr.", sport: "Basketball", yearLabel: "2026-27", setBrand: "Topps", cardNumber, ...(insertName ? { insertName } : {}) })),
      confirmed: [false, false, false, false, false, false],
    },
  },
  "closest-set": {
    kind: "none",
    read: { player: "Cooper Flagg", year: "", set: "", number: "201" },
    closest: {
      player: "Cooper Flagg",
      read: "#201",
      open: "set",
      cards: (
        [
          ["2025-26", "Topps", "201", false],
          ["2025-26", "Topps Finest", "201", false],
          ["2025-26", "Topps Chrome", "", false],
          ["2025-26", "Bowman", "", true],
          ["2025-26", "Hoops", "", true],
        ] as const
      ).map(([yearLabel, setBrand, cardNumber, other]) => closestMatch({ playerName: "Cooper Flagg", sport: "Basketball", yearLabel, setBrand, cardNumber, ...(other ? { otherBrand: true as const } : {}) })),
      confirmed: [false, false, false, false, false],
    },
  },
  guess: {
    kind: "none",
    closest: {
      player: "",
      guess: true,
      cards: (
        [
          ["Joel Embiid", "2019-20", "Panini Prizm", "199"],
          ["Joel Embiid", "2019-20", "Donruss Optic", "77"],
          ["Joel Embiid", "2019-20", "Panini Mosaic", "40"],
        ] as const
      ).map(([playerName, yearLabel, setBrand, cardNumber]) => closestMatch({ playerName, sport: "Basketball", yearLabel, setBrand, cardNumber })),
      confirmed: [false, false, false],
    },
  },
  "pick-other-brand": {
    kind: "ready",
    matches: [
      { ...PREVIEW_RAW[0], catalogId: null, playerName: "Labaron Philon Jr.", yearLabel: "2026-27", setBrand: "Topps", cardNumber: "277", serialRun: 50, serialNo: "50", sureness: { player: "sure", year: "likely", set: "likely", number: "likely", parallel: "unsure" }, parallelOptions: [] },
      { ...PREVIEW_RAW[0], catalogId: null, playerName: "Labaron Philon Jr.", yearLabel: "2026-27", setBrand: "Hoops", cardNumber: "", serialRun: 50, serialNo: "50", parallelOptions: [], otherBrand: true },
    ],
  },
  offline: { kind: "none", offline: true },
  unpinned: { kind: "none", unpinned: true, read: { player: "Luka Doncic", year: "", set: "Topps Chrome", number: "280" } },
  comp: { kind: "ready", matches: [PREVIEW_SLAB], solds: PREVIEW_SOLDS },
  "comp-raw": { kind: "ready", matches: PREVIEW_RAW },
  "comp-era": { kind: "ready", matches: [PREVIEW_ERA] },
  "comp-none": {
    kind: "ready",
    matches: [{ ...PREVIEW_RAW[0], playerName: "Paul Skenes", sport: "Baseball", yearLabel: "2024", setBrand: "Topps Update", cardNumber: "US50" }],
    solds: PREVIEW_SOLDS_NONE,
  },
  "comp-estimate": { kind: "ready", matches: [PREVIEW_NEW_PRODUCT], solds: PREVIEW_SOLDS_ESTIMATE },
  "new-product": { kind: "ready", matches: [PREVIEW_NEW_PRODUCT], solds: PREVIEW_SOLDS_ESTIMATE },
  photos: { kind: "ready", matches: PREVIEW_WITH_PHOTOS, solds: PREVIEW_SOLDS_NONE },
  "sapphire-ask": { kind: "ready", matches: [PREVIEW_SAPPHIRE_ASK], solds: PREVIEW_SOLDS_NAMES_BLACK },
  sapphire: { kind: "ready", matches: [PREVIEW_SAPPHIRE], solds: PREVIEW_SOLDS_NAMES_BLACK },
  "comp-sapphire-ask": { kind: "ready", matches: [PREVIEW_SAPPHIRE_ASK], solds: PREVIEW_SOLDS_NAMES_BLACK },
  "comp-looking": { kind: "ready", matches: [PREVIEW_SLAB], solds: PREVIEW_SOLDS_LOOKING },
  "comp-limited": { kind: "ready", matches: [PREVIEW_SLAB], solds: PREVIEW_SOLDS_LIMITED },
};

const LABELS: Record<PreviewKind, string> = {
  slab: "Slab",
  raw: "Raw, parallel open",
  numbered: "Numbered",
  "card-value": "Your card, 16/99 with a value",
  "card-few": "Your card, 16/99, not enough sales",
  matching: "Matching",
  reading: "Reading, front and back",
  reveal: "Reveal, a slow read",
  "reveal-fast": "Reveal, a fast read",
  versions: "Pick your version, no serial read",
  ask: "Is it numbered, then its color",
  "ask-looking": "Is it numbered, prices still loading",
  "hit-shatter": "Hit: Crystal Shatter, a 1/1",
  "hit-storm": "Hit: Storm Strike, a patch auto",
  "hit-pixel": "Hit: Pixel Rebuild, a $100+ sale",
  "hit-first": "Hit: the first hit ever",
  "hit-late": "Hit: the sale comes in after the scan",
  "hit-none": "Not a hit: the normal reveal",
  none: "Miss, nothing read",
  "miss-read": "Miss, chips and Find your card",
  closest: "Only the player read: closest cards",
  "closest-number": "Card # open: his cards in that set",
  "closest-set": "Set open: one row per set that fits",
  guess: "Picture match not sure: guesses to tap",
  "pick-other-brand": "Pick your card: a Hoops row kept last",
  unpinned: "Conflicts with the back",
  offline: "Offline",
  comp: "Comp a slab",
  "comp-raw": "Comp a raw card",
  "comp-era": "Comp, Base from before parallels",
  "comp-none": "Comp, no sales",
  "comp-looking": "Comp, looking up",
  "comp-limited": "Comp, daily cap",
  "comp-estimate": "Comp, no sales yet, estimate",
  "new-product": "New product, no sales yet",
  photos: "Listing photos on the matches",
  "sapphire-ask": "Is this Sapphire? and a parallel the sales name",
  sapphire: "Sapphire from recent sales",
  "comp-sapphire-ask": "Comp, is this Sapphire?",
  "slab-looking": "Slab, looking up",
  "slab-version": "Slab, which version",
  "slab-grader": "Slab, which grader",
  "slab-grade": "Slab, which grade",
  "comp-slab-grader": "Comp, slab, which grader",
  "slab-version-unavailable": "Slab, version picked, read failed",
  "from-sales": "Parallel from sales",
  "comp-from-sales": "Comp, parallel from sales",
  "comp-run-only": "Comp, numbered, no color named",
  "comp-unnumbered": "Comp, unnumbered base",
  "comp-no-base": "Comp, no Base sales",
  "comp-rookie-code": "Comp, Rookie Code insert, version open",
  "comp-no-list": "Comp, no version list",
  unclean: "Sales too far apart",
  flip: "Flip it over",
  "comp-flip": "Comp, flip it over",
  hub: "Hub, no reader",
  "hub-comp": "Hub comp, no reader",
  door: "Add card door",
};

const noop = () => {};

/** "Find your card" on made-up rows: nothing is fetched. A search with "zzz" in it finds none. */
const PREVIEW_FOUND: ScanMatch[] = (
  [
    ["Luka Doncic", "2018-19", "Panini Prizm", "280", "Base"],
    ["Luka Doncic", "2018-19", "Panini Prizm", "280", "Silver"],
    ["Luka Doncic", "2018-19", "Panini Donruss Optic", "177", "Base"],
    ["Mario Lemieux", "1985-86", "Topps", "9", "Base"],
    ["Mario Lemieux", "1985-86", "O-Pee-Chee", "9", "Base"],
  ] as const
).map(([playerName, yearLabel, setBrand, cardNumber, parallel], index) =>
  matchFromCatalog({ id: `preview-${index}`, playerName, sport: playerName === "Mario Lemieux" ? "Hockey" : "Basketball", yearLabel, setBrand, cardNumber, parallel, isRookie: true }),
);
async function previewFind(query: string): Promise<ScanMatch[]> {
  if (/zzz/i.test(query)) return [];
  const first = query.trim().split(/\s+/)[0]?.toLowerCase() ?? "";
  const hits = PREVIEW_FOUND.filter((card) => card.playerName.toLowerCase().includes(first));
  return hits.length > 0 ? hits : PREVIEW_FOUND.slice(0, 3);
}

/** "reveal": what the sheet is handed over a slow read. Each field as the phone read it, then the match. */
const REVEAL_STEPS: ConfirmSheetState[] = [
  { kind: "matching", step: "label" },
  { kind: "matching", step: "label", read: { player: "Luka Doncic" } },
  { kind: "matching", step: "set", read: { player: "Luka Doncic", set: "2018-19 Panini Prizm" } },
  { kind: "matching", step: "sales", read: { player: "Luka Doncic", set: "2018-19 Panini Prizm", number: "#280" } },
  { kind: "ready", matches: [PREVIEW_SLAB], solds: PREVIEW_SOLDS },
];

/** The hub as the web sees it: no card reader in this build. */
const PREVIEW_HUB_DEPS = { scannerAvailable: async () => false };

/**
 * The confirm sheet over a made-up scan. "Yes, that's it" runs the real
 * handoff into Add card, so the whole path can be tried on a preview build.
 */
export function ScanSheetPreview({ kind }: { kind: PreviewKind }) {
  const router = useRouter();
  const [open, setOpen] = useState(true);
  // "Is this Sapphire?" tapped: the sheet shows the card as its Sapphire Edition.
  const [sapphire, setSapphire] = useState(false);
  // "reveal": a slow read played out. The phone's own fields arrive one by one, then the match.
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (kind !== "reveal") return;
    const timers = [700, 1500, 2300, 3600].map((ms, index) => window.setTimeout(() => setStep(index + 1), ms));
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [kind]);

  // Hit previews. "hit-first" plays as this phone's first hit ever; the others as a later one.
  // "hit-late": the scan lands as a normal card, then its $100+ sale arrives.
  const [armed, setArmed] = useState<PreviewKind | null>(null);
  const [lateSale, setLateSale] = useState(false);
  useEffect(() => {
    if (kind === "hit-first") resetFirstHit();
    else if (kind.startsWith("hit-")) markFirstHit();
    const timers = [window.setTimeout(() => setArmed(kind), 0)];
    if (kind === "hit-late") timers.push(window.setTimeout(() => setLateSale(true), 3200));
    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
      setLateSale(false);
    };
  }, [kind]);
  const hitState: ConfirmSheetState | null = kind === "hit-late" && lateSale ? { ...STATES["hit-pixel"] } : null;

  function confirm(match: ScanMatch, options: { save: boolean }) {
    const id = newScanId();
    saveScan(PREVIEW_PHOTO);
    saveScanMatch(scanHandoffFrom(match, id, { autoSave: options.save }));
    router.push(scanAddPath(id));
  }

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold tracking-tight">Scan preview</h1>
      <p className="text-sm text-zinc-500">Made-up scans, for review only.</p>
      <nav aria-label="Sheet states" className="flex flex-wrap gap-2">
        {(Object.keys(LABELS) as PreviewKind[]).map((item) => (
          <Link
            key={item}
            href={`/scan/preview?state=${item}`}
            aria-current={item === kind ? "page" : undefined}
            onClick={() => setOpen(true)}
            className="inline-flex min-h-11 items-center rounded-full border border-zinc-200 px-4 text-sm font-medium aria-[current=page]:border-violet-600 aria-[current=page]:text-violet-700 dark:border-white/10 dark:aria-[current=page]:text-[#A78BFA]"
          >
            {LABELS[item]}
          </Link>
        ))}
      </nav>
      {!open && !SCREENS.has(kind) ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="inline-flex min-h-11 items-center rounded-full bg-violet-600 px-5 text-sm font-semibold text-white"
        >
          Open the sheet
        </button>
      ) : null}
      {kind === "hub" || kind === "hub-comp" ? (
        <div className="rounded-3xl border border-zinc-200 p-4 dark:border-white/10">
          <ScanHub key={kind} deps={PREVIEW_HUB_DEPS} />
        </div>
      ) : null}
      {kind === "door" ? (
        <SearchDoor
          initialQuery=""
          recent={["Victor Wembanyama", "Caitlin Clark"]}
          owned={[]}
          insert={null}
          setBrand=""
          onQuery={noop}
          onPickPlayer={noop}
          onPickInsert={noop}
          onPickSet={noop}
          onPickCatalog={noop}
          onStepByStep={noop}
          scanHref="/scan"
        />
      ) : null}
      {open && !SCREENS.has(kind) && kind.startsWith("comp") ? (
        <CompSheet
          key={`${kind}-${sapphire}`}
          photo={PREVIEW_PHOTO}
          state={sapphire ? STATES.sapphire : STATES[kind as keyof typeof STATES]}
          onSapphire={() => setSapphire(true)}
          lookup={previewCompLookup}
          onAdd={confirm}
          onScanAnother={() => setOpen(false)}
          onSearch={() => router.push("/cards/new")}
          onClose={() => setOpen(false)}
        />
      ) : null}
      {open && !SCREENS.has(kind) && !kind.startsWith("comp") && (!kind.startsWith("hit-") || armed === kind) ? (
        <ConfirmSheet
          key={`${kind}-${sapphire}`}
          photo={PREVIEW_PHOTO}
          backPhoto={kind === "reading" ? PREVIEW_BACK_PHOTO : null}
          lookup={previewCompLookup}
          state={sapphire ? STATES.sapphire : kind === "reveal" ? REVEAL_STEPS[step] : (hitState ?? STATES[kind as keyof typeof STATES])}
          onSapphire={() => setSapphire(true)}
          onConfirm={confirm}
          onStepByStep={() => {
            saveScan(PREVIEW_PHOTO);
            router.push("/cards/new");
          }}
          onRetake={() => setOpen(false)}
          onPickClosest={noop}
          onNoneOfThese={noop}
          onFind={previewFind}
          onAddFound={(match) => confirm(match, { save: true })}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </div>
  );
}
