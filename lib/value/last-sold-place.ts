/**
 * A marketplace name that belongs to one sale. Provider names, the stored-row
 * label, and the search site are not a marketplace, and nothing is filled in
 * when the sale does not carry one.
 */

const NOT_A_MARKETPLACE = new Set([
  "trawl",
  "quick-comp",
  "quick comp",
  "collections",
  "sold-cache",
  "live",
  "sample",
  "off",
  "recent sold",
  "self",
  "owner",
  "reported",
  "ebay_us",
]);

/** The sale's own marketplace, or null. Does not read a platform or a provider. */
export function saleMarketplace(sale: { marketplace?: string | null } | null | undefined): string | null {
  const name = typeof sale?.marketplace === "string" ? sale.marketplace.replace(/\s+/g, " ").trim() : "";
  if (!name || NOT_A_MARKETPLACE.has(name.toLowerCase())) return null;
  return name;
}

/**
 * The date, then the marketplace when this sale carries one.
 * "Nov 28", or "Nov 28 · eBay". A missing marketplace leaves the date as it is.
 */
export function soldBeside(dateLabel: string, marketplace?: string | null): string {
  const place = saleMarketplace({ marketplace });
  if (!dateLabel) return place ?? "";
  if (!place || dateLabel.endsWith(` · ${place}`)) return dateLabel;
  return `${dateLabel} · ${place}`;
}
