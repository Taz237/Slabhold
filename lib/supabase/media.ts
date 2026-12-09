import type { SupabaseClient } from "@supabase/supabase-js";
import { SMALL_AVATAR_PX, avatarPaths } from "@/lib/social/avatar-small";

const AVATARS_BUCKET = "avatars";

/**
 * How long a browser may keep an uploaded photo: a year. Every upload gets a
 * new random path and never overwrites one, so a stored photo never changes.
 * A changed avatar or card photo is a new url. Without this the store says
 * one hour, and a returning visitor asks about every photo again.
 */
export const UPLOAD_CACHE_SECONDS = 60 * 60 * 24 * 365;

type Picked = { mime: string; bytes: Uint8Array; ext: string };

function readDataUrl(value: string): Picked | null {
  const match = /^data:(.+?);base64,(.+)$/.exec(value);
  if (!match) return null;
  const mime = match[1];
  const binary = atob(match[2]);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return { mime, bytes, ext: mime.includes("png") ? "png" : mime.includes("webp") ? "webp" : "jpg" };
}

/** Every upload goes through here: a new path, never an overwrite, and the year-long cache. */
async function store(supabase: SupabaseClient, bucket: string, path: string, picked: Picked): Promise<string | null> {
  const { error } = await supabase.storage.from(bucket).upload(path, picked.bytes, {
    contentType: picked.mime,
    cacheControl: String(UPLOAD_CACHE_SECONDS),
    upsert: false,
  });
  return error ? error.message : null;
}

/**
 * Store a picked image in a public Storage bucket and return its URL.
 * Values that are already http(s) URLs are left alone. Null clears the image.
 * `createdPath` is set only when this call created a new object.
 */
export async function uploadMedia(
  supabase: SupabaseClient,
  bucket: string,
  userId: string,
  value: string | null,
): Promise<{ url: string | null; error?: string; createdPath?: string }> {
  if (!value) return { url: null };
  if (!value.startsWith("data:")) return { url: value };

  const picked = readDataUrl(value);
  if (!picked) return { url: null, error: "Could not read that image." };

  const path = `${userId}/${crypto.randomUUID()}.${picked.ext}`;
  const error = await store(supabase, bucket, path, picked);
  if (error) return { url: null, error };

  const { data } = supabase.storage.from(bucket).getPublicUrl(path);
  return { url: data.publicUrl, createdPath: path };
}

/** Shrinks a picked avatar in the browser, with the same resizer every photo pick uses. */
async function shrinkInBrowser(dataUrl: string): Promise<string | null> {
  const picked = readDataUrl(dataUrl);
  if (!picked || typeof File === "undefined") return null;
  const { fileToDataUrl } = await import("@/lib/storage");
  const file = new File([picked.bytes as BlobPart], "avatar", { type: picked.mime });
  return fileToDataUrl(file, SMALL_AVATAR_PX, { strict: true, side: "shortest" });
}

/**
 * Store a picked avatar with a small copy beside it for lists (see
 * lib/social/avatar-small.ts). The small copy goes up first: the full
 * picture's name says a small copy exists, so it only gets that name once the
 * small copy is stored. If the small copy can't be made or stored, the avatar
 * is saved the plain way and lists show the full picture.
 */
export async function uploadAvatar(
  supabase: SupabaseClient,
  userId: string,
  value: string | null,
  shrink: (dataUrl: string) => Promise<string | null> = shrinkInBrowser,
): Promise<{ url: string | null; error?: string; createdPath?: string }> {
  const plain = () => uploadMedia(supabase, AVATARS_BUCKET, userId, value);
  if (!value || !value.startsWith("data:")) return plain();
  const full = readDataUrl(value);
  if (!full) return plain();

  let small: Picked | null = null;
  try {
    small = readDataUrl((await shrink(value)) ?? "");
  } catch {
    small = null;
  }
  if (!small || !small.mime.includes("jpeg")) return plain();

  const paths = avatarPaths(userId, crypto.randomUUID(), full.ext);
  if (await store(supabase, AVATARS_BUCKET, paths.small, small)) return plain();
  const error = await store(supabase, AVATARS_BUCKET, paths.full, full);
  if (error) {
    await removeUploadedMedia(supabase, AVATARS_BUCKET, paths.small);
    return { url: null, error };
  }
  const { data } = supabase.storage.from(AVATARS_BUCKET).getPublicUrl(paths.full);
  return { url: data.publicUrl, createdPath: paths.full };
}

/** Best-effort delete for an object this save just created. */
export async function removeUploadedMedia(
  supabase: SupabaseClient,
  bucket: string,
  path: string,
): Promise<void> {
  try {
    await supabase.storage.from(bucket).remove([path]);
  } catch {
    // The save error is what the form shows. Cleanup is best effort.
  }
}
