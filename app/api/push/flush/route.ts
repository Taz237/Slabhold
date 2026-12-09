import { after } from "next/server";
import { consumeRateLimit } from "@/lib/comps/rate-limit";
import { deliverToUser, flushForActor, logCounts, runTailsWhenDue, sweepTails, type Dispatcher } from "@/lib/push/dispatch";
import { followedPostStore, pruneFollowedPostLog } from "@/lib/push/followed-post-store";
import { runFollowedPostAlerts } from "@/lib/push/followed-posts";
import { UNAVAILABLE, gateFlush } from "@/lib/push/handlers";
import { crossSiteRejection } from "@/lib/push/origin";
import { pushDispatcher, requestUserId } from "@/lib/push/server";
import { createSupabaseAdmin } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const maxDuration = 60;

/** How long after() may wait for a trailing summary's window to close. */
const TAIL_BUDGET_MS = 48_000;

/**
 * The caller just posted: tell their followers (lib/push/followed-posts.ts).
 * It finds nothing to do after a like, reply, repost or DM. Never throws.
 */
async function alertFollowers(dispatcher: Dispatcher, userId: string, prune: boolean) {
  try {
    const admin = createSupabaseAdmin();
    if (!admin) return;
    const now = dispatcher.now?.() ?? Date.now();
    const counts = await runFollowedPostAlerts({
      store: followedPostStore(admin),
      deliver: (recipientId, payload) => deliverToUser(dispatcher, recipientId, payload, now),
      authorId: userId,
      now,
    });
    // Counts only: never ids or text.
    if (counts.checked > 0) console.info("[push] followed post", counts);
    if (prune) await pruneFollowedPostLog(admin, now);
  } catch (error) {
    console.warn("[push] followed post failed:", error instanceof Error ? error.message : "unknown");
  }
}

/**
 * Fired (and forgotten) by the actor's app after a follow, like, reply,
 * repost, post or DM. Takes no ids: it sends the caller's own pending outbox
 * rows from the last 10 minutes, sweeps a few overdue ones, alerts the
 * caller's followers when the caller just posted, then waits in after() to
 * send any trailing summary once its minute is up.
 */
export async function POST(request: Request) {
  const dispatcher = pushDispatcher();
  if (!dispatcher) return Response.json(UNAVAILABLE.body, { status: UNAVAILABLE.status });
  const forbidden = crossSiteRejection(request);
  if (forbidden) return forbidden;
  const userId = await requestUserId(request);
  const gate = await gateFlush({ available: true, userId, consume: consumeRateLimit });
  if (gate.run && userId) {
    after(async () => {
      try {
        const { counts, tails } = await flushForActor(dispatcher, userId);
        await sweepTails(dispatcher, counts);
        const prune = Math.random() < 0.05;
        if (prune) await dispatcher.store.prune();
        logCounts("flush", counts);
        await alertFollowers(dispatcher, userId, prune);
        if (tails.length) logCounts("tail", await runTailsWhenDue(dispatcher, tails, TAIL_BUDGET_MS));
      } catch (error) {
        console.warn("[push] flush failed:", error instanceof Error ? error.message : "unknown");
      }
    });
  }
  return Response.json(gate.body, { status: gate.status });
}
