import { PICK_LIST_MAX, isPictureConfidence, type PictureAnswer, type PictureCard, type PictureGrade } from "./picture";

/**
 * CardSight's identify answer, mapped to ours. Pure, and used on the server only: the browser
 * never sees CardSight's own response, and nothing here is stored. We keep the card it names
 * (player, year, set, card #), how sure it is, its other guesses, its parallel suggestions (hints
 * only) and a slab's grader, grade and cert. Everything else is dropped.
 *
 * Their response (POST /v1/identify/card): `detections[]`, each with `confidence`
 * (High, Medium, Low), `card` (name, number, year, manufacturer, releaseName, and on a less sure
 * answer `suggestions[]`; `parallelSuggestions[]` when it sees a parallel) and, for a slab,
 * `grading` (company.name, grade.value, certNumber, with a confidence of its own).
 */

const SPORT_WORD = /\b(baseball|basketball|football|hockey|soccer)\b/i;
/** Sports cards only: an answer from a trading card game is no answer. */
const NOT_SPORTS = /pok[eé]mon|magic:? the gathering|yu-?gi-?oh|lorcana|digimon|one piece|dragon ball|\btcg\b/i;

function text(value: unknown, limit = 80): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, limit) : typeof value === "number" && Number.isFinite(value) ? String(value) : "";
}

const titleCase = (word: string) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();

/** One of their card records as ours. Null without a player, a year and a product. */
function cardFrom(value: unknown): PictureCard | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const playerName = text(row.name);
  const year = text(row.year, 12);
  const release = text(row.releaseName);
  const maker = text(row.manufacturer, 40);
  if (!playerName || !year || !release) return null;
  if (NOT_SPORTS.test(`${maker} ${release} ${text(row.setName)}`)) return null;
  const sport = SPORT_WORD.exec(release)?.[1] ?? "";
  // "Prizm Basketball" is the product Prizm: the sport is kept apart. A leading year is dropped too.
  const setBrand = release.replace(SPORT_WORD, " ").replace(/^\d{4}(-\d{2,4})?\s+/, "").replace(/\s+/g, " ").trim();
  if (!setBrand) return null;
  const card: PictureCard = { playerName, year, setBrand, cardNumber: text(row.number, 20).replace(/^#/, "") };
  if (maker) card.maker = maker;
  if (sport) card.sport = titleCase(sport);
  return card;
}

/** A real grade number: 1 to 10, or a half grade such as 8.5. */
const GRADE_NUMBER = /^(10|[1-9](\.5)?)$/;

/**
 * A slab's label. A read they call Low is dropped: our own label reader is the backup. A grade
 * that isn't a number (a word such as "Authentic") is left empty, so our label reader's grade and
 * Authentic read stand.
 */
function gradeFrom(value: unknown): PictureGrade | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  if (row.confidence === "Low") return null;
  const company = text((row.company as Record<string, unknown> | undefined)?.name, 24).toUpperCase();
  if (!company) return null;
  const grade = text((row.grade as Record<string, unknown> | undefined)?.value, 12);
  return {
    company,
    grade: GRADE_NUMBER.test(grade) ? grade : "",
    cert: text(row.certNumber, 24).replace(/[^0-9A-Za-z-]/g, ""),
  };
}

/** The card held up to the camera: the one closest to it when they say which, else the first. */
function frontDetection(detections: unknown[]): Record<string, unknown> | null {
  const rows = detections.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object");
  if (rows.length === 0) return null;
  const placed = rows.filter((row) => typeof row.zIndex === "number");
  return placed.length > 0 ? placed.reduce((best, row) => ((row.zIndex as number) > (best.zIndex as number) ? row : best)) : rows[0];
}

/** Their answer as ours. "none" for no card found, an answer we can't read, or anything that isn't a sports card. */
export function pictureAnswerFromCardSight(body: unknown): PictureAnswer {
  if (!body || typeof body !== "object") return { source: "none" };
  const response = body as Record<string, unknown>;
  if (response.success === false || !Array.isArray(response.detections)) return { source: "none" };
  const detection = frontDetection(response.detections);
  if (!detection || !isPictureConfidence(detection.confidence)) return { source: "none" };
  const record = detection.card && typeof detection.card === "object" ? (detection.card as Record<string, unknown>) : {};
  const card = cardFrom(record);
  const alternates = (Array.isArray(record.suggestions) ? record.suggestions : []).map(cardFrom).filter((item): item is PictureCard => item !== null).slice(0, PICK_LIST_MAX);
  const parallelHints = (Array.isArray(record.parallelSuggestions) ? record.parallelSuggestions : [])
    .map((item) => text((item as Record<string, unknown> | null)?.name))
    .filter(Boolean)
    .slice(0, PICK_LIST_MAX);
  const grade = gradeFrom(detection.grading);
  if (!card && alternates.length === 0 && !grade) return { source: "none" };
  return { source: "cardsight", confidence: detection.confidence, card, alternates, parallelHints, grade };
}
