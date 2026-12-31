import type { CSSProperties } from "react";

/**
 * How tall each tile has been drawn, by card. Tiles off screen skip their
 * layout and paint (globals.css) and hold this height, so Back lands on the
 * same row. A tile never drawn holds the stylesheet's estimate.
 */
const tileHeights = new Map<string, number>();
let tileObserver: ResizeObserver | null = null;

/** Watches a grid's own tiles. Returns the stop. */
export function watchTiles(list: HTMLElement): () => void {
  if (typeof ResizeObserver === "undefined") return () => {};
  tileObserver ??= new ResizeObserver((entries) => {
    for (const entry of entries) {
      const id = (entry.target as HTMLElement).dataset.tile;
      const height = entry.borderBoxSize?.[0]?.blockSize ?? 0;
      // Not rounded: a third of a pixel a row adds up over a long collection.
      if (id && height > 0) tileHeights.set(id, height);
    }
  });
  const observer = tileObserver;
  const tiles = [...list.querySelectorAll<HTMLElement>(":scope > [data-tile]")];
  for (const tile of tiles) observer.observe(tile);
  return () => {
    for (const tile of tiles) observer.unobserve(tile);
  };
}

/** The room a tile keeps while it is off screen: the height it was last drawn at. None: the stylesheet's estimate. */
export function heldHeight(id: string): CSSProperties | undefined {
  const height = tileHeights.get(id);
  return height ? { containIntrinsicBlockSize: `auto ${height}px` } : undefined;
}
