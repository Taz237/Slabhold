import { isWideInsertCard } from "@/lib/comps/match";
import { needsDetails, type SportsCard } from "@/lib/types";
import { cardValueHasAmount, shownCardValue } from "@/lib/value/format";
import type { CardValueResult } from "@/lib/value/types";

/**
 * Why a held card shows no price. Only a card we really looked up may say it has no recent sales.
 * - details: something sales are matched on is missing.
 * - number: marked as having no card number. Sales are looked up by number (a few named inserts aside).
 * - few: there is a sale, too little to price an auto or a low-numbered card on.
 * - none: looked up, and nothing recent matched.
 * - checking: not looked up yet, or the last try didn't finish.
 */
export type UnpricedReason = "details" | "number" | "few" | "none" | "checking";

export function unpricedReason(card: SportsCard, value: CardValueResult | undefined): UnpricedReason | null {
  if (shownCardValue(card, value) != null) return null;
  if (cardValueHasAmount(value)) return "few";
  if (needsDetails(card)) return "details";
  // Marked as having no number: only a named insert is looked up without one.
  if (card.noNumber && !isWideInsertCard(card)) return "number";
  if (value?.matchedAt && (value.status === "no_sales" || value.status === "stale")) return "none";
  return "checking";
}

export type Unpriced = { line: string; title: string; detail: string };

const many = (count: number, total: number, one: string, more: string) =>
  total === 1 ? `This card ${one}` : count === 1 ? `1 of ${total} cards ${one}` : `${count} of ${total} cards ${more}`;

/** The words for a collection where no held card has a price. Something they can fix comes first. */
export function unpricedCollection(cards: readonly SportsCard[], values: ReadonlyMap<string, CardValueResult>): Unpriced | null {
  if (cards.length === 0) return null;
  const count: Record<UnpricedReason, number> = { details: 0, number: 0, few: 0, none: 0, checking: 0 };
  for (const card of cards) {
    const reason = unpricedReason(card, values.get(card.id));
    if (!reason) return null;
    count[reason] += 1;
  }
  const total = cards.length;
  if (count.details) {
    return {
      line: many(count.details, total, "needs a detail", "need a detail"),
      title: "One more detail",
      detail: "Tap a card marked Needs and fill it in, so we can match its sales.",
    };
  }
  if (count.checking) {
    return { line: "Checking for sales", title: "Checking for sales", detail: "Prices show up here as we find them." };
  }
  if (count.number) {
    return {
      line: many(count.number, total, "has no number", "have no number"),
      title: "No number to look up",
      detail: "We find sales by card number, so we can't price these yet.",
    };
  }
  if (count.few) {
    return {
      line: "Not enough sales yet",
      title: "Waiting on one more sale",
      detail: "One low sale isn't enough to price an auto or a low-numbered card.",
    };
  }
  return {
    line: total === 1 ? "No recent sales of this card" : `No recent sales of these ${total} cards`,
    title: "Waiting on a sale",
    detail: "We keep checking. When a card like yours sells, its price shows up here.",
  };
}
