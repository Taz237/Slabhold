import { FALLBACK_ICON, type PushPayload } from "./payload";
import { DEFAULT_PREFS, PUSH_TOGGLES, type NotificationPrefs } from "./prefs";
import { inQuietHours, localMinutes } from "./quiet-hours";

/**
 * One push, ever, for a new account with no cards: "Got your cards handy?"
 * The push sweep (11:00, 15:00 and 18:00 UTC) sends it about a day after sign-up,
 * between 10 AM and 8 PM their time. A row in
 * public.first_scan_reminders is claimed before the send, so a second sweep
 * (or two at once) can never send it again.
 */

export const FIRST_SCAN_TITLE = "Got your cards handy?";
export const FIRST_SCAN_BODY = "Scan your first one.";
export const FIRST_SCAN_URL = "/scan";

const HOUR = 60 * 60 * 1000;
/**
 * The sweep runs once a day, so "about a day" is a window: old enough that
 * they've had a day to find their cards, young enough that it's still news.
 * An account in quiet hours on one sweep gets the next one.
 */
export const FIRST_SCAN_MIN_AGE_MS = 20 * HOUR;
export const FIRST_SCAN_MAX_AGE_MS = 72 * HOUR;
/**
 * Only from 10 AM up to 8 PM in the account's own time zone. The sweep runs at
 * 11:00, 15:00 and 18:00 UTC (vercel.json); one outside these hours waits for a later
 * sweep inside the age window.
 */
export const SEND_FROM_MINUTES = 10 * 60;
export const SEND_UNTIL_MINUTES = 20 * 60;

/** Inside 10 AM to 8 PM there. No zone, or one we can't read, counts as New York. */
export function inSendHours(timeZone: string | null | undefined, now: number): boolean {
  const at = new Date(now);
  const minutes = (timeZone ? localMinutes(at, timeZone) : null) ?? localMinutes(at, DEFAULT_PREFS.timeZone);
  return minutes !== null && minutes >= SEND_FROM_MINUTES && minutes < SEND_UNTIL_MINUTES;
}

/** Accounts looked at per sweep. */
export const FIRST_SCAN_LIMIT = 200;

export type FirstScanCandidate = { userId: string; createdAt: string };

export type FirstScanSkip =
  | "too_new"
  | "too_old"
  | "has_cards"
  | "already_sent"
  | "push_off"
  | "all_types_off"
  | "quiet_hours"
  | "outside_hours";

export interface FirstScanStore {
  /** Accounts created in [from, to], oldest first. */
  newAccounts(from: string, to: string, limit: number): Promise<FirstScanCandidate[]>;
  /** Of these, the ones that already had the reminder. */
  alreadySent(userIds: readonly string[]): Promise<Set<string>>;
  cardCount(userId: string): Promise<number>;
  prefs(userId: string): Promise<NotificationPrefs>;
  /** Any web push subscription or iPhone device. */
  hasDevice(userId: string): Promise<boolean>;
  /**
   * Records the reminder for this account. True only for the call that wrote
   * the row: false when it was already there or the write failed. Never throws.
   */
  claim(userId: string, at: string): Promise<boolean>;
}

/** Why this account must not get the reminder now, or null when it may. */
export function firstScanSkip(input: {
  createdAt: string;
  now: number;
  cardCount: number;
  alreadySent: boolean;
  hasDevice: boolean;
  prefs: NotificationPrefs;
}): FirstScanSkip | null {
  if (input.alreadySent) return "already_sent";
  if (input.cardCount > 0) return "has_cards";
  const created = Date.parse(input.createdAt);
  const age = Number.isNaN(created) ? Number.NaN : input.now - created;
  if (!(age >= FIRST_SCAN_MIN_AGE_MS)) return "too_new";
  if (age > FIRST_SCAN_MAX_AGE_MS) return "too_old";
  if (!input.hasDevice) return "push_off";
  // There's no switch of its own: someone who turned every kind of push off wants none.
  if (!PUSH_TOGGLES.some((toggle) => input.prefs[toggle.kind])) return "all_types_off";
  if (inQuietHours(input.prefs, new Date(input.now))) return "quiet_hours";
  if (!inSendHours(input.prefs.timeZone, input.now)) return "outside_hours";
  return null;
}

export function firstScanPayload(ts: number): PushPayload {
  return {
    v: 1,
    title: FIRST_SCAN_TITLE,
    body: FIRST_SCAN_BODY,
    tag: "first-scan",
    url: FIRST_SCAN_URL,
    kind: "reminder",
    badge: 0,
    renotify: false,
    ts,
    icon: FALLBACK_ICON,
  };
}

export type FirstScanCounts = { checked: number; sent: number; skipped: number; failed: number };

/**
 * Looks at recent accounts and sends the reminder to each one that is due.
 * Never throws: a missing table or a bad read sends nothing.
 */
export async function runFirstScanReminders(input: {
  store: FirstScanStore;
  deliver: (userId: string, payload: PushPayload) => Promise<{ delivered: number }>;
  now: number;
}): Promise<FirstScanCounts> {
  const { store, now } = input;
  const counts: FirstScanCounts = { checked: 0, sent: 0, skipped: 0, failed: 0 };
  let accounts: FirstScanCandidate[];
  let sent: Set<string>;
  try {
    accounts = await store.newAccounts(
      new Date(now - FIRST_SCAN_MAX_AGE_MS).toISOString(),
      new Date(now - FIRST_SCAN_MIN_AGE_MS).toISOString(),
      FIRST_SCAN_LIMIT,
    );
    sent = await store.alreadySent(accounts.map((account) => account.userId));
  } catch {
    return counts;
  }
  for (const account of accounts) {
    counts.checked += 1;
    try {
      const skip = firstScanSkip({
        createdAt: account.createdAt,
        now,
        alreadySent: sent.has(account.userId),
        cardCount: await store.cardCount(account.userId),
        hasDevice: await store.hasDevice(account.userId),
        prefs: await store.prefs(account.userId),
      });
      if (skip) {
        counts.skipped += 1;
        continue;
      }
      // Claimed first: whatever happens to the send, it never goes out twice.
      if (!(await store.claim(account.userId, new Date(now).toISOString()))) {
        counts.skipped += 1;
        continue;
      }
      sent.add(account.userId);
      const result = await input.deliver(account.userId, firstScanPayload(now));
      if (result.delivered > 0) counts.sent += 1;
      else counts.failed += 1;
    } catch {
      counts.failed += 1;
    }
  }
  return counts;
}
