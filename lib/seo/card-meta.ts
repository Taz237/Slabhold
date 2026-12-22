import { tidyName } from "@/lib/cards/tidy-name";
import { money } from "@/lib/format";

type SeoCard = {
  playerName?: string | null;
  year?: number | null;
  yearLabel?: string | null;
  setBrand?: string | null;
  parallel?: string | null;
  grade?: string | null;
};

/** "2024 Panini Prizm Malik Nabers PSA 10". A parallel is named unless it is the base card. */
export function cardSeoName(card: SeoCard): string {
  const year = (card.yearLabel || (card.year ? String(card.year) : "")).trim();
  const parallel = (card.parallel || "").trim();
  return [
    year,
    (card.setBrand || "").trim(),
    tidyName(card.playerName),
    parallel && parallel.toLowerCase() !== "base" ? parallel : "",
    (card.grade || "").trim(),
  ]
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ");
}

function saleDate(soldAt: string): string {
  const date = new Date(`${soldAt.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

/**
 * Page title and description for a public card page. `name` is null for a
 * private or missing card, which returns null: no name and no price.
 * `latestSale` is the newest row from the card's own Recent sales.
 */
export function cardSeoMeta(input: {
  name: string | null | undefined;
  latestSale: { priceCents: number; soldAt: string } | null | undefined;
}): { title: string; description: string } | null {
  const name = input.name?.trim();
  if (!name) return null;
  const sale = input.latestSale;
  const hasPrice = Boolean(sale && Number.isFinite(sale.priceCents) && sale.priceCents > 0);
  let description = `${name}. See this card on Slabhold.`;
  if (sale && hasPrice) {
    const when = saleDate(sale.soldAt);
    const sold = `Last sold for ${money(sale.priceCents / 100)}${when ? ` on ${when}` : ""}.`;
    description = `${name}. ${sold} See recent sold prices on Slabhold.`;
  }
  return { title: `${name} | Slabhold`, description };
}
