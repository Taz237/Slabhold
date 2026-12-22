import { suggestedPlayer } from "@/lib/cards/name-fix";
import { INDEXED_DIRECTORY } from "@/lib/players/directory";
import { plainSetName } from "./seller-names";
import type { MatchCard } from "./match";

/**
 * The saved card as a price lookup should read it. Some were saved with a whole listing title as the
 * player ("2025-26 Topps Finest Arrivals #A-3 VJ Edgecombe /25"), which searched for "/25". When
 * that text spells out one player and agrees with everything else saved (suggestedPlayer), the
 * lookup uses the player. When it doesn't, nothing changes: a guess could price another card. Never
 * saved. Loads the player list, so it is for the server only.
 */
export function asLookupCard<T extends Pick<MatchCard, "playerName" | "year" | "yearLabel" | "setBrand" | "cardNumber" | "parallel" | "serialRun" | "isAuto" | "isRelic">>(card: T): T {
  const player = suggestedPlayer(card.playerName, INDEXED_DIRECTORY, {
    setBrand: card.setBrand,
    parallel: card.parallel ?? "",
    yearLabel: (card.yearLabel ?? "").trim() || String(card.year || ""),
    cardNumber: card.cardNumber ?? "",
    serialRun: card.serialRun,
    isAuto: card.isAuto,
    isRelic: card.isRelic,
  });
  return { ...card, setBrand: plainSetName(card.setBrand), ...(player ? { playerName: player } : {}) };
}
