"use client";

import { useCallback, useState } from "react";
import { smallAvatarUrl } from "@/lib/social/avatar-small";

/**
 * The picture a list-size avatar should load: the small copy when the avatar
 * was stored with one, else the full picture. If the small copy won't load,
 * the same <img> switches to the full picture, so there's no broken image and
 * nothing unmounts. `onBroken` runs only when the full picture fails too.
 * Put `src` and `onError` on the <img>, and `watch` as its ref.
 */
export function useSmallAvatar(image: string | null | undefined, wantSmall: boolean, onBroken?: () => void) {
  const small = wantSmall ? smallAvatarUrl(image) : null;
  const [missing, setMissing] = useState<string | null>(null);
  const usingSmall = small !== null && missing !== small;
  const onError = useCallback(() => {
    if (usingSmall) setMissing(small);
    else onBroken?.();
  }, [usingSmall, small, onBroken]);
  // An image that already failed before React hydrated never fires onError.
  const watch = useCallback(
    (node: HTMLImageElement | null) => {
      if (node?.complete && node.naturalWidth === 0 && node.getAttribute("src")) onError();
    },
    [onError],
  );
  return { src: usingSmall ? small : (image ?? null), watch, onError };
}
