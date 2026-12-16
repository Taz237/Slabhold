import { photoMemoryWireFrom, type PhotoMemoryWire } from "./photo-memory/wire";
import { isPhotoHash } from "./photo-hash";

/**
 * The picture match: what the server says a front photo is, and what the scan does with it. Pure.
 *
 *   - A confident answer (or a card collectors already confirmed for this photo) is the card.
 *   - A less sure answer, or one that came with other guesses, is a short list to tap.
 *   - No answer: the scan reads the card's text exactly as it did before.
 *
 * The answer only ever names the player, year, set and card #. The exact parallel is still ours
 * to decide (the checklist and the printed serial number); a parallel named here is a hint.
 */

export type PictureConfidence = "High" | "Medium" | "Low";

/** A card as the picture match names it, before our own set names and seasons are applied (named-card.ts). */
export type PictureCard = {
  playerName: string;
  /** "2019" or "2019-20", as given. */
  year: string;
  /** The product ("Prizm", "Topps Chrome"), with no sport word. */
  setBrand: string;
  /** The maker ("Panini"), when it was given apart from the product. */
  maker?: string;
  /** The sport the product's name gave ("Prizm Basketball"). */
  sport?: string;
  cardNumber: string;
};

/** A slab's label as the picture match read it. The cert is private: never put it in a URL. */
export type PictureGrade = { company: string; grade: string; cert: string };

export type PictureAnswer =
  | {
      source: "cardsight";
      confidence: PictureConfidence;
      /** Null when no exact card was named (a set alone, or a slab whose card wasn't told). */
      card: PictureCard | null;
      /** Other cards it could be, best first. */
      alternates: PictureCard[];
      /** Parallels it suggests, best first. Hints only. */
      parallelHints: string[];
      grade: PictureGrade | null;
    }
  /** A card collectors already confirmed for a photo like this one. */
  | { source: "memory"; card: PictureCard }
  | { source: "none" };

/** The most guesses the pick list shows. */
export const PICK_LIST_MAX = 5;

export type PicturePlan =
  | { kind: "use"; card: PictureCard; source: "cardsight" | "memory" }
  | { kind: "pick"; cards: PictureCard[] }
  | { kind: "ocr" };

/** A card names a player, a year and a set. The card # may still be open. */
const named = (card: PictureCard | null | undefined): card is PictureCard => Boolean(card && card.playerName.trim() && card.year.trim() && card.setBrand.trim());

const sameCard = (left: PictureCard, right: PictureCard) =>
  [left.playerName, left.year, left.setBrand, left.cardNumber].join("|").toLowerCase() === [right.playerName, right.year, right.setBrand, right.cardNumber].join("|").toLowerCase();

/**
 * What the scan does with an answer. High with nothing beside it and a card # is the card. Medium,
 * Low, or any other guesses: a list to tap, never a pick of ours. Nothing usable: the text reader.
 */
export function picturePlan(answer: PictureAnswer | null | undefined): PicturePlan {
  if (!answer || answer.source === "none") return { kind: "ocr" };
  if (answer.source === "memory") return named(answer.card) ? { kind: "use", card: answer.card, source: "memory" } : { kind: "ocr" };
  const cards: PictureCard[] = [];
  for (const card of [answer.card, ...answer.alternates]) {
    if (named(card) && !cards.some((seen) => sameCard(seen, card))) cards.push(card);
  }
  if (cards.length === 0) return { kind: "ocr" };
  if (answer.confidence === "High" && cards.length === 1 && named(answer.card) && answer.card.cardNumber.trim()) return { kind: "use", card: answer.card, source: "cardsight" };
  return { kind: "pick", cards: cards.slice(0, PICK_LIST_MAX) };
}

const FIELD = 80;

function text(value: unknown, limit = FIELD): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, limit) : "";
}

/** A card from a request or a response body, checked field by field. Null without a player, a year and a set. */
export function pictureCardFrom(value: unknown): PictureCard | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const card: PictureCard = { playerName: text(row.playerName), year: text(row.year, 12), setBrand: text(row.setBrand), cardNumber: text(row.cardNumber, 20).replace(/^#/, "") };
  const maker = text(row.maker, 40);
  const sport = text(row.sport, 24);
  if (maker) card.maker = maker;
  if (sport) card.sport = sport;
  return named(card) ? card : null;
}

/** A slab's grade from a body. Null with no grader. */
export function pictureGradeFrom(value: unknown): PictureGrade | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const company = text(row.company, 24).toUpperCase();
  if (!company) return null;
  return { company, grade: text(row.grade, 12), cert: text(row.cert, 24).replace(/[^0-9A-Za-z-]/g, "") };
}

const CONFIDENCES: readonly string[] = ["High", "Medium", "Low"];

export function isPictureConfidence(value: unknown): value is PictureConfidence {
  return typeof value === "string" && CONFIDENCES.includes(value);
}

/** The server's answer as the phone reads it. Anything unusable is "none": the text reader runs. */
export function pictureAnswerFrom(body: unknown): PictureAnswer {
  if (!body || typeof body !== "object") return { source: "none" };
  const row = body as Record<string, unknown>;
  if (row.source === "memory") {
    const card = pictureCardFrom(row.card);
    return card ? { source: "memory", card } : { source: "none" };
  }
  if (row.source !== "cardsight" || !isPictureConfidence(row.confidence)) return { source: "none" };
  return {
    source: "cardsight",
    confidence: row.confidence,
    card: pictureCardFrom(row.card),
    alternates: (Array.isArray(row.alternates) ? row.alternates : []).map(pictureCardFrom).filter((card): card is PictureCard => card !== null).slice(0, PICK_LIST_MAX),
    parallelHints: (Array.isArray(row.parallelHints) ? row.parallelHints : []).map((hint) => text(hint)).filter(Boolean).slice(0, PICK_LIST_MAX),
    grade: pictureGradeFrom(row.grade),
  };
}

/** Where the card a collector confirmed came from. */
export type FeedbackSource = "cardsight" | "memory" | "ocr" | "pick_list";

const SOURCES: readonly string[] = ["cardsight", "memory", "ocr", "pick_list"];

/** One confirmed scan, as the phone sends it and the server stores it. Our own final answer only. */
export type ScanFeedback = {
  hash: string;
  playerName: string;
  sport: string;
  yearLabel: string;
  setBrand: string;
  cardNumber: string;
  parallel: string;
  gradeCompany: string;
  grade: string;
  source: FeedbackSource;
  wasCorrected: boolean;
  confidence: PictureConfidence | null;
  /** Corners and colors for a later photo of this card. Absent when the phone could not build them. */
  memory?: PhotoMemoryWire;
};

/** A confirmed scan from a request body. Null without a photo hash, a player, a year and a set. */
export function scanFeedbackFrom(body: unknown): ScanFeedback | null {
  if (!body || typeof body !== "object") return null;
  const row = body as Record<string, unknown>;
  const feedback: ScanFeedback = {
    hash: isPhotoHash(row.hash) ? row.hash : "",
    playerName: text(row.playerName),
    sport: text(row.sport, 24),
    yearLabel: text(row.yearLabel, 12),
    setBrand: text(row.setBrand),
    cardNumber: text(row.cardNumber, 20),
    parallel: text(row.parallel),
    gradeCompany: text(row.gradeCompany, 24),
    grade: text(row.grade, 12),
    source: typeof row.source === "string" && SOURCES.includes(row.source) ? (row.source as FeedbackSource) : "ocr",
    wasCorrected: row.wasCorrected === true,
    confidence: isPictureConfidence(row.confidence) ? row.confidence : null,
  };
  if (!feedback.hash || !feedback.playerName || !/^\d{4}(-\d{2})?$/.test(feedback.yearLabel) || !feedback.setBrand) return null;
  const memory = photoMemoryWireFrom(row.memory);
  if (memory) feedback.memory = memory;
  return feedback;
}
