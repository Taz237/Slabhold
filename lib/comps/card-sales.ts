import { saleSpan } from "@/lib/value/sale-span";
import { dollarsToCents } from "./stats";
import { sharedCompValue, type SharedCompValue } from "./shared-value";
import type { MatchCard } from "./match";
import type { TrawlSoldResult } from "./types";

/**
 * One card's sales, the same way on every screen (pricing fix 8): the scanner result sheet and
 * the card page take the raw sold listings for a card and ask this for the sales that count.
 * Title match (titleMatchesCard), dedupe, then the one outlier pass, all in sharedCompValue.
 * The same listings always give the same value, low, high, count and dates.
 */

export type CardSales = SharedCompValue & {
  /** Oldest and newest dated sale that counts, YYYY-MM-DD. Null when none is dated. */
  firstSoldAt: string | null;
  lastSoldAt: string | null;
  /** Just 2 sales, more than 10x apart: both show, but neither is a clean "Last sold". */
  unclean: boolean;
};

/** Two sales this far apart can't both be the card's clean price. */
const UNCLEAN_RATIO = 10;

export function cardSales(card: MatchCard, listings: readonly TrawlSoldResult[]): CardSales {
  const valued = sharedCompValue(card, [...listings]);
  const span = saleSpan(valued.sales);
  return {
    ...valued,
    firstSoldAt: span.first,
    lastSoldAt: span.last,
    unclean: isUnclean(valued.sales.map((sale) => sale.price)),
  };
}

function isUnclean(prices: readonly number[]): boolean {
  if (prices.length !== 2) return false;
  const [low, high] = [...prices].sort((a, b) => a - b);
  return low > 0 && high / low > UNCLEAN_RATIO;
}

/** Saved titles carry no listing id. These ids are made up here and never count as a real one. */
const MADE_UP_ID = "pool-";

/**
 * Saved sold titles (Quick Comp's cache, sold_comps_cache titles) as listings to pool. They carry
 * no real id, so the pool tells them apart by title, day and price.
 */
export function listingsFromTitles(items: readonly { title: string; price: number; soldAt?: string | null; itemId?: string | null }[]): TrawlSoldResult[] {
  return items.map((item, index) => ({
    title: item.title,
    sale_price: item.price,
    shipping_price: null,
    currency: "USD",
    condition: "",
    condition_raw: null,
    date_sold: item.soldAt ?? "",
    buying_format: "",
    item_id: item.itemId?.trim() || `${MADE_UP_ID}${index}-${item.title}`,
    item_link: "",
    image_url: null,
    details: null,
  }));
}

/** A real listing id: not empty and not one a saved-title read made up. */
function realId(id: string | null | undefined): string | null {
  const text = (id ?? "").trim();
  if (!text || text.startsWith(MADE_UP_ID) || text.startsWith("cached-")) return null;
  return text;
}

function titleDayPrice(listing: TrawlSoldResult): string {
  const title = (listing.title ?? "").toLowerCase().replace(/\s+/g, " ").trim();
  const day = (listing.date_sold ?? "").trim().slice(0, 10);
  return `${title}|${day}|${dollarsToCents(Number(listing.sale_price) || 0)}`;
}

/**
 * Every source's listings as one list, each sale once. A listing already in the pool by its real
 * id, or by its title, sold day and price, is the same sale: the first copy stays.
 */
export function poolListings(...sources: readonly (readonly TrawlSoldResult[] | null | undefined)[]): TrawlSoldResult[] {
  const ids = new Set<string>();
  const keys = new Set<string>();
  const out: TrawlSoldResult[] = [];
  for (const listing of sources.flatMap((source) => source ?? [])) {
    if (!listing || typeof listing.title !== "string") continue;
    const id = realId(listing.item_id);
    const key = titleDayPrice(listing);
    if ((id && ids.has(id)) || keys.has(key)) continue;
    if (id) ids.add(id);
    keys.add(key);
    out.push(listing);
  }
  return out;
}
