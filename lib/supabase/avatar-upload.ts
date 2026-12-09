import type { SupabaseClient } from "@supabase/supabase-js";
import { AVATAR_SMALL_PX, avatarObjectNames } from "@/lib/social/avatar-sizes";
import { shrinkDataUrl } from "@/lib/ui/shrink-data-url";
import { removeUploadedMedia, uploadMedia } from "./media";

const BUCKET = "avatars";

/**
 * Store a newly picked avatar, with a small copy beside it for lists.
 * The small copy goes up first and the full photo takes the paired name only
 * once it is in place, so a paired name always has its small copy. If the
 * small copy can't be made or stored, the photo is saved the old way and
 * every spot draws the full photo, as before.
 */
export async function uploadAvatar(
  supabase: SupabaseClient,
  userId: string,
  value: string | null,
  shrink: (dataUrl: string, maxSize: number) => Promise<string | null> = shrinkDataUrl,
): Promise<{ url: string | null; error?: string }> {
  if (!value?.startsWith("data:image/jpeg")) {
    const plain = await uploadMedia(supabase, BUCKET, userId, value);
    return plain.error ? { url: plain.url, error: plain.error } : { url: plain.url };
  }
  const names = avatarObjectNames(crypto.randomUUID());
  const smallData = await shrink(value, AVATAR_SMALL_PX).catch(() => null);
  const small = smallData ? await uploadMedia(supabase, BUCKET, userId, smallData, { name: names.small }) : null;
  const paired = Boolean(small?.createdPath);
  const full = await uploadMedia(supabase, BUCKET, userId, value, paired ? { name: names.full } : undefined);
  if (full.error) {
    if (small?.createdPath) await removeUploadedMedia(supabase, BUCKET, small.createdPath);
    return { url: null, error: full.error };
  }
  return { url: full.url };
}
