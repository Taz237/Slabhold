import { gradeLabel, maskCert, setWithInsert } from "./confirm";
import type { ScanMatch, ScanRead } from "./match";

/**
 * The scan reveal (components/scan/scan-reveal.tsx): the collector's own card spins from its back to
 * its front, then its details type in one line at a time, like a slab label being read. Nothing is
 * guessed: a field nothing read is left out, and an open parallel says so.
 */

export type RevealField = "player" | "year" | "set" | "number" | "parallel";

export const REVEAL_COPY = {
  /** A row on the list that read no player or set. */
  open: "Not sure yet",
  front: "Your card's front",
  noPhoto: "No photo",
  reading: "Reading your card",
  readingLabel: "Reading the label",
  checkingSet: "Checking the set",
  findingSales: "Finding recent sales",
  /** Read and priced: the card is on its way to its slot. */
  found: "Got it",
  pickTitle: "Pick your card",
  /** The price screen's title in the add flow. */
  yourCard: "Your card",
  /** Above the list: what to do. */
  pickBody: "Tap your card to see its price",
  likely: "Most likely",
  /** Under a long list of choices: the rest of the player's cards in that set. */
  showAllCards: (count: number) => `Show all ${count} cards`,
  /** A row whose version (plain, Refractor, a numbered color) is still to be picked. */
  parallelOpen: "Version not picked",
  pickAnother: "Not this one? Pick another",
} as const;

/** What the scan is doing right now. Set by the scan as it gets there, never by a clock. */
export type ScanStep = "label" | "set" | "sales";

/** The step in the sheet's title while the card is read. None yet: the card itself is being read. */
export function scanStepTitle(step: ScanStep | null | undefined): string {
  if (step === "label") return REVEAL_COPY.readingLabel;
  if (step === "set") return REVEAL_COPY.checkingSet;
  if (step === "sales") return REVEAL_COPY.findingSales;
  return REVEAL_COPY.reading;
}

/** One line of the reveal's label, typed in like a slab label being read. */
export type RevealLine = { field: RevealField | "cert" | "grade"; text: string };

const VERSION_OPEN = "Version not read yet";

/**
 * The lines the reveal types, in a slab label's order. A raw card: year, set, number, player, then
 * parallel. A slab: its cert first (the last 4 only), then player, year, set, number, grade and
 * parallel. A field nothing read is left out; an open parallel says so, never Base.
 */
export function revealLines(match: ScanMatch): RevealLine[] {
  const parallel = match.parallel
    ? [match.parallel, match.serialRun ? (match.serialNo ? `${match.serialNo}/${match.serialRun}` : `/${match.serialRun}`) : ""].filter(Boolean).join(" ")
    : VERSION_OPEN;
  const year: RevealLine | null = match.yearLabel ? { field: "year", text: match.yearLabel } : null;
  const setText = setWithInsert(match);
  const set: RevealLine | null = setText ? { field: "set", text: setText } : null;
  const number: RevealLine | null = match.cardNumber ? { field: "number", text: `#${match.cardNumber}` } : null;
  const player: RevealLine | null = match.playerName ? { field: "player", text: match.playerName } : null;
  const version: RevealLine = { field: "parallel", text: parallel };
  if (match.grade?.company) {
    const cert = maskCert(match.grade.certNumber ?? "");
    const grade = gradeLabel(match.grade);
    return [cert ? { field: "cert", text: `Cert ${cert}` } : null, player, year, set, number, grade ? { field: "grade", text: grade } : null, version].filter(
      (line): line is RevealLine => line !== null,
    );
  }
  return [year, set, number, player, version].filter((line): line is RevealLine => line !== null);
}

/**
 * What the phone's own read of the photos gave, before the card is matched: the reveal shows each
 * as soon as it is known. Only real reads: a field nothing read is left out.
 */
export type RevealRead = { player?: string; set?: string; number?: string };

/** One line under the reveal's card. Never more than these three: the card is the hero. */
export type RevealFieldLine = { field: "player" | "set" | "number"; text: string };

const fieldLines = (player: string, set: string, number: string): RevealFieldLine[] =>
  (
    [
      { field: "player", text: player.trim() },
      { field: "set", text: set.trim() },
      { field: "number", text: number.trim() },
    ] as RevealFieldLine[]
  ).filter((line) => line.text);

/** "#131 · 03/10": the card # and the serial, whichever were read. */
function numberLine(cardNumber: string, serial: { number: string; run: string | number } | null): string {
  const stamped = serial ? (serial.number ? `${serial.number}/${serial.run}` : `/${serial.run}`) : "";
  return [cardNumber ? `#${cardNumber}` : "", stamped].filter(Boolean).join(" · ");
}

/** The lines under the card while it is still being matched, from the phone's own read. */
export function revealFieldsFromRead(read: RevealRead | null | undefined): RevealFieldLine[] {
  return read ? fieldLines(read.player ?? "", read.set ?? "", read.number ?? "") : [];
}

/** The lines under the card once it is matched: the player, the year and set, then the # and the serial. */
export function revealFields(match: ScanMatch): RevealFieldLine[] {
  return fieldLines(
    match.playerName,
    [match.yearLabel, setWithInsert(match)].filter(Boolean).join(" "),
    numberLine(match.cardNumber, match.serialRun ? { number: match.serialNo, run: match.serialRun } : null),
  );
}

/** What the phone read off the photos, as the reveal's early lines. `player`: the name the read settled on. */
export function revealReadFromScan(read: ScanRead, player: string): RevealRead {
  const sides = read.kind === "raw" ? [read.front, read.back ?? null].filter((side) => side !== null) : [];
  const first = <T,>(pick: (side: (typeof sides)[number]) => T | null | undefined | ""): T | null => {
    for (const side of sides) {
      const value = pick(side);
      if (value) return value;
    }
    return null;
  };
  const yearLabel = read.kind === "slab" ? read.label.yearLabel : (first((side) => side.yearLabel) ?? "");
  const setName = read.kind === "slab" ? read.label.setName : (first((side) => side.setNames[0]) ?? first((side) => side.productText) ?? "");
  // A raw card prints its # on the back; a slab's label prints it.
  const cardNumber = read.kind === "slab" ? read.label.cardNumber : (read.back?.cardNumber || read.front.cardNumber);
  const serial = read.kind === "slab" ? read.label.serial : first((side) => side.serial);
  // A year alone names no set: the line waits for the set.
  const set = setName ? [yearLabel, setName].filter(Boolean).join(" ") : "";
  const number = numberLine(cardNumber, serial);
  return { ...(player ? { player } : {}), ...(set ? { set } : {}), ...(number ? { number } : {}) };
}

/**
 * The reveal's clock (components/scan/comp-sheet.tsx). The light crosses the card in SWEEP_MS and
 * loops with a short rest. A read that is already in still gets one snap, one sweep and the
 * landing: about 1.6s. A slow read keeps the sweep looping, then gets one last brighter pass.
 */
export const REVEAL_SWEEP_MS = 900;
export const REVEAL_FINAL_SWEEP_MS = 520;
export const REVEAL_LAND_MS = 650;
/** Reduced motion: no sweep and no turn. The lines show, then the card's sheet fades in. */
export const REVEAL_REDUCED_MS = 600;

/**
 * How long after the match is in before the card starts its landing. Inside the first sweep: the
 * rest of that sweep (it is the only one). After it: one last brighter pass.
 */
export function landingDelayMs(elapsedMs: number): { finalSweep: boolean; delayMs: number } {
  if (elapsedMs < REVEAL_SWEEP_MS) return { finalSweep: false, delayMs: Math.max(0, REVEAL_SWEEP_MS - elapsedMs) };
  return { finalSweep: true, delayMs: REVEAL_FINAL_SWEEP_MS };
}

/** Typing speed: a character this long, a line never longer than the cap, a beat between lines. */
const CHAR_MS = 18;
const LINE_CAP_MS = 380;
const LINE_GAP_MS = 90;
/** The card lands (back to front) before the first line types. */
export const LAND_MS = 700;

/** When each line starts typing and how long it takes, and when the whole label is done. */
export function typingPlan(lines: readonly RevealLine[]): { lines: { delayMs: number; durationMs: number; chars: number }[]; totalMs: number } {
  let at = LAND_MS;
  const planned = lines.map((line) => {
    const chars = [...line.text].length;
    const durationMs = Math.min(chars * CHAR_MS, LINE_CAP_MS);
    const item = { delayMs: at, durationMs, chars };
    at += durationMs + LINE_GAP_MS;
    return item;
  });
  return { lines: planned, totalMs: at };
}

/**
 * Sure enough to skip "Pick your card": only one card, or a top match whose player, year, set and
 * card # the card itself pinned. Anything less and the collector picks from the list.
 */
export function matchIsSure(matches: readonly ScanMatch[]): boolean {
  if (matches.length <= 1) return true;
  const sure = matches[0].sureness;
  return sure.player !== "unsure" && sure.year !== "unsure" && sure.set !== "unsure" && sure.number === "sure";
}
