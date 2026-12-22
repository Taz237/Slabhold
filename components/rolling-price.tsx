"use client";

import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ComponentPropsWithoutRef, type ReactNode } from "react";
import type { rollPrice } from "@/lib/ui/price-roll";

/** The last price each slot showed. Null: the slot is on its skeleton, waiting for its first price. */
type Shown = Map<string, string | null>;

/**
 * The roll itself, fetched after the page is up: the card skeleton is part of
 * other pages' first load, which should not carry it. Until it is here (or if
 * it never arrives) a price simply appears.
 */
let roll: typeof rollPrice | null = null;

export async function loadPriceRoll(): Promise<void> {
  roll ??= (await import("@/lib/ui/price-roll").catch(() => null))?.rollPrice ?? null;
}

const PriceMemoryContext = createContext<Shown | null>(null);

/**
 * Remembers the prices shown inside it, so a price rolls only when it really
 * changed: after its skeleton, or from one figure to another. It outlives the
 * part that draws the price, so a skeleton, a pending read and the loaded chart
 * hand the same figure over without a flicker. Outside one, prices never roll.
 */
export function PriceMemory({ children }: { children: ReactNode }) {
  const [shown] = useState<Shown>(() => new Map());
  useEffect(() => void loadPriceRoll(), []);
  return <PriceMemoryContext value={shown}>{children}</PriceMemoryContext>;
}

/** Drawn with a price's skeleton: the slot's first price then slides in. A price already shown is kept. */
export function PriceWaiting({ slot = "value" }: { slot?: string }) {
  const shown = useContext(PriceMemoryContext);
  useLayoutEffect(() => {
    if (shown && !shown.has(slot)) shown.set(slot, null);
  }, [shown, slot]);
  return null;
}

/**
 * A price that rolls to its new figure (lib/ui/price-roll.ts). The markup is a
 * plain element with the final price in it, on the server and at every moment
 * after. The first price a page paints is left still.
 */
export function RollingPrice({
  as: Tag = "p",
  slot = "value",
  children,
  ...props
}: { as?: "p" | "span"; slot?: string; children: string } & Omit<ComponentPropsWithoutRef<"p">, "children" | "slot">) {
  const shown = useContext(PriceMemoryContext);
  const ref = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    if (!shown || !ref.current) return;
    const from = shown.get(slot);
    shown.set(slot, children);
    if (from === undefined || from === children) return;
    const stop = roll?.(ref.current, from);
    if (!stop) return;
    return () => {
      // Taken off screen mid-roll (the chart took over from its skeleton): the next one picks it up.
      if (!stop()) shown.set(slot, from);
    };
  }, [shown, slot, children]);
  return (
    <Tag ref={ref} {...props}>
      {children}
    </Tag>
  );
}
