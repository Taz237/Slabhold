import { recentSalesLine } from "@/components/card-page/value-head";
import { soldBeside } from "@/lib/value/last-sold-place";
import type { PriceRead } from "@/lib/value/price-fallback";

/**
 * The signed-out card page's line under the price. A last sale always has a
 * span, and that span replaces the note, so the marketplace is added after
 * the date the same way the signed-in value line does.
 */
export function publicValueLine(input: {
  sample: boolean;
  priceRead: PriceRead | null;
  note?: string | null;
  spanLabel: string;
  count: number;
  rough: boolean;
}): string {
  const { priceRead } = input;
  const storedLine = input.sample
    ? "Sample estimate"
    : priceRead?.kind === "estimate" || priceRead?.kind === "range" || priceRead?.kind === "last_sale"
      ? recentSalesLine(input.count, {
          rough: input.rough,
          note: input.note,
          span: input.spanLabel,
        })
      : (input.note ?? "");
  return !input.sample && input.spanLabel && priceRead?.kind === "last_sale"
    ? soldBeside(storedLine, priceRead.marketplace)
    : storedLine;
}
