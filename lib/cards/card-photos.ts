import type { SupabaseClient } from "@supabase/supabase-js";
import { readPhotoFile } from "@/lib/photos";
import { removeUploadedMedia, uploadMedia } from "@/lib/supabase/media";
import { CARD_PHOTOS_CHANGED, isCardPhotoLabel, type CardPhotoLabel } from "./card-photo-labels";

/**
 * Extra photos of a card: the back, corner close-ups, anything else. The main
 * photo stays on cards.image_url. Extras are rows in public.card_photos, with
 * their files in the existing card-photos bucket, in the owner's own folder.
 * Until that table exists the whole feature is hidden: see cardPhotosTableMissing.
 */
export const CARD_PHOTOS_BUCKET = "card-photos";
export const MAX_CARD_EXTRA_PHOTOS = 4;
export const CARD_PHOTO_LIMIT_ERROR = "You can add up to 4 more photos.";
export const CARD_PHOTO_SAVE_ERROR = "Couldn't save that photo. Try again.";
export const CARD_PHOTO_REMOVE_ERROR = "Couldn't remove that photo. Try again.";
export const CARD_PHOTO_LABEL_ERROR = "Couldn't save that label. Try again.";

/** Long edge, in pixels. A corner close-up needs more than the 720px a card photo gets. */
export const CARD_PHOTO_MAX_EDGE = 1600;
/** A 1600px JPEG is about 400 to 600 KB. This leaves room for a very detailed one. */
const CARD_PHOTO_MAX_CHARS = 4_000_000;

export {
  CARD_PHOTO_LABELS,
  CARD_PHOTOS_CHANGED,
  cardPhotoLabelName,
  isCardPhotoLabel,
  type CardExtraPhoto,
  type CardPhotoLabel,
} from "./card-photo-labels";

export type CardPhoto = {
  id: string;
  cardId: string;
  url: string;
  label: CardPhotoLabel | null;
  position: number;
};

export function cardPhotosFull(count: number): boolean {
  return count >= MAX_CARD_EXTRA_PHOTOS;
}

/** Same reader, HEIC and size errors as every other photo, at 1600px. */
export function readCardExtraPhoto(file: File): Promise<string> {
  return readPhotoFile(file, CARD_PHOTO_MAX_EDGE, CARD_PHOTO_MAX_CHARS);
}

type DbError = { code?: string; message?: string } | null | undefined;

/** True when public.card_photos is not there yet (the SQL has not been applied). */
export function cardPhotosTableMissing(error: DbError): boolean {
  if (!error) return false;
  if (error.code === "PGRST205" || error.code === "42P01") return true;
  return /card_photos/i.test(error.message ?? "") && /does not exist|could not find|schema cache/i.test(error.message ?? "");
}

/** null: not asked yet. false: the table is missing, so the feature stays hidden. */
let supported: boolean | null = null;

export function resetCardPhotosSupport() {
  supported = null;
}

const PUBLIC_PREFIX = `/storage/v1/object/public/${CARD_PHOTOS_BUCKET}/`;

/** The object's path inside the bucket, or null when the url is not one of our card photos. */
function bucketPath(url: unknown): string | null {
  if (typeof url !== "string" || url.includes("..") || /%2e|%2f|%25/i.test(url)) return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password) return null;
  if (!parsed.pathname.startsWith(PUBLIC_PREFIX)) return null;
  const path = parsed.pathname.slice(PUBLIC_PREFIX.length);
  return /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png|webp)$/i.test(path) ? path : null;
}

/** The file to delete for a removed photo. Only ever inside the owner's own folder. */
export function cardPhotoStoragePath(url: string, userId: string): string | null {
  const path = bucketPath(url);
  return path && path.toLowerCase().startsWith(`${userId.toLowerCase()}/`) ? path : null;
}

type Row = { id?: unknown; card_id?: unknown; url?: unknown; label?: unknown; position?: unknown };

function fromRow(row: Row): CardPhoto | null {
  if (typeof row.id !== "string" || typeof row.url !== "string" || !bucketPath(row.url)) return null;
  return {
    id: row.id,
    cardId: typeof row.card_id === "string" ? row.card_id : "",
    url: row.url,
    label: isCardPhotoLabel(row.label) ? row.label : null,
    position: Number(row.position) || 0,
  };
}

const COLUMNS = "id, card_id, url, label, position";

/**
 * A card's extras, in position order. `available` is false while the table is
 * missing. Any other failure reads as "no extras": the page still draws.
 */
export async function loadCardPhotos(
  supabase: SupabaseClient,
  cardId: string,
): Promise<{ available: boolean; photos: CardPhoto[] }> {
  if (supported === false) return { available: false, photos: [] };
  try {
    const { data, error } = await supabase
      .from("card_photos")
      .select(COLUMNS)
      .eq("card_id", cardId)
      .order("position", { ascending: true })
      .limit(MAX_CARD_EXTRA_PHOTOS * 2);
    if (error) {
      if (cardPhotosTableMissing(error)) {
        supported = false;
        return { available: false, photos: [] };
      }
      return { available: true, photos: [] };
    }
    supported = true;
    const photos = ((data ?? []) as Row[])
      .map(fromRow)
      .filter((photo): photo is CardPhoto => photo != null)
      .sort((a, b) => a.position - b.position)
      .slice(0, MAX_CARD_EXTRA_PHOTOS);
    return { available: true, photos };
  } catch {
    return { available: true, photos: [] };
  }
}

/**
 * Upload a freshly read photo into the owner's card-photos folder, then save
 * its row after the last one. The database refuses a 5th row too. If the row
 * can't be saved, the file just uploaded is removed again.
 */
export async function addCardPhoto(
  supabase: SupabaseClient,
  input: { cardId: string; userId: string; dataUrl: string; current: readonly CardPhoto[] },
): Promise<{ photo?: CardPhoto; error?: string; missing?: boolean }> {
  if (cardPhotosFull(input.current.length)) return { error: CARD_PHOTO_LIMIT_ERROR };
  if (!input.dataUrl.startsWith("data:image/")) return { error: CARD_PHOTO_SAVE_ERROR };
  try {
    const uploaded = await uploadMedia(supabase, CARD_PHOTOS_BUCKET, input.userId, input.dataUrl);
    if (!uploaded.url || !uploaded.createdPath) return { error: CARD_PHOTO_SAVE_ERROR };
    const position = input.current.reduce((last, photo) => Math.max(last, photo.position), -1) + 1;
    const { data, error } = await supabase
      .from("card_photos")
      .insert({ card_id: input.cardId, user_id: input.userId, url: uploaded.url, label: null, position })
      .select(COLUMNS)
      .single();
    if (error) {
      await removeUploadedMedia(supabase, CARD_PHOTOS_BUCKET, uploaded.createdPath);
      if (cardPhotosTableMissing(error)) {
        supported = false;
        return { error: CARD_PHOTO_SAVE_ERROR, missing: true };
      }
      return { error: /up to 4/i.test(error.message ?? "") ? CARD_PHOTO_LIMIT_ERROR : CARD_PHOTO_SAVE_ERROR };
    }
    const id = typeof (data as Row | null)?.id === "string" ? ((data as Row).id as string) : crypto.randomUUID();
    return { photo: { id, cardId: input.cardId, url: uploaded.url, label: null, position } };
  } catch {
    return { error: CARD_PHOTO_SAVE_ERROR };
  }
}

/** Delete the row, then (best effort) the file. The file stays if the row could not be deleted. */
export async function removeCardPhoto(
  supabase: SupabaseClient,
  photo: Pick<CardPhoto, "id" | "url">,
  userId: string,
): Promise<{ error?: string }> {
  try {
    const { error } = await supabase.from("card_photos").delete().eq("id", photo.id);
    if (error) return { error: CARD_PHOTO_REMOVE_ERROR };
  } catch {
    return { error: CARD_PHOTO_REMOVE_ERROR };
  }
  const path = cardPhotoStoragePath(photo.url, userId);
  if (path) await removeUploadedMedia(supabase, CARD_PHOTOS_BUCKET, path);
  return {};
}

export async function setCardPhotoLabel(
  supabase: SupabaseClient,
  id: string,
  label: CardPhotoLabel | null,
): Promise<{ error?: string }> {
  try {
    const { error } = await supabase.from("card_photos").update({ label }).eq("id", id);
    return error ? { error: CARD_PHOTO_LABEL_ERROR } : {};
  } catch {
    return { error: CARD_PHOTO_LABEL_ERROR };
  }
}

export function announceCardPhotosChanged(cardId: string) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(CARD_PHOTOS_CHANGED, { detail: { cardId } }));
}
