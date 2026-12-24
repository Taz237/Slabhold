import { deliverToUser, flushForActor, logCounts, sweepTails, type Dispatcher } from "./dispatch";
import { runFaceOffPushes, type FaceOffPushStore } from "./face-off-push";
import { runFirstScanReminders, type FirstScanStore } from "./first-scan";
import { runValuePushes, type ValuePushStore } from "./value-pushes";

/** The route has 60 seconds. Yesterday's Face-off results run last and start nothing new past this. */
const FACE_OFF_BY_MS = 45_000;

/** An actor id that matches nothing: only the overdue sweep claims rows. */
const NO_ACTOR = "00000000-0000-0000-0000-000000000000";

/**
 * The push cron (11:00, 15:00 and 18:00 UTC, plus 14:00 and 21:00 UTC on Sundays). With push on: overdue rows, trailing summaries, the
 * 7-day prune, the one-time first-scan reminder, the weekly recap and card moved pushes, then yesterday's Face-off results. Without VAPID keys but with the service role, the outbox
 * triggers still fill private.push_outbox, so it only prunes and sends
 * nothing. Without the service role it does nothing.
 */
export async function runPushSweep(input: {
  dispatcher: Dispatcher | null;
  prune: (() => Promise<void>) | null;
  /** The one-time first-scan reminder. Left out, it doesn't run. */
  firstScan?: FirstScanStore | null;
  /** The weekly recap and card moved pushes. Left out, they don't run. */
  valuePushes?: ValuePushStore | null;
  /** Yesterday's Face-off results. Left out, they don't run. */
  faceOff?: FaceOffPushStore | null;
}): Promise<Record<string, unknown>> {
  const { dispatcher } = input;
  const started = Date.now();
  if (!dispatcher) {
    if (!input.prune) return { ok: true, available: false };
    await input.prune();
    return { ok: true, available: false, pruned: true };
  }
  const { counts } = await flushForActor(dispatcher, NO_ACTOR);
  await sweepTails(dispatcher, counts);
  await dispatcher.store.prune();
  logCounts("sweep", counts);
  const firstScan = input.firstScan
    ? await runFirstScanReminders({
        store: input.firstScan,
        deliver: (userId, payload) => deliverToUser(dispatcher, userId, payload, payload.ts),
        now: dispatcher.now?.() ?? Date.now(),
      })
    : null;
  const valuePushes = input.valuePushes
    ? await runValuePushes({
        store: input.valuePushes,
        deliver: (userId, payload) => deliverToUser(dispatcher, userId, payload, payload.ts),
        now: dispatcher.now?.() ?? Date.now(),
      })
    : null;
  const faceOff = input.faceOff
    ? await runFaceOffPushes({
        store: input.faceOff,
        deliver: (userId, payload) => deliverToUser(dispatcher, userId, payload, payload.ts),
        now: dispatcher.now?.() ?? Date.now(),
        budgetMs: FACE_OFF_BY_MS - (Date.now() - started),
      })
    : null;
  return {
    ok: true,
    ...counts,
    pruned: true,
    ...(firstScan ? { firstScan } : {}),
    ...(valuePushes ? { valuePushes } : {}),
    ...(faceOff ? { faceOff } : {}),
  };
}
