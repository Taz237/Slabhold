import type { SupabaseClient } from "@supabase/supabase-js";
import type { SportsCard } from "@/lib/types";

/** A read ahead that hangs is given up on after this, for a fresh one. */
export const EARLY_CARDS_WAIT_MS = 4000;

type Started = { userId: string; cards: SportsCard[] };

export type EarlyCards = {
  /** Starts the read, once. Never throws; a failed read is simply not there. */
  start: () => void;
  /** The cards read ahead for this account, or null (none started, another account, or it failed). Good once. */
  take: (userId: string) => Promise<SportsCard[] | null>;
};

/**
 * Reads the signed-in collector's cards while the feed is still loading.
 * The session is already on the phone, so nothing about the feed is needed
 * to know whose cards to read; waiting for it held Collection back on every
 * cold open. Used once: every later read is a fresh one.
 */
export function earlyCards(
  loadClient: () => Promise<SupabaseClient | null>,
  readCards: (client: SupabaseClient, userId: string) => Promise<SportsCard[]>,
  waitMs = EARLY_CARDS_WAIT_MS,
): EarlyCards {
  let started: Promise<Started | null> | null = null;
  let spent = false;

  async function read(): Promise<Started | null> {
    const client = await loadClient();
    const userId = (await client?.auth.getSession())?.data.session?.user.id;
    return client && userId ? { userId, cards: await readCards(client, userId) } : null;
  }

  return {
    start() {
      if (started || spent) return;
      started = read().catch(() => null);
    },
    async take(userId) {
      if (!started || spent) return null;
      spent = true;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const gaveUp = new Promise<null>((resolve) => (timer = setTimeout(() => resolve(null), waitMs)));
      const got = await Promise.race([started, gaveUp]);
      clearTimeout(timer);
      started = null;
      return got?.userId === userId ? got.cards : null;
    },
  };
}
