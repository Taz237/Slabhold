import { suggestedPlayer } from "@/lib/cards/name-fix";
import { INDEXED_DIRECTORY } from "@/lib/players/directory";
import { plainSetName } from "./seller-names";
import type { MatchCard } from "./match";

const SPORTS = ["basketball", "football", "baseball", "hockey", "soccer"];

function agrees(name: string, setBrand: string, sport: string | undefined): boolean {
  const said = new Set(name.toLowerCase().split(/[^a-z0-9]+/));
  const saved = sport?.trim().toLowerCase();
  if (saved && SPORTS.includes(saved) && SPORTS.some((word) => word !== saved && said.has(word))) return false;
  const set = setBrand.toLowerCase().split(/[^a-z0-9]+/).filter((word) => word && word !== "panini");
  // Text that names no set at all has nothing to disagree with.
  return !SET_NAMED.test(name) || set.every((word) => said.has(word));
}

const SET_NAMED = /\b(?:topps|bowman|donruss|prizm|select|optic|mosaic|chrome|finest|upper deck|fleer|leaf|score|noir|contenders|phoenix)\b/i;

/**
 * The saved card as a price lookup should read it. Some were saved with a whole listing title as the
 * player ("2025-26 Topps Finest Arrivals #A-3 VJ Edgecombe /25"), which searched for "/25". When
 * that text spells out one player and agrees with everything else saved (suggestedPlayer), the
 * lookup uses the player. When it doesn't, nothing changes: a guess could price another card. Never
 * saved, and never when the text names another set or sport ("Topps" on a Topps Chrome). Loads the player list, so it is for the server only.
 */
export function asLookupCard<T extends Pick<MatchCard, "playerName" | "year" | "yearLabel" | "setBrand" | "cardNumber" | "parallel" | "serialRun" | "isAuto" | "isRelic" | "sport">>(card: T): T {
  const setBrand = plainSetName(card.setBrand);
  const player = !agrees(card.playerName, setBrand, card.sport) ? null : suggestedPlayer(card.playerName, INDEXED_DIRECTORY, {
    setBrand: card.setBrand,
    parallel: card.parallel ?? "",
    yearLabel: (card.yearLabel ?? "").trim() || String(card.year || ""),
    cardNumber: card.cardNumber ?? "",
    serialRun: card.serialRun,
    isAuto: card.isAuto,
    isRelic: card.isRelic,
  });
  return { ...card, setBrand, ...(player ? { playerName: player } : {}) };
}
