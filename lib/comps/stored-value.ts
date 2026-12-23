import { cardValueHasAmount } from "@/lib/value/format";
import type { CardValueResult } from "@/lib/value/types";

/**
 * Dollar amount from a card_values row written by sharedCompValue.
 * No number unless that run kept at least one matching sale.
 */
export function amountFromStoredCompValue(
  value: CardValueResult | null | undefined,
): number | null {
  if (!cardValueHasAmount(value)) return null;
  return value.median;
}
