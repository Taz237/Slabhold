/**
 * Small copies of avatars for lists (feed, comments, messages, notifications).
 *
 * A new avatar is stored twice, side by side in the avatars bucket:
 *   <user>/<id>-full.jpg    the full picture (what profiles.avatar_url holds)
 *   <user>/<id>-small.jpg        the small copy
 * The full picture's name says a small copy exists, so the small url is worked
 * out from the full one and nothing new is saved in the database. An older
 * avatar has no "-full" in its name: it has no small copy, nothing asks
 * for one, and lists show the full picture as before.
 */

/** Shortest side of the small copy, in pixels: 40px list avatars on a 3x phone are 120px. */
export const SMALL_AVATAR_PX = 128;

/** The largest on-screen avatar (CSS px) the small copy stays sharp for. Bigger ones use the full picture. */
export const SMALL_AVATAR_MAX_SHOWN_PX = 48;

const FULL_MARK = "-full";
const SMALL_MARK = "-small";

/** Where a new avatar and its small copy go. `ext` is the full picture's: jpg, png or webp. */
export function avatarPaths(userId: string, id: string, ext: string): { full: string; small: string } {
  return { full: `${userId}/${id}${FULL_MARK}.${ext}`, small: `${userId}/${id}${SMALL_MARK}.jpg` };
}

const FULL_URL = /^(https?:\/\/[^?#]+\/storage\/v1\/object\/public\/avatars\/[^?#]+)-full\.(?:jpg|png|webp)$/;

/** The small copy's url for a full avatar url, or null when that avatar was stored without one. */
export function smallAvatarUrl(fullUrl: string | null | undefined): string | null {
  const match = FULL_URL.exec(fullUrl ?? "");
  return match ? `${match[1]}${SMALL_MARK}.jpg` : null;
}

/**
 * True when an avatar with these Tailwind classes is list-size: every height
 * class is h-12 (48px) or under. No height class, or one we can't read, means
 * the full picture.
 */
export function fitsSmallAvatar(className: string): boolean {
  const heights = className.split(/\s+/).filter((token) => /(^|:)(h|size)-/.test(token));
  if (heights.length === 0) return false;
  return heights.every((token) => {
    const step = /(?:^|:)(?:h|size)-(\d+(?:\.\d+)?)$/.exec(token);
    return step !== null && Number(step[1]) * 4 <= SMALL_AVATAR_MAX_SHOWN_PX;
  });
}
