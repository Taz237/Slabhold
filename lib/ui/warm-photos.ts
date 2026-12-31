import { useEffect } from "react";

/**
 * Fetches the photos of what comes next while the reader looks at this one,
 * so they are in hand when it slides in. Low priority: the photos on screen
 * go first. Pass only the next one or two, not a whole list.
 */
export function useWarmPhotos(first: string | undefined, second?: string): void {
  useEffect(() => {
    for (const src of [first, second]) {
      if (!src) continue;
      const image = document.createElement("img");
      image.fetchPriority = "low";
      image.decoding = "async";
      image.src = src;
    }
  }, [first, second]);
}
