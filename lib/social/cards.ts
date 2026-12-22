import { tidyName } from "@/lib/cards/tidy-name";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cardCategory, rememberCategory } from "@/lib/card-category";
import {
  formatGrade,
  isValidYear,
  parseGrade,
  RAW_GRADE,
} from "@/lib/card-options";
import {
  gradeNumberFromGrade,
  gradingCompanyFromCard,
  isRawGradingCompany,
} from "@/lib/cards/grading-company";
import {
  isSaveTimeout,
  SAVE_TIMEOUT_MS,
  SaveTimeoutError,
  withSaveTimeout,
} from "@/lib/save/attempt";
import { removeUploadedMedia, uploadMedia } from "@/lib/supabase/media";
import type { ConditionType, SportsCard } from "@/lib/types";
import {
  offersColumnMissing,
  readOpenToOffers,
  withOpenToOffersColumn,
} from "@/lib/offers/open-to-offers";
import { readInsertName, withInsertNameColumn } from "@/lib/cards/insert-name";
import type { OwnedCard } from "./types";

export type CardRow = {
  id: string;
  user_id: string;
  player: string;
  year: number;
  set: string;
  grade: string | null;
  parallel: string | null;
  paid_price: number | null;
  estimated_value: number | null;
  image_url: string | null;
  card_number: string | null;
  sport: string | null;
  purchase_date: string | null;
  sell_price: number | null;
  sell_date: string | null;
  notes: string | null;
  accent: string | null;
  is_public: boolean | null;
  category?: string | null;
  created_at: string;
  updated_at: string | null;
  no_number?: boolean | null;
  year_label?: string | null;
  set_name?: string | null;
  set_is_custom?: boolean | null;
  parallel_is_custom?: boolean | null;
  serial_run?: number | null;
  serial_no?: number | null;
  is_rookie?: boolean | null;
  is_auto?: boolean | null;
  is_relic?: boolean | null;
  condition_type?: string | null;
  grader?: string | null;
  grade_qualifier?: string | null;
  cert_number?: string | null;
  open_to_offers?: boolean | null;
  sold_at?: string | null;
  insert_name?: string | null;
};

function inferConditionType(
  row: CardRow,
): ConditionType {
  if (row.condition_type === "raw" || row.condition_type === "graded") {
    return row.condition_type;
  }
  const parsed = parseGrade(row.grade ?? "");
  if (parsed.company && parsed.company !== RAW_GRADE) return "graded";
  return "raw";
}

function displayGrade(row: CardRow): string {
  const grader = (row.grader ?? "").trim();
  const gradeText = (row.grade ?? "").trim();
  if (grader && !isRawGradingCompany(grader)) {
    const numberOnly = /^\d+(?:\.\d+)?$/.test(gradeText)
      ? gradeText
      : gradeNumberFromGrade(gradeText);
    return formatGrade(grader, numberOnly);
  }
  return gradeText;
}

export function mapCardRow(row: CardRow): SportsCard {
  const setBrand = (row.set_name || row.set || "").trim();
  const yearLabel =
    (row.year_label || "").trim() || String(row.year);
  return {
    id: row.id,
    playerName: row.player,
    year: row.year,
    yearLabel,
    setBrand,
    setIsCustom: Boolean(row.set_is_custom),
    cardNumber: row.card_number ?? "",
    noNumber: Boolean(row.no_number),
    grade: displayGrade(row),
    parallel: row.parallel ?? "Base",
    parallelIsCustom: Boolean(row.parallel_is_custom),
    serialRun: row.serial_run ?? null,
    serialNo: row.serial_no ?? null,
    isRookie: Boolean(row.is_rookie),
    isAuto: Boolean(row.is_auto),
    isRelic: Boolean(row.is_relic),
    conditionType: inferConditionType(row),
    gradeQualifier: row.grade_qualifier ?? "",
    certNumber: row.cert_number ?? "",
    sport: row.sport ?? "Basketball",
    purchasePrice:
      row.paid_price == null || !Number.isFinite(Number(row.paid_price))
        ? null
        : Number(row.paid_price),
    purchaseDate: row.purchase_date ? row.purchase_date.slice(0, 10) : "",
    estimatedSellPrice: Number(row.estimated_value) || 0,
    sellPrice: row.sell_price == null ? null : Number(row.sell_price),
    sellDate: row.sell_date,
    notes: row.notes ?? "",
    photoDataUrl: row.image_url,
    accent: row.accent ?? "#7c5cff",
    category:
      row.category === "pc" || row.category === "flipping"
        ? row.category
        : undefined,
    isPublic: Boolean(row.is_public),
    openToOffers: readOpenToOffers(row),
    ...insertNameField(row),
    soldAt: row.sold_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at ?? row.created_at,
  };
}

/** insertName only when the row has the column: a card loaded before it exists keeps none. */
function insertNameField(row: CardRow): { insertName?: string } {
  const insert = readInsertName(row);
  return insert == null ? {} : { insertName: insert };
}

/** Map a public_cards (or safe) row — never expose paid/notes/cert/purchase date. */
export function mapPublicCard(
  row: Pick<
    CardRow,
    | "id"
    | "user_id"
    | "player"
    | "year"
    | "set"
    | "grade"
    | "parallel"
    | "estimated_value"
    | "image_url"
    | "card_number"
    | "sport"
    | "accent"
    | "year_label"
    | "set_name"
    | "grader"
    | "condition_type"
  > & {
    created_at?: string | null;
    is_rookie?: boolean | null;
    is_auto?: boolean | null;
    serial_run?: number | null;
  },
): OwnedCard {
  const setBrand = (row.set_name || row.set || "").trim();
  const yearLabel = (row.year_label || "").trim() || String(row.year);
  const grader = (row.grader ?? "").trim();
  const gradeText = (row.grade ?? "").trim();
  const grade = grader
    ? formatGrade(
        grader,
        /^\d+(?:\.\d+)?$/.test(gradeText)
          ? gradeText
          : parseGrade(gradeText).number,
      )
    : gradeText;
  return {
    ownerId: row.user_id,
    id: row.id,
    // Everyone else sees the name without scan leftovers. The owner's own list keeps it, to fix it.
    playerName: tidyName(row.player),
    year: row.year,
    setBrand,
    cardNumber: row.card_number ?? "",
    sport: row.sport ?? "Basketball",
    photoDataUrl: row.image_url,
    accent: row.accent ?? "#7c5cff",
    estimatedSellPrice: Number(row.estimated_value) || 0,
    createdAt: row.created_at || undefined,
    grade,
    parallel: row.parallel ?? "Base",
    isRookie: Boolean(row.is_rookie),
    isAuto: Boolean(row.is_auto),
    serialRun: row.serial_run ?? null,
    yearLabel,
    conditionType:
      row.condition_type === "graded" || row.condition_type === "raw"
        ? row.condition_type
        : undefined,
    grader: grader || undefined,
    purchasePrice: null,
    openToOffers: readOpenToOffers(row),
  };
}

/** Columns a logged-out reader may select from public_cards. */
export const PUBLIC_CARD_SELECT =
  "id, user_id, player, year, year_label, set, set_name, grade, grader, parallel, is_rookie, condition_type, estimated_value, image_url, card_number, sport, accent, created_at, serial_run, is_auto, is_relic, grade_qualifier";

export async function loadUserCards(supabase: SupabaseClient, userId: string) {
  const { data, error } = await supabase
    .from("cards")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return ((data ?? []) as CardRow[]).map(mapCardRow);
}

function missingColumnError(error: { code?: string; message?: string }) {
  const message = error.message ?? "";
  return (
    error.code === "PGRST204" ||
    error.code === "42703" ||
    /schema cache|column/i.test(message)
  );
}

export async function saveUserCard(
  supabase: SupabaseClient,
  userId: string,
  card: SportsCard,
  timeoutMs = SAVE_TIMEOUT_MS,
): Promise<{ photoUrl: string | null }> {
  const yearText = (card.yearLabel || String(card.year || "")).trim();
  if (!isValidYear(yearText)) {
    throw new Error("Use 2026 or 2023-24");
  }
  let photoUrl: string | null =
    card.photoDataUrl && !card.photoDataUrl.startsWith("data:") ? card.photoDataUrl : null;
  try {
    await withSaveTimeout(
      (signal) => writeUserCard(supabase, userId, card, signal, (url) => {
        photoUrl = url;
      }),
      timeoutMs,
    );
  } catch (error) {
    if (isSaveTimeout(error)) throw new SaveTimeoutError(photoUrl);
    throw error;
  }
  // The stored photo: a post made from this card attaches it instead of uploading again.
  return { photoUrl };
}

async function writeUserCard(
  supabase: SupabaseClient,
  userId: string,
  card: SportsCard,
  signal: AbortSignal,
  rememberPhoto: (url: string | null) => void,
) {
  const uploaded = await uploadMedia(
    supabase,
    "card-photos",
    userId,
    card.photoDataUrl,
  );
  if (uploaded.error) throw new Error(uploaded.error);
  rememberPhoto(uploaded.url);
  const createdPath = uploaded.createdPath ?? null;
  const category = cardCategory(card);
  rememberCategory(card.id, category);

  const parsed = parseGrade(card.grade);
  const graded = card.conditionType === "graded";
  const company = gradingCompanyFromCard({
    grade: card.grade,
    conditionType: card.conditionType,
  });
  const number = gradeNumberFromGrade(card.grade);
  const grader = graded && company && !isRawGradingCompany(company) ? company : null;
  const gradeValue = graded
    ? company
      ? number
      : card.grade.trim() || number
    : parsed.company === RAW_GRADE || !card.grade.trim()
      ? "Raw"
      : card.grade;

  const base = {
    id: card.id,
    user_id: userId,
    player: card.playerName,
    year: card.year,
    set: card.setBrand,
    grade: gradeValue,
    parallel: card.parallel || "Base",
    paid_price: card.purchasePrice,
    estimated_value: card.estimatedSellPrice,
    image_url: uploaded.url,
    card_number: card.cardNumber,
    sport: card.sport,
    purchase_date: card.purchaseDate || null,
    sell_price: card.sellPrice,
    sell_date: card.sellDate,
    notes: card.notes,
    accent: card.accent,
    is_public: Boolean(card.isPublic),
    created_at: card.createdAt,
    updated_at: card.updatedAt,
  };

  const extended = {
    ...base,
    category,
    no_number: Boolean(card.noNumber),
    year_label: card.yearLabel || String(card.year),
    set_name: card.setBrand,
    set_is_custom: Boolean(card.setIsCustom),
    parallel_is_custom: Boolean(card.parallelIsCustom),
    serial_run: card.serialRun,
    serial_no: card.serialNo,
    is_rookie: Boolean(card.isRookie),
    is_auto: Boolean(card.isAuto),
    is_relic: Boolean(card.isRelic),
    condition_type: card.conditionType,
    grader,
    grade_qualifier: card.gradeQualifier || null,
    cert_number: card.certNumber || null,
  };

  try {
    await writeCardRows(supabase, extended, base, category, card, signal);
  } catch (error) {
    if (signal.aborted || isSaveTimeout(error) || error instanceof UnknownWriteError) {
      throw new SaveTimeoutError(uploaded.url);
    }
    if (createdPath) await removeUploadedMedia(supabase, "card-photos", createdPath);
    throw error;
  }
}

/** No answer from the database: the row may have landed, so its photo must stay. */
class UnknownWriteError extends Error {}

type WriteResult = {
  error: { message: string; code?: string } | null;
  status?: number;
};

/**
 * A dropped connection (status 0) or a gateway error with no Postgres code
 * says nothing about whether the upsert committed.
 */
function writeFailure(result: WriteResult): Error {
  const message = result.error?.message ?? "Could not save this card.";
  const status = result.status ?? 400;
  const answered = Boolean(result.error?.code) || (status >= 400 && status < 500);
  return answered ? new Error(message) : new UnknownWriteError(message);
}

async function writeCardRows(
  supabase: SupabaseClient,
  extended: Record<string, unknown>,
  base: Record<string, unknown>,
  category: string,
  card: { isPublic?: boolean | null; openToOffers?: boolean | null; insertName?: string | null },
  signal: AbortSignal,
) {
  const withOffer = withOpenToOffersColumn(extended, card);
  // The insert name rides on top: until cards.insert_name exists the card saves again without it,
  // with every other detail, never the bare fallback below.
  const withInsert = withInsertNameColumn(withOffer, card);
  let full = await supabase.from("cards").upsert(withInsert);
  if (full.error && withInsert !== withOffer && missingColumnError(full.error)) {
    full = await supabase.from("cards").upsert(withOffer);
  }
  if (
    full.error &&
    withOffer !== extended &&
    offersColumnMissing(full.error)
  ) {
    full = await supabase.from("cards").upsert(extended);
  }
  if (!full.error) return;
  if (missingColumnError(full.error)) {
    // Fallback if migration not applied yet
    const withCategory = await supabase.from("cards").upsert({ ...base, category });
    if (!withCategory.error) return;
    if (missingColumnError(withCategory.error)) {
      const last = await supabase.from("cards").upsert(base);
      if (!last.error) return;
      if (signal.aborted) return;
      throw writeFailure(last);
    }
    if (signal.aborted) return;
    throw writeFailure(withCategory);
  }
  if (signal.aborted) return;
  throw writeFailure(full);
}

export async function removeUserCard(
  supabase: SupabaseClient,
  userId: string,
  cardId: string,
) {
  const { error } = await supabase
    .from("cards")
    .delete()
    .eq("id", cardId)
    .eq("user_id", userId);
  if (error) throw new Error(error.message);
}
