import { hashToBigintText } from "../photo-hash";
import type { PictureCard, ScanFeedback } from "../picture";
import { comparePhotos } from "./align";
import { CANDIDATE_LIMIT, FEATURE_VERSION } from "./constants";
import { unpackPhotoRecord, type PhotoRecord } from "./features";
import { byteaHex, bytesFromUnknown, decodeBase64 } from "./wire";

/**
 * Turning a confirmation into a database row, and choosing one confirmed card from the
 * rows a scan is allowed to see. The database call itself stays in picture-server.ts.
 */

export function shouldRetryWithoutPhotoMemory(error: { message?: string; code?: string }): boolean {
  const message = `${error.code ?? ""} ${error.message ?? ""}`;
  if (/scan_feedback_text_clean/.test(message)) return false;
  if (/scan_feedback_photo_memory_shape/.test(message)) return true;
  if (/(PGRST204|42703)/.test(message) && /photo_features|photo_color|feature_version/.test(message)) return true;
  if (/could not find the 'photo_features'|column "photo_features"|column photo_features/i.test(message)) return true;
  return false;
}

export function feedbackRow(userId: string, feedback: ScanFeedback): Record<string, unknown> | null {
  const hash = hashToBigintText(feedback.hash);
  if (hash === null) return null;
  const row: Record<string, unknown> = {
    user_id: userId,
    image_hash: hash,
    player_name: feedback.playerName,
    sport: feedback.sport,
    year_label: feedback.yearLabel,
    set_brand: feedback.setBrand,
    card_number: feedback.cardNumber,
    parallel: feedback.parallel,
    grade_company: feedback.gradeCompany,
    grade: feedback.grade,
    source: feedback.source,
    was_corrected: feedback.wasCorrected,
    cardsight_confidence: feedback.confidence,
  };
  if (feedback.memory) {
    const features = decodeBase64(feedback.memory.features);
    const color = decodeBase64(feedback.memory.color, 2_000);
    if (features && color && unpackPhotoRecord(features, color)) {
      row.photo_features = byteaHex(features);
      row.photo_color = byteaHex(color);
      row.feature_version = FEATURE_VERSION;
    }
  }
  return row;
}

type WriteResult = { error: { message?: string; code?: string } | null };

/** Write the row. If the new columns are not there yet, write it again without them. */
export async function insertScanFeedback(write: (row: Record<string, unknown>) => Promise<WriteResult>, row: Record<string, unknown>): Promise<void> {
  const first = await write(row);
  if (!first.error) return;
  if ("photo_features" in row && shouldRetryWithoutPhotoMemory(first.error)) {
    const rest = { ...row };
    delete rest.photo_features;
    delete rest.photo_color;
    delete rest.feature_version;
    const second = await write(rest);
    if (!second.error) return;
  }
  throw new Error("not stored");
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function identityOf(player: string, year: string, setBrand: string, cardNumber: string, parallel: string): string {
  return [player, year, setBrand, cardNumber, parallel].map((part) => part.trim().toLowerCase()).join("|");
}

function recordFromRow(row: Record<string, unknown>): PhotoRecord | null {
  if (row.feature_version !== FEATURE_VERSION) return null;
  const features = bytesFromUnknown(row.photo_features);
  const color = bytesFromUnknown(row.photo_color);
  if (!features || !color) return null;
  return unpackPhotoRecord(features, color);
}

/**
 * The one confirmed card these rows support, or null. Two different cards both lining up
 * is no answer: a wrong card is worse than none.
 */
export function matchPhotoMemoryRows(query: PhotoRecord, rows: readonly unknown[]): PictureCard | null {
  const winners = new Map<string, { inliers: number; card: PictureCard }>();
  const capped = rows.slice(0, CANDIDATE_LIMIT);
  for (const value of capped) {
    if (!value || typeof value !== "object") continue;
    const row = value as Record<string, unknown>;
    const record = recordFromRow(row);
    const player = text(row.player_name).trim();
    const year = text(row.year_label).trim();
    const setBrand = text(row.set_brand).trim();
    const cardNumber = text(row.card_number).trim();
    if (!record || !player || !year || !setBrand) continue;
    const score = comparePhotos(query, record);
    if (!score.match) continue;
    const sport = text(row.sport).trim();
    const card: PictureCard = { playerName: player, year, setBrand, cardNumber, ...(sport ? { sport } : {}) };
    const identity = identityOf(player, year, setBrand, cardNumber, text(row.parallel));
    const previous = winners.get(identity);
    if (!previous || score.inliers > previous.inliers) winners.set(identity, { inliers: score.inliers, card });
  }
  if (winners.size !== 1) return null;
  return winners.values().next().value?.card ?? null;
}
