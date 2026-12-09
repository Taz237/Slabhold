/** The avatar as picked: what a profile header and the tap-to-enlarge view show. */
export const AVATAR_FULL_PX = 480;

/**
 * The small copy saved beside it for lists. 144px is a 48px circle on a 3x
 * phone screen, so every spot up to 48px wide is as sharp as with the full photo.
 */
export const AVATAR_SMALL_PX = 144;

/** The biggest on-screen box (CSS px) the small copy still fills at 3x. */
const SMALL_BOX_MAX = AVATAR_SMALL_PX / 3;

/** File names (no extension) for one avatar's pair. The shared id ties them together. */
export function avatarObjectNames(id: string): { full: string; small: string } {
  return { full: `${id}-${AVATAR_FULL_PX}`, small: `${id}-${AVATAR_SMALL_PX}` };
}

const PAIRED = new RegExp(`(/avatars/[^?#]*/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})-${AVATAR_FULL_PX}\\.jpg$`, "i");

/**
 * Where an avatar's small copy lives, or null when it has none. Only a photo
 * saved under the paired name has one. An avatar saved before small copies
 * keeps its plain name, so it never matches and nothing is ever guessed.
 */
export function smallAvatarUrl(url: string | null | undefined): string | null {
  if (!url || !PAIRED.test(url)) return null;
  return url.replace(PAIRED, `$1-${AVATAR_SMALL_PX}.jpg`);
}

/** The avatar's box in CSS px, read from its Tailwind height class (h-10 is 40px). Null when it has none. */
export function avatarBoxPx(className: string): number | null {
  const match = /(?:^|\s)h-(\d+(?:\.\d+)?)(?=\s|$)/.exec(className);
  return match ? Number(match[1]) * 4 : null;
}

/** The address to draw for a box this size: the small copy where it exists and is big enough, else the photo itself. */
export function avatarSrcFor(url: string, boxPx: number | null): string {
  if (boxPx === null || boxPx > SMALL_BOX_MAX) return url;
  return smallAvatarUrl(url) ?? url;
}
