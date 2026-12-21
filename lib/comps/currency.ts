import type { TrawlSoldResult } from "./types";

/**
 * Slabhold counts US dollar sales only. A sale in any other currency is left out, never converted.
 * This is the one place that decides, for every price we read.
 */

const US_DOLLAR_LABELS = new Set(["", "$", "USD", "US$"]);

/**
 * The label is US dollars, whatever its case and spacing. A missing or blank label counts: we search
 * eBay US, and older saved sales may have none. Any label we don't recognize does not count.
 */
export function isUsd(label: unknown): boolean {
  if (label == null) return true;
  return typeof label === "string" && US_DOLLAR_LABELS.has(label.replace(/\s+/g, "").toUpperCase());
}

/**
 * The listing with its US dollar sales only, or null when it has none. The listing's own label and
 * each sale's label both have to be US dollars. When a listing sold more than once and one of those
 * sales is left out, its price and date are the newest sale that stays.
 */
export function usdListing<T extends Partial<TrawlSoldResult>>(listing: T): T | null {
  if (!isUsd(listing?.currency)) return null;
  const sales = listing?.details?.sales;
  if (!Array.isArray(sales) || sales.length === 0) return listing;
  const kept = sales.filter((sale) => isUsd(sale?.currency));
  if (kept.length === sales.length) return listing;
  if (kept.length === 0) return null;
  const newest = kept.reduce((left, right) => (right.date_sold > left.date_sold ? right : left));
  return { ...listing, sale_price: newest.sale_price, date_sold: newest.date_sold, details: { ...listing.details, sales: kept } };
}
