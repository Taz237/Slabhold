import type { MatchCard } from "./match";

/**
 * The few words-and-numbers helpers every page needs. They live apart from match.ts so a page that
 * only names a card doesn't send the whole price matcher to the phone.
 */

export function normalizeCardNumber(value: string | undefined | null): string {
  return (value ?? "").replace(/^#/, "").trim().toUpperCase();
}

export function yearLabelOf(card: Pick<MatchCard, "playerName" | "year" | "yearLabel" | "setBrand" | "cardNumber">): string {
  const label = (card.yearLabel ?? "").trim();
  if (label) return label;
  if (card.year > 0) return String(card.year);
  return "";
}

/**
 * Manufacturer words dropped from a set name so "Select" and "Panini Select"
 * share one identity. card_identity_key() in SQL must list the same words.
 */
export const SET_MANUFACTURER_WORDS = ["panini"] as const;

export function normalizeSetToken(value: string): string {
  let token = value.toLowerCase();
  for (const word of SET_MANUFACTURER_WORDS) {
    token = token.replace(new RegExp(`\\b${word}\\b`, "g"), "");
  }
  return token.replace(/\s+/g, " ").trim();
}

export function setMatchPhrase(setBrand?: string): string {
  const raw = (setBrand ?? "").trim();
  if (!raw) return "";
  const withoutPanini = normalizeSetToken(raw);
  return withoutPanini || raw.toLowerCase();
}
