/**
 * A marketplace name that belongs to one sale. Only a known marketplace is
 * shown, under its display name. Anything else, including a provider name or
 * the fixed listing platform, is left off. Nothing is filled in.
 */

/** Longer than this is not a marketplace name. */
const MAX_MARKETPLACE_LENGTH = 24;

/** A Map, so "constructor" and "__proto__" are not names we show. */
const DISPLAY_NAME = new Map<string, string>([
  ["ebay", "eBay"],
  ["pwcc", "PWCC"],
  ["goldin", "Goldin"],
  ["heritage", "Heritage"],
  ["comc", "COMC"],
  ["fanatics collect", "Fanatics Collect"],
  ["myslabs", "MySlabs"],
  ["my slabs", "MySlabs"],
]);

/** Control, zero-width, and bidi characters are not part of a name. */
const HIDDEN = /[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g;

function cleanedMarketplace(value: string): string {
  return value.replace(HIDDEN, "").replace(/\s+/g, " ").trim();
}

/** The sale's own marketplace, or null. Does not read a platform or a provider. */
export function saleMarketplace(sale: { marketplace?: string | null } | null | undefined): string | null {
  if (typeof sale?.marketplace !== "string") return null;
  const name = cleanedMarketplace(sale.marketplace);
  if (!name || name.length > MAX_MARKETPLACE_LENGTH) return null;
  const display = DISPLAY_NAME.get(name.toLowerCase());
  return typeof display === "string" ? display : null;
}

/**
 * The date, then the marketplace when this sale carries a known one.
 * "Nov 28", or "Nov 28 · eBay". Anything else leaves the date as it is.
 */
export function soldBeside(dateLabel: string, marketplace?: string | null): string {
  const place = saleMarketplace({ marketplace });
  if (!dateLabel) return place ?? "";
  if (!place || dateLabel.endsWith(` · ${place}`)) return dateLabel;
  return `${dateLabel} · ${place}`;
}
