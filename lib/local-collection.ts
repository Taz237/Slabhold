import { loadCollection, saveCollection } from "./storage";
import type { SportsCard } from "./types";

/**
 * The cards of an app with no database behind it (local mode): what this browser saved, or the made-up
 * samples the first time. Only local mode calls this. A real collector is never shown a sample as theirs,
 * and the samples load on their own, so no page carries them.
 */
export async function localCollection(): Promise<SportsCard[]> {
  const stored = loadCollection();
  if (stored) return stored;
  const { SEED_CARDS } = await import("./seed");
  try {
    saveCollection(SEED_CARDS);
  } catch {
    // Blocked storage: they are still shown for this visit.
  }
  return SEED_CARDS;
}
