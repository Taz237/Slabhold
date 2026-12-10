import type { CatalogCard } from "@/lib/card-catalog";
import { readSaysReprint } from "./reprint";
import type { ScanMatch, ScanRead } from "./match";

/**
 * A scan that couldn't be sure still ends with a card added. The sheet shows what the scan did
 * read (player, year, set, card #) as chips the collector can fix, and a "Find your card" search
 * already filled in with those words. One tap on a result adds that card. Pure: the sheet
 * (components/scan/miss-finder.tsx) draws it and the hub wires the search and the add.
 *
 * Open beats wrong: the chips only fill a search box. Nothing here answers a scan by itself.
 */

export type MissRead = { player: string; year: string; set: string; number: string };

export const EMPTY_MISS_READ: MissRead = { player: "", year: "", set: "", number: "" };

/** The chips, in the order a card is said aloud. */
export const MISS_FIELDS = [
  { field: "player", label: "Player" },
  { field: "year", label: "Year" },
  { field: "set", label: "Set" },
  { field: "number", label: "Card #" },
] as const satisfies readonly { field: keyof MissRead; label: string }[];

export const MISS_COPY = {
  /** Nothing was read at all: one calm line and two ways on. */
  noReadTitle: "No read this time",
  noRead: "Couldn't read this one. Try better light, or search it.",
  scanAgain: "Scan again",
  search: "Search",
  /** The sheet's small title over the chips and the search. */
  unsureTitle: "Not sure on this one",
  finderTitle: "Find your card",
  readLabel: "What we read",
  readHint: "Tap a word to fix it",
  searchPlaceholder: "Player, year, set, card number",
  results: "Cards that match",
  tapToAdd: "Tap your card to add it",
  add: "Add",
  /** Under the suggestions, when the player's cards are offered first. */
  notThere: "Not there? Find your card",
  noResults: "No card matched those words. Change one, or add it step by step.",
  searchDown: "Search isn't answering right now. Add it step by step instead.",
  typeMore: "Type a player, a set or a card number",
} as const;

const clean = (value: string | null | undefined, limit: number) => (value ?? "").replace(/\s+/g, " ").trim().slice(0, limit);

/** What the phone read off the card, field by field. `player`: the name the read settled on ("" for none). */
export function missReadFromScan(read: ScanRead, player: string): MissRead {
  // A reprint prints the original's year, set and card #: the search never starts from them.
  if (readSaysReprint(read)) return { player: clean(player, 80), year: "", set: "", number: "" };
  if (read.kind === "slab") {
    return {
      player: clean(player, 80),
      year: clean(read.label.yearLabel, 12),
      set: clean(read.label.setName || read.label.setText, 80),
      number: clean(read.label.cardNumber || read.back?.cardNumber, 20),
    };
  }
  const sides = [read.front, read.back ?? null].filter((side) => side !== null);
  const first = (pick: (side: (typeof sides)[number]) => string | undefined) => sides.map(pick).find(Boolean) ?? "";
  return {
    player: clean(player, 80),
    year: clean(first((side) => side.yearLabel), 12),
    set: clean(first((side) => side.setNames[0]) || first((side) => side.productText), 80),
    // A raw card prints its # on the back.
    number: clean(read.back?.cardNumber || read.front.cardNumber, 20),
  };
}

/** The card the sheet showed, as chips: the collector left it for a search. */
export function missReadFromMatch(match: Pick<ScanMatch, "playerName" | "yearLabel" | "setBrand" | "cardNumber">): MissRead {
  return { player: clean(match.playerName, 80), year: clean(match.yearLabel, 12), set: clean(match.setBrand, 80), number: clean(match.cardNumber, 20) };
}

/** A read from anywhere (a preview, a test, a stored state), field by field. */
export function missReadOf(value: Partial<MissRead> | null | undefined): MissRead {
  return { player: clean(value?.player, 80), year: clean(value?.year, 12), set: clean(value?.set, 80), number: clean(value?.number, 20) };
}

/** The scan read at least one of the four. */
export function hasMissRead(read: MissRead | null | undefined): boolean {
  return Boolean(read && (read.player || read.year || read.set || read.number));
}

/** The search box's words for a read: "Mario Lemieux 1985-86 Topps #9". "" when nothing was read. */
export function missSearchWords(read: MissRead): string {
  const number = read.number.replace(/^#/, "").trim();
  return [read.player, read.year, read.set, number ? `#${number}` : ""].map((part) => part.trim()).filter(Boolean).join(" ");
}

/** Shortest search worth sending. */
export const MISS_SEARCH_MIN = 2;
/** Most results shown: a longer list is a sign to fix a word, not to scroll. */
export const MISS_RESULTS_MAX = 8;

/**
 * A catalog card as a row to add. The collector tapped this exact row, so its year, set, card #
 * and version are theirs to name: nothing is guessed, and a row never shows without its version.
 */
export function matchFromCatalog(card: CatalogCard): ScanMatch {
  const parallel = card.parallel.trim();
  return {
    catalogId: card.id,
    playerName: card.playerName,
    sport: card.sport,
    yearLabel: card.yearLabel,
    setBrand: card.setBrand,
    cardNumber: card.cardNumber,
    parallel,
    serialRun: null,
    serialNo: "",
    isRookie: card.isRookie === true,
    isAuto: false,
    grade: null,
    score: 0,
    sureness: { player: "sure", year: "sure", set: "sure", number: "sure", parallel: parallel ? "sure" : "unsure" },
    parallelOptions: parallel ? [{ name: parallel, serialRun: null }] : [],
  };
}

/** How a scan that missed still ended with the card added. */
export type MissFinishPath =
  /** The card the scan itself showed, added as it was (its open fields filled in on the way). */
  | "scan"
  /** A card picked from the suggestions. */
  | "suggestion"
  /** A card found with "Find your card". */
  | "search"
  /** A card typed in with "Add it step by step", once it saved. */
  | "typed";

export const MISS_FINISH_PATHS: readonly MissFinishPath[] = ["scan", "suggestion", "search", "typed"];

/** A miss the collector left to type the card in: why it missed, held until that card saves. Text only. */
export type PendingTypedFinish = { reason: string; kind: "card" | "slab" | "unknown"; at: number };
/** A held miss older than this is dropped: a card typed in later is not that scan's card. */
export const TYPED_FINISH_MAX_AGE_MS = 10 * 60 * 1000;

/** The held miss, if it is one and still fresh. */
export function pendingTypedFinishFrom(raw: string | null, now: number): PendingTypedFinish | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<PendingTypedFinish> | null;
    if (!value || typeof value.reason !== "string" || typeof value.at !== "number") return null;
    if (!(now - value.at >= 0 && now - value.at <= TYPED_FINISH_MAX_AGE_MS)) return null;
    return { reason: value.reason, kind: value.kind === "card" || value.kind === "slab" ? value.kind : "unknown", at: value.at };
  } catch {
    return null;
  }
}
