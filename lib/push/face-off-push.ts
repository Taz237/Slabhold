import { calledLine, callsOf, finishedFaceOffDay, ownWin, picksLine, resultsPath, type ResultPair } from "@/lib/face-off/results";
import { inSendHours } from "./first-scan";
import { FALLBACK_ICON, type PushPayload } from "./payload";
import type { NotificationPrefs } from "./prefs";
import { inQuietHours } from "./quiet-hours";
import type { ValuePushStore } from "./value-pushes";

/**
 * One push about a finished day of Face-off, at most one a day per account:
 *
 *   Your card won   "Your Anthony Davis won" / "8 of 11 picks in yesterday's Face-off."
 *   You played      "You called 4 of 5" / "Yesterday's Face-off results are in. Today's five are up."
 *
 * A card that lost is never a push, and neither is a day where nothing they did counted (a pair
 * counts from three picks). It goes out from 10 AM to 8 PM in the account's own time zone, outside
 * quiet hours. A row in public.value_push_log is claimed before the send, keyed by the finished
 * day, so a second sweep can never send it again.
 */

export const FACE_OFF_PUSH_LIMIT = 400;
const BATCH = 8;
/** A sweep stops starting new accounts after this long; the next sweep carries on. */
const BUDGET_MS = 12_000;

/** Everyone who had a part in the day: their own cards and picks, by account. */
export type FaceOffDayParts = ReadonlyMap<string, readonly ResultPair[]>;

export interface FaceOffPushStore extends Pick<ValuePushStore, "deviceAccounts" | "sentOn" | "prefs" | "claim"> {
  /** The finished day's pairs, each as that account sees it. Only accounts with a card or a pick in it. */
  dayParts(day: string): Promise<FaceOffDayParts>;
}

/** What to say, or null when there is nothing worth a push. */
export function faceOffMessage(pairs: readonly ResultPair[]): { title: string; body: string } | null {
  const mine = ownWin(pairs);
  if (mine) {
    return { title: `Your ${mine.pair[mine.side].player} won`, body: `${picksLine(mine.pair.votes, mine.side)} in yesterday's Face-off. Today's five are up.` };
  }
  const { called, counted } = callsOf(pairs);
  if (counted === 0) return null;
  // Called none: say the results are in and leave the rest for the page.
  if (called === 0) return { title: "Yesterday's Face-off results are in", body: "See which cards won. Today's five are up." };
  return { title: calledLine(called, counted), body: "Yesterday's Face-off results are in. Today's five are up." };
}

export function faceOffPayload(day: string, message: { title: string; body: string }, ts: number): PushPayload {
  return { v: 1, ...message, tag: "face-off", url: resultsPath(day), kind: "face_off", badge: 0, renotify: true, ts, icon: FALLBACK_ICON };
}

export type FaceOffPushCounts = { checked: number; sent: number; skipped: number; failed: number };

/** Sends what is due. Never throws: a missing table or a bad read sends nothing. */
export async function runFaceOffPushes(input: {
  store: FaceOffPushStore;
  deliver: (userId: string, payload: PushPayload) => Promise<{ delivered: number }>;
  now: number;
}): Promise<FaceOffPushCounts> {
  const { store, now } = input;
  const counts: FaceOffPushCounts = { checked: 0, sent: 0, skipped: 0, failed: 0 };
  const day = finishedFaceOffDay(new Date(now));
  const at = new Date(now).toISOString();
  let due: { userId: string; message: { title: string; body: string } }[];
  try {
    const parts = await store.dayParts(day);
    // Nobody had a part in it, or nothing counted: no other read.
    const news = new Map([...parts].flatMap(([userId, pairs]) => { const message = faceOffMessage(pairs); return message ? [[userId, message] as const] : []; }));
    if (news.size === 0) return counts;
    const accounts = (await store.deviceAccounts(FACE_OFF_PUSH_LIMIT)).filter((userId) => news.has(userId));
    const sent = new Set((await store.sentOn(accounts, day)).filter((row) => row.kind === "face_off").map((row) => row.userId));
    due = accounts.filter((userId) => !sent.has(userId)).map((userId) => ({ userId, message: news.get(userId)! }));
  } catch {
    return counts;
  }

  async function one({ userId, message }: (typeof due)[number]): Promise<"sent" | "skipped" | "failed"> {
    const prefs: NotificationPrefs = await store.prefs(userId);
    if (!prefs.faceOff || inQuietHours(prefs, new Date(now)) || !inSendHours(prefs.timeZone, now)) return "skipped";
    // Claimed first: whatever happens to the send, it never goes out twice.
    if (!(await store.claim({ userId, kind: "face_off", sentOn: day, cardId: null, direction: null, at }))) return "skipped";
    return (await input.deliver(userId, faceOffPayload(day, message, now))).delivered > 0 ? "sent" : "failed";
  }

  const started = Date.now();
  for (let index = 0; index < due.length; index += BATCH) {
    if (Date.now() - started > BUDGET_MS) break;
    for (const result of await Promise.allSettled(due.slice(index, index + BATCH).map(one))) {
      counts.checked += 1;
      counts[result.status === "fulfilled" ? result.value : "failed"] += 1;
    }
  }
  return counts;
}
