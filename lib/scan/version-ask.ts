import { parallelMatchKey } from "@/lib/cards/parallels";
import type { VersionRow } from "./version-list";

/**
 * "Pick your version" as small questions instead of one long list: is it numbered, what color is
 * it, then a few big chips. Every answer only narrows the set's own list. It never picks, so open
 * still beats wrong: the version is locked by the collector's own tap on its name.
 */

export const ASK_COPY = {
  numbered: "Is it numbered?",
  numberedTo: "What is it numbered to?",
  numberHelp: "Look for a number like 12/99, front or back",
  notNumbered: "Not numbered",
  anotherNumber: "Another number",
  color: "What color is it?",
  colorHelp: "Go by the border or the shine",
  notSure: "Not sure",
  /** Not "None of these": the sheet already says that for the card itself. */
  notHere: "Mine isn't here",
  back: "Back to the questions",
  change: "Change version",
  /** The card's number isn't on the set's list: said, never matched to the closest one. */
  notListed: "Not on our list yet",
  numberNotListed: "We don't have a version with that number for this set yet. You can add it now and name the version later.",
} as const;

/** This few versions left and they are simply shown: no more questions. */
export const ASK_CHIPS_MAX = 6;
/** Chips shown before "Show more", when nothing narrowed the list that far. */
export const ASK_CHIPS_SHOWN = 8;

export const ASK_COLORS = ["silver", "red", "orange", "gold", "green", "aqua", "blue", "purple", "pink", "black", "white", "brown", "multi"] as const;
export type AskColor = (typeof ASK_COLORS)[number];

export const COLOR_LABEL: Record<AskColor, string> = {
  silver: "Silver / Holo",
  red: "Red",
  orange: "Orange",
  gold: "Gold or yellow",
  green: "Green",
  aqua: "Aqua or teal",
  blue: "Blue",
  purple: "Purple",
  pink: "Pink",
  black: "Black",
  white: "White",
  brown: "Bronze or brown",
  multi: "Many colors",
};

/** What the collector said so far. Left out: not asked yet. */
export type AskAnswers = {
  /** A print run, "none" (not numbered), "other" (a number our list doesn't have) or "unsure". */
  run?: number | "none" | "other" | "unsure";
  color?: AskColor | "unsure";
};

/** Every color a name can be seen as: Blue and Gold is found from either one. */
const NAME_COLORS: readonly [RegExp, AskColor][] = [
  [/\b(red|ruby|crimson|maroon|cherry|scarlet)\b/, "red"],
  [/\borange\b/, "orange"],
  [/\b(gold|golden|yellow|citrine)\b/, "gold"],
  [/\b(green|lime|emerald)\b/, "green"],
  [/\b(aqua|teal|turquoise|cyan)\b/, "aqua"],
  [/\b(blue|navy|sky|sapphire|teal|aqua|cyan)\b/, "blue"],
  [/\b(purple|violet|plum|amethyst)\b/, "purple"],
  [/\b(pink|magenta|fuchsia|rose)\b/, "pink"],
  [/\b(black|onyx)\b/, "black"],
  [/\bwhite\b/, "white"],
  [/\b(bronze|copper|sepia|brown|wood)\b/, "brown"],
  [/\b(silver|platinum)\b/, "silver"],
  [/\b(rainbow|tie[- ]?dye|tri[- ]color|multi|disco|camo|nebula|kaleidoscope|stained glass|genesis|peacock|fusion)\b/, "multi"],
];

/**
 * The colors a version sits under. A finish with no color word (Hyper, Mojo, Refractor) is silver
 * or shiny; a pattern like Tie-Dye has no one color, so it is under both that and "Many colors".
 * "Padparadscha sapphire" is orange, not blue. Base has none: it is offered by name.
 */
export function colorsOf(name: string): AskColor[] {
  const text = name.toLowerCase();
  if (text.trim() === "base") return [];
  if (/\bpadparadscha\b/.test(text)) return ["orange", "pink"];
  const found = [...new Set(NAME_COLORS.filter(([pattern]) => pattern.test(text)).map(([, color]) => color))];
  if (found.length === 0) return ["silver"];
  if (found.length === 1 && found[0] === "multi") return ["silver", "multi"];
  // Three colors or more in one name (Red White and Blue) is also "Many colors".
  const plain = found.filter((color) => color !== "multi" && color !== "silver");
  return plain.length >= 3 && !found.includes("multi") ? [...found, "multi"] : found;
}

/** The versions the answers leave. A version whose print run changes card by card fits any number, and never "Not numbered". */
export function rowsLeft(rows: readonly VersionRow[], answers: AskAnswers): VersionRow[] {
  const { run, color } = answers;
  return rows.filter((row) => {
    if (run === "none" && (row.serialRun != null || row.runVaries)) return false;
    if (run === "other" && !row.runVaries) return false;
    if (typeof run === "number" && row.serialRun !== run && !row.runVaries) return false;
    return !color || color === "unsure" || colorsOf(row.name).includes(color);
  });
}

export type ColorChoice = { kind: "color"; color: AskColor; count: number } | { kind: "version"; row: VersionRow };

export type AskStep =
  /** `base`: the plain, unnumbered Base, one tap right here. Null when this card can't be one. */
  | { kind: "number"; runs: number[]; canBePlain: boolean; base: VersionRow | null }
  | { kind: "color"; choices: ColorChoice[] }
  | { kind: "chips"; rows: VersionRow[] }
  /** The collector's number isn't on our list. */
  | { kind: "unlisted" };

/** Print-run buttons shown at once. Two rows of four on a phone. */
export const ASK_RUNS_SHOWN = 8;

/** The buttons: the runs most of the set's versions carry, biggest first. The rest are typed. */
export function quickRuns(rows: readonly VersionRow[]): number[] {
  const runs = runsOf(rows);
  if (runs.length <= ASK_RUNS_SHOWN) return runs;
  const count = (run: number) => rows.filter((row) => row.serialRun === run).length;
  return [...runs].sort((a, b) => count(b) - count(a) || b - a).slice(0, ASK_RUNS_SHOWN).sort((a, b) => b - a);
}

/** A typed number: "99", "/99" and "12/99" are all 99. Null when there is no number in it. */
export function typedRun(text: string): number | null {
  const found = /(\d{1,5})\s*$/.exec(text.trim());
  const run = found ? Number(found[1]) : 0;
  return run > 0 ? run : null;
}

/** A typed run as an answer: one on the list, or "other" when no version of ours has it. */
export function runAnswer(rows: readonly VersionRow[], run: number): number | "other" {
  return rows.some((row) => row.serialRun === run) ? run : "other";
}

/** The distinct print runs, biggest first, so a 1/1 is last. */
function runsOf(rows: readonly VersionRow[]): number[] {
  return [...new Set(rows.flatMap((row) => (row.serialRun != null ? [row.serialRun] : [])))].sort((a, b) => b - a);
}

/**
 * The color question's choices, always in the same order so nothing moves under a thumb. Base comes
 * first, by name. A color with one version is that version, named: a tap locks it, and nobody is told "Blue" for a Blue Ice.
 */
function colorChoices(rows: readonly VersionRow[]): ColorChoice[] {
  const out: ColorChoice[] = rows.filter((row) => colorsOf(row.name).length === 0).map((row) => ({ kind: "version", row }));
  const named = new Set<string>();
  for (const color of ASK_COLORS) {
    const fits = rows.filter((row) => colorsOf(row.name).includes(color));
    if (fits.length > 1) out.push({ kind: "color", color, count: fits.length });
    else if (fits.length === 1 && !named.has(fits[0].name)) {
      named.add(fits[0].name);
      out.push({ kind: "version", row: fits[0] });
    }
  }
  return out;
}

/** What to ask next. A question that can't narrow the list is never asked. */
export function askStep(rows: readonly VersionRow[], answers: AskAnswers): AskStep {
  const left = rowsLeft(rows, answers);
  if (answers.run === "other" && left.length === 0) return { kind: "unlisted" };
  // Counted on our own list: a version only the sales name joins the chips, and never turns them back into a question.
  if (left.filter((row) => !row.fromSales).length <= ASK_CHIPS_MAX) return { kind: "chips", rows: left };
  if (answers.run === undefined) {
    const runs = runsOf(left);
    const canBePlain = left.some((row) => row.serialRun == null && !row.runVaries);
    // One print run for all of them, or none on the list at all: the number says nothing.
    if (runs.length > 1 || (runs.length === 1 && canBePlain)) {
      const base = left.find((row) => row.name.trim().toLowerCase() === "base" && row.serialRun == null && !row.runVaries && !row.fromSales) ?? null;
      return { kind: "number", runs, canBePlain, base };
    }
  }
  if (answers.color === undefined) {
    const choices = colorChoices(left);
    if (choices.length > 1) return { kind: "color", choices };
  }
  return { kind: "chips", rows: left };
}

/** One answer taken back, and every answer after it: a color was picked from what the number left. */
export function backTo(answers: AskAnswers, question: "run" | "color"): AskAnswers {
  return question === "run" ? {} : { run: answers.run };
}

/** The photo check's or the sales' version fits what the collector already said. */
export function fitsAnswers(rows: readonly VersionRow[], answers: AskAnswers, name: string): boolean {
  const wanted = parallelMatchKey(name) || name.trim().toLowerCase();
  return rowsLeft(rows, answers).some((row) => (parallelMatchKey(row.name) || row.name.trim().toLowerCase()) === wanted);
}
