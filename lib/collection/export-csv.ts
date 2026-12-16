import { parseGrade } from "@/lib/card-options";
import { isRawGradingCompany } from "@/lib/cards/grading-company";
import { isSold } from "@/lib/format";
import type { SportsCard } from "@/lib/types";
import { shownCardValue } from "@/lib/value/format";
import type { CardValueResult } from "@/lib/value/types";

/** Column order for a collector's spreadsheet. One header row, then one row per card. */
export const COLLECTION_EXPORT_HEADER =
  "player,year,set,card number,parallel,serial,grader,grade,cert,date added,last value shown";

export const EMPTY_COLLECTION_EXPORT = "No cards to export yet";

export type CollectionExportFile = {
  filename: string;
  /** UTF-8 text, with a BOM so a spreadsheet opens the names as written. */
  text: string;
};

/** `slabhold-collection-YYYY-MM-DD.csv`, from the collector's local date. */
export function collectionExportFilename(now: Date): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `slabhold-collection-${year}-${month}-${day}.csv`;
}

/**
 * The dollar amount the collection shows for this card.
 * A sold card uses the price it sold for. A held card uses the trusted median.
 * Blank when nothing has been shown.
 */
export function lastShownAmount(
  card: SportsCard,
  value: CardValueResult | null | undefined,
): number | null {
  if (isSold(card) && card.sellPrice != null && Number.isFinite(card.sellPrice) && card.sellPrice > 0) {
    return card.sellPrice;
  }
  const shown = shownCardValue(card, value);
  if (shown == null || !Number.isFinite(shown) || shown <= 0) return null;
  return shown;
}

/** RFC 4180: quote a field that contains a comma, a quote, or a newline. */
export function csvField(value: string): string {
  if (/[",\r\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

/** Excel and Sheets treat a cell starting with one of these as a formula. */
const FORMULA_START = /^[=+\-@\t\r]/;

/**
 * Quote a text cell, then prefix one that could run as a formula.
 * The apostrophe is outside the quotes, so the price column is never passed here.
 */
export function csvTextField(value: string): string {
  const quoted = csvField(value);
  if (FORMULA_START.test(value)) return `'${quoted}`;
  return quoted;
}

/** Trim spaces. A leading tab or carriage return stays, so it can be prefixed. */
function trimSpaces(value: string): string {
  return value.replace(/^[ \u00a0]+|[ \u00a0]+$/g, "");
}

function yearCell(card: SportsCard): string {
  const label = trimSpaces(card.yearLabel);
  if (label) return label;
  if (card.year > 0) return String(card.year);
  return "";
}

function numberCell(card: SportsCard): string {
  if (card.noNumber) return "";
  const number = trimSpaces(card.cardNumber);
  if (!number || number === "—") return "";
  return number;
}

function serialCell(card: SportsCard): string {
  const run = card.serialRun != null && card.serialRun > 0 ? card.serialRun : null;
  const copy = card.serialNo != null && card.serialNo > 0 ? card.serialNo : null;
  if (copy != null && run != null) return `${copy}/${run}`;
  if (run != null) return `/${run}`;
  if (copy != null) return String(copy);
  return "";
}

/** A raw card has no grader and no grade. A slab splits "PSA 10" into the two columns. */
function gradeCells(card: SportsCard): { grader: string; grade: string } {
  const text = card.grade.trim();
  const parsed = parseGrade(text);
  const rawCompany = !parsed.company || isRawGradingCompany(parsed.company);
  if (card.conditionType !== "graded" && rawCompany) return { grader: "", grade: "" };
  const grader = rawCompany ? "" : parsed.company;
  const qualifier = card.gradeQualifier.trim();
  let grade = parsed.number;
  if (qualifier && grade && !grade.toLowerCase().includes(qualifier.toLowerCase())) {
    grade = `${grade} ${qualifier}`;
  }
  if (!grader && !grade && text && !/raw|ungraded/i.test(text)) return { grader: "", grade: text };
  return { grader, grade };
}

function dateCell(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}/.test(iso)) return "";
  if (Number.isNaN(Date.parse(iso))) return "";
  return iso.slice(0, 10);
}

function amountCell(amount: number | null): string {
  if (amount == null || !Number.isFinite(amount) || amount <= 0) return "";
  return (Math.round(amount * 100) / 100).toFixed(2);
}

function rowCells(card: SportsCard, value: CardValueResult | null | undefined): string[] {
  const grade = gradeCells(card);
  const text = [
    trimSpaces(card.playerName),
    yearCell(card),
    trimSpaces(card.setBrand),
    numberCell(card),
    trimSpaces(card.parallel),
    serialCell(card),
    grade.grader,
    grade.grade,
    trimSpaces(card.certNumber),
    dateCell(card.createdAt),
  ].map(csvTextField);
  return [...text, amountCell(lastShownAmount(card, value))];
}

/**
 * The spreadsheet for these cards, or null when there are none.
 * Does not write a header-only file.
 */
export function buildCollectionCsv(
  rows: readonly { card: SportsCard; value: CardValueResult | null | undefined }[],
  now: Date,
): CollectionExportFile | null {
  if (rows.length === 0) return null;
  const lines = [COLLECTION_EXPORT_HEADER, ...rows.map(({ card, value }) => rowCells(card, value).join(","))];
  return {
    filename: collectionExportFilename(now),
    text: `\uFEFF${lines.join("\r\n")}\r\n`,
  };
}
