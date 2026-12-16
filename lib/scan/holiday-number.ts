import { checklistPhrase } from "@/lib/cards/checklist-phrase";
import { checklistNumberKey, isBaseSection, sameChecklistProduct, type ChecklistProduct, type ChecklistSection } from "@/lib/cards/checklists";
import type { IndexedDirectoryPlayer } from "@/lib/players/types";
import type { NamedCard } from "./named-card";
import { nameKey } from "./player-lookup";
import { readRawCardText } from "./raw-text";

/**
 * Topps Holiday prints the paper card and the chrome card at the same digits:
 * H48 is the paper card, HC48 is the chrome card. They are different cards.
 * A read of one is kept only when the card shows which it is. This is only
 * that pair. HW, HE, RC and every other letter prefix is left alone.
 *
 * What the checklist says about serials is per year. 2024, 2025 and 2026 list
 * no serial on the paper base, so a stamped run cannot be that card. Earlier
 * years number some paper parallels, and a run listed for both cards settles
 * neither.
 */

export type HolidaySignals = {
  /** The set name, and any other product words read with it. */
  setText: string;
  /** Parallel names and colour words, from the picture match or the card. */
  parallels: readonly string[];
  /** The print run, such as 50 for /50. Null when none was read. */
  serialRun: number | null;
};

export type HolidayDecision =
  | { kind: "leave" }
  | { kind: "chrome"; cardNumber: string }
  | { kind: "base"; cardNumber: string }
  | { kind: "both"; base: string; chrome: string };

/** "Topps Holiday Chrome" is the Topps Holiday checklist. "Topps Chrome" is not. */
export function holidayProductName(setBrand: string): string | null {
  const phrase = checklistPhrase(setBrand);
  if (!/\bholiday\b/.test(phrase)) return null;
  return "Topps Holiday";
}

const CHROME_WORD = /\bchromes?\b/i;
const REFRACTOR_WORD = /\b(?:superfractors?|x[\s-]?fractors?|refractors?)\b/i;
const BASE_WORD = /^(?:base|paper)$/;
const NOISE = new Set(["set", "parallel", "card", "cards"]);
const REFRACTOR_TOKEN = /^(?:superfractor|xfractor|fractors?|refractors?)$/;
/** A colour or finish. "Variation" is not one: it doesn't say paper or chrome. */
const COLOR = new Set([
  "gold", "silver", "red", "blue", "green", "orange", "purple", "pink", "black", "aqua", "yellow", "bronze",
  "magenta", "fuchsia", "camo", "mojo", "shimmer", "holo", "atomic", "neon", "sepia", "ruby", "sapphire",
  "emerald", "copper", "white", "teal", "crimson", "navy", "grey", "gray",
]);

const tokensOf = (text: string) => text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

function listed(
  card: { playerName: string; sport: string; yearLabel: string; setBrand: string },
  number: string,
  checklists: readonly ChecklistProduct[],
): { number: string; sections: ChecklistSection[] } | null {
  const want = checklistNumberKey(number);
  const player = nameKey(card.playerName);
  if (!want || !player) return null;
  let printed = "";
  const sections: ChecklistSection[] = [];
  for (const product of checklists) {
    if (!sameChecklistProduct(product, card)) continue;
    if (card.sport && product.sport.toLowerCase() !== card.sport.toLowerCase()) continue;
    for (const section of product.sections) {
      for (const [listedNumber, name] of section.cards) {
        if (checklistNumberKey(listedNumber) !== want || nameKey(name) !== player) continue;
        // The paper section's own spelling, when the number is in more than one section.
        if (!printed || (isBaseSection(section.name) && !sections.some((item) => isBaseSection(item.name)))) printed = listedNumber;
        if (!sections.includes(section)) sections.push(section);
      }
    }
  }
  return printed ? { number: printed, sections } : null;
}

function runsOf(sections: readonly ChecklistSection[]): Set<number> {
  const runs = new Set<number>();
  for (const section of sections) {
    for (const [, run] of section.versions ?? []) {
      if (typeof run === "number" && run > 0) runs.add(run);
    }
  }
  return runs;
}

function sectionHasWord(sections: readonly ChecklistSection[], word: string): boolean {
  return sections.some((section) => (section.versions ?? []).some(([name]) => tokensOf(name).includes(word)));
}

/** H48 or HC48. Null for HW1, HE5, RC-3 and every other shape. */
function pairDigits(cardNumber: string): string | null {
  const match = /^H(C)?(\d+)$/i.exec(cardNumber.trim().replace(/[^a-z0-9]/gi, ""));
  return match ? match[2] : null;
}

/**
 * Which Holiday card a read is. `leave`: not this pair, or the checklist has
 * only one of the two numbers, so the read stands. `chrome` / `base`: the
 * card shows which. `both`: it doesn't, so the collector picks.
 */
export function decideHolidayNumber(
  card: Pick<NamedCard, "playerName" | "sport" | "yearLabel" | "setBrand" | "cardNumber"> & Partial<Pick<NamedCard, "setKnown">>,
  signals: HolidaySignals,
  checklists: readonly ChecklistProduct[],
): HolidayDecision {
  const product = holidayProductName(card.setBrand);
  const digits = pairDigits(card.cardNumber);
  if (!product || !digits || checklists.length === 0) return { kind: "leave" };
  const lookup = { playerName: card.playerName, sport: card.sport, yearLabel: card.yearLabel, setBrand: product };
  const base = listed(lookup, `H${digits}`, checklists);
  const chrome = listed(lookup, `HC${digits}`, checklists);
  if (!base || !chrome) return { kind: "leave" };

  const text = `${signals.setText} ${signals.parallels.join(" ")}`;
  const words = signals.parallels.flatMap(tokensOf);
  const chromeWord = CHROME_WORD.test(text);
  const refractor = REFRACTOR_WORD.test(text);
  const colors = words.filter((word) => COLOR.has(word));
  const unlistedColor = colors.some((word) => !sectionHasWord(base.sections, word));
  const listedColor = colors.some((word) => sectionHasWord(base.sections, word));
  const other = words.some(
    (word) =>
      word.length > 1 &&
      !COLOR.has(word) &&
      !BASE_WORD.test(word) &&
      !NOISE.has(word) &&
      !/^chromes?$/.test(word) &&
      !REFRACTOR_TOKEN.test(word) &&
      word !== "holiday" &&
      word !== "topps" &&
      word !== "baseball",
  );
  const serial = signals.serialRun != null && signals.serialRun > 0 ? signals.serialRun : null;
  const baseRuns = runsOf(base.sections);
  const chromeRuns = runsOf(chrome.sections);
  // No serial on the paper card this year: a stamped run cannot be that card.
  const serialIsChrome = serial != null && ((baseRuns.size === 0 && chrome.sections.length > 0) || (chromeRuns.has(serial) && !baseRuns.has(serial)));
  const serialOnBoth = serial != null && baseRuns.has(serial) && chromeRuns.has(serial);
  const serialOnlyBase = serial != null && baseRuns.has(serial) && !chromeRuns.has(serial);
  const serialUnclear = serial != null && !serialIsChrome && !serialOnBoth && !serialOnlyBase;
  const strong = chromeWord || refractor || unlistedColor || serialIsChrome;
  const mixed = other || listedColor || serialOnBoth || serialUnclear || (serialOnlyBase && strong);
  if (strong && !mixed) return { kind: "chrome", cardNumber: chrome.number };
  if (mixed || (strong && serialOnlyBase)) return { kind: "both", base: base.number, chrome: chrome.number };
  if (serialOnlyBase) return { kind: "base", cardNumber: base.number };
  return { kind: "leave" };
}

/** Signals from a told card plus the words on the photo, when the caller has them. */
export function holidaySignalsFor(
  card: { setBrand: string },
  hints: readonly string[],
  lines: readonly string[],
  directory: readonly IndexedDirectoryPlayer[],
): HolidaySignals {
  const read = lines.length > 0 ? readRawCardText([...lines], directory, { side: "front" }) : null;
  const run = read?.serial ? Number(read.serial.run) : null;
  return {
    setText: [card.setBrand, ...lines, read?.productText ?? "", ...(read?.setNames ?? []), ...(read?.printedSets ?? [])].join(" "),
    parallels: [...hints, ...(read?.parallelWords ?? [])],
    serialRun: run != null && Number.isInteger(run) && run > 0 ? run : null,
  };
}
