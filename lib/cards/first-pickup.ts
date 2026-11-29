import type { ScanCompResult } from "@/lib/scan/comp";
import type { CardValueResult } from "@/lib/value/types";

/**
 * The "Nice pickup" moment after a first card that was saved straight from
 * the scanner. The scan already has the card's sold prices, so they ride
 * along to Collection in sessionStorage: no second price lookup.
 * Cards added through Add card get the moment on their card page instead.
 */

export const FIRST_PICKUP_KEY = "slabhold.firstPickup";
/** A stale hand-off (a crash, a closed sheet) is dropped after this long. */
export const FIRST_PICKUP_MAX_AGE_MS = 10 * 60 * 1000;

export type FirstPickupSale = { id: string; soldPrice: number; soldDate: string };

export type FirstPickup = {
  cardId: string;
  at: number;
  sales: FirstPickupSale[];
  /** Null when the scan had no price to stand on (fewer than 3 sales, or none). */
  value: CardValueResult | null;
};

const dollars = (cents: number | null | undefined) =>
  typeof cents === "number" && Number.isFinite(cents) ? cents / 100 : null;

export function firstPickupFromScan(cardId: string, comp: ScanCompResult | null | undefined, at: number): FirstPickup {
  if (!comp || comp.status !== "ok") return { cardId, at, sales: [], value: null };
  const sales = comp.sales
    .filter((sale) => Number.isFinite(sale.priceCents) && sale.priceCents > 0 && sale.soldAt)
    .map((sale, index) => ({ id: `scan-${index}`, soldPrice: sale.priceCents / 100, soldDate: sale.soldAt as string }));
  const median = dollars(comp.medianCents);
  const value: CardValueResult | null =
    median != null && !comp.unclean
      ? { status: "ok", median, low: dollars(comp.lowCents), high: dollars(comp.highCents), nSales: comp.nSales, matchedAt: comp.asOf }
      : null;
  return { cardId, at, sales, value };
}

type KeyValue = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function saveFirstPickup(store: KeyValue, pickup: FirstPickup): void {
  try {
    store.setItem(FIRST_PICKUP_KEY, JSON.stringify(pickup));
  } catch {
    // Storage blocked: Collection opens as it always has.
  }
}

/** The hand-off for this card, if it is fresh. Read once: it is removed. */
export function takeFirstPickup(store: KeyValue, cardId: string, now: number): FirstPickup | null {
  try {
    const raw = store.getItem(FIRST_PICKUP_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as FirstPickup;
    if (!value || value.cardId !== cardId) return null;
    store.removeItem(FIRST_PICKUP_KEY);
    if (!(now - value.at >= 0 && now - value.at <= FIRST_PICKUP_MAX_AGE_MS)) return null;
    return { ...value, sales: Array.isArray(value.sales) ? value.sales : [], value: value.value ?? null };
  } catch {
    return null;
  }
}
