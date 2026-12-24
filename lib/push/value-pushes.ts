import { addDays } from "@/lib/chart/range";
import { snapshotDateInNewYork } from "@/lib/collection/totals-shared";
import {
  recapCutoff,
  recapReadFrom,
  weekRecap,
  type CardMove,
  type RecapDay,
  type WeekRecap,
} from "@/lib/collection/week-recap";
import { inSendHours } from "./first-scan";
import { FALLBACK_ICON, type PushPayload } from "./payload";
import type { NotificationPrefs } from "./prefs";
import { inQuietHours, localMinutes } from "./quiet-hours";

/**
 * The two pushes about what an account's cards are doing:
 *
 *   Weekly recap   Sunday from 10 AM New York time, once a week:
 *                  "Your collection this week: +$42 (3 cards up)".
 *   Card moved     Any day, at most one per account per day:
 *                  "Your 2024 Prizm Nabers is up 18% this week".
 *
 * Both come from lib/collection/week-recap.ts (the nightly saved card values,
 * never a new price lookup), and both wait for 10 AM to 8 PM in the account's
 * own time zone and for its quiet hours to end. The push sweep runs them.
 * Two Sunday-only sweeps (vercel.json) are there for the recap: 14:00 UTC is
 * 10 AM in New York in daylight time (15:00 UTC is 10 AM the rest of the
 * year), and 21:00 UTC falls inside those hours in Alaska and Hawaii. A
 * row in public.value_push_log is claimed before each send, so a second sweep
 * (or two at once) can never send it again.
 */

export const NEW_YORK = "America/New_York";
/** A card has "moved" at this many percent or more against a week ago, up or down. */
export const MOVED_MIN_PCT = 15;
/** The same card moving the same way is not pushed again inside this many days. */
export const MOVED_REPEAT_DAYS = 7;
/** The recap is due from 10 AM in New York on Sunday. */
export const RECAP_FROM_MINUTES = 10 * 60;
export const RECAP_URL = "/collection?week=1";
/** Accounts looked at per sweep. */
export const VALUE_PUSH_LIMIT = 400;
/** Accounts worked on at once. */
const BATCH = 8;
/** A sweep stops starting new accounts after this long; the next sweep carries on. */
const BUDGET_MS = 30_000;
const LOG_KEEP_DAYS = 60;

/** "face_off" is claimed by lib/push/face-off-push.ts, in the same log. */
export type ValuePushKind = "weekly_recap" | "card_moved" | "face_off";
export type MoveDirection = "up" | "down";

export type ValuePushClaim = {
  userId: string;
  kind: ValuePushKind;
  /** New York date. The recap's Sunday, the day of a card moved push, or the finished Face-off day. */
  sentOn: string;
  cardId: string | null;
  direction: MoveDirection | null;
  at: string;
};

export interface ValuePushStore {
  /** Accounts with a web push subscription or an iPhone device, in a stable order. */
  deviceAccounts(limit: number): Promise<string[]>;
  /** What these accounts were already sent on this date. */
  sentOn(userIds: readonly string[], date: string): Promise<Pick<ValuePushClaim, "userId" | "kind">[]>;
  /** Card moved pushes to these accounts on or after this date. */
  recentMoved(
    userIds: readonly string[],
    since: string,
  ): Promise<Pick<ValuePushClaim, "userId" | "cardId" | "direction">[]>;
  prefs(userId: string): Promise<NotificationPrefs>;
  /** The account's saved card values from one date to another. */
  recapDays(userId: string, from: string, to: string): Promise<RecapDay[]>;
  /** "2024 Prizm Nabers" for a card the account still holds. Null when it is gone or sold. */
  cardLabel(userId: string, cardId: string): Promise<string | null>;
  /**
   * Records the push. True only for the call that wrote the row: false when
   * it was already there or the write failed. Never throws.
   */
  claim(row: ValuePushClaim): Promise<boolean>;
  /** Drops log rows older than this date. */
  prune(before: string): Promise<void>;
}

let newYorkWeekday: Intl.DateTimeFormat | null = null;

/** The New York date when it is Sunday there and 10 AM or later, else null. */
export function recapSunday(now: number): string | null {
  const at = new Date(now);
  if (!isNewYorkSunday(now)) return null;
  const minutes = localMinutes(at, NEW_YORK);
  if (minutes === null || minutes < RECAP_FROM_MINUTES) return null;
  return snapshotDateInNewYork(at);
}

export function isNewYorkSunday(now: number): boolean {
  newYorkWeekday ??= new Intl.DateTimeFormat("en-US", { timeZone: NEW_YORK, weekday: "short" });
  return newYorkWeekday.format(new Date(now)) === "Sun";
}

/** Cards that moved 15% or more against a week ago, the biggest move first. */
export function movedCards(recap: Pick<WeekRecap, "moves">): CardMove[] {
  return recap.moves
    .filter((move) => Math.abs(move.pct) + 1e-9 >= MOVED_MIN_PCT)
    .sort((a, b) => Math.abs(b.pct) - Math.abs(a.pct) || a.cardId.localeCompare(b.cardId));
}

const wholeDollars = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

/**
 * "Your collection this week: +$42 (3 cards up)". Null when the change reads
 * $0 (under 50 cents either way): that week is not sent.
 */
export function recapBody(recap: Pick<WeekRecap, "delta" | "up" | "down">): string | null {
  // Rounded on the size of the change, so 50 cents is $1 both ways (Math.round(-0.5) is 0).
  const dollars = Math.round(Math.abs(recap.delta));
  if (!Number.isFinite(dollars) || dollars === 0) return null;
  const rose = recap.delta > 0;
  const count = rose ? recap.up : recap.down;
  const amount = `${rose ? "+" : "−"}$${wholeDollars.format(dollars)}`;
  const cards = `${count} ${count === 1 ? "card" : "cards"} ${rose ? "up" : "down"}`;
  return `Your collection this week: ${amount} (${cards})`;
}

/** "Your 2024 Prizm Nabers is up 18% this week" */
export function movedBody(label: string, pct: number): string {
  return `Your ${label} is ${pct < 0 ? "down" : "up"} ${Math.round(Math.abs(pct))}% this week`;
}

const NAME_SUFFIX = /^(jr|sr|ii|iii|iv|v)\.?$/i;

/** "2024 Prizm Nabers": the year, the set without its maker, the player's last name. */
export function cardPushLabel(card: {
  year: number | string;
  yearLabel?: string | null;
  set: string;
  player: string;
}): string {
  const year = (card.yearLabel ?? "").trim() || String(card.year);
  const setWords = card.set.trim().split(/\s+/).filter(Boolean);
  const set = (setWords.length > 1 && /^panini$/i.test(setWords[0]!) ? setWords.slice(1) : setWords).join(" ");
  const names = card.player.trim().split(/\s+/).filter(Boolean);
  while (names.length > 1 && NAME_SUFFIX.test(names[names.length - 1]!)) names.pop();
  return [year, set, names[names.length - 1] ?? ""].filter(Boolean).join(" ");
}

function payload(kind: "recap" | "moved", body: string, url: string, tag: string, ts: number): PushPayload {
  return { v: 1, title: "Slabhold", body, tag, url, kind, badge: 0, renotify: true, ts, icon: FALLBACK_ICON };
}

export function recapPayload(body: string, ts: number): PushPayload {
  return payload("recap", body, RECAP_URL, "week-recap", ts);
}

export function movedPayload(cardId: string, body: string, ts: number): PushPayload {
  return payload("moved", body, `/cards/${cardId}`, `card-moved-${cardId}`, ts);
}

export type ValuePushCounts = { checked: number; recap: number; moved: number; skipped: number; failed: number };

type Outcome = "recap" | "moved" | "skipped" | "failed";

/**
 * Looks at every account with a device and sends what is due. Never throws: a
 * missing table or a bad read sends nothing.
 */
export async function runValuePushes(input: {
  store: ValuePushStore;
  deliver: (userId: string, payload: PushPayload) => Promise<{ delivered: number }>;
  now: number;
}): Promise<ValuePushCounts> {
  const { store, now } = input;
  const counts: ValuePushCounts = { checked: 0, recap: 0, moved: 0, skipped: 0, failed: 0 };
  const today = snapshotDateInNewYork(new Date(now));
  const cutoff = recapCutoff(today);
  const sunday = isNewYorkSunday(now);
  const recapDate = recapSunday(now);
  const at = new Date(now).toISOString();

  let accounts: string[];
  const sent = new Set<string>();
  const pushed = new Set<string>();
  try {
    accounts = await store.deviceAccounts(VALUE_PUSH_LIMIT);
    for (const row of await store.sentOn(accounts, today)) sent.add(`${row.userId}:${row.kind}`);
    const since = addDays(today, -(MOVED_REPEAT_DAYS - 1));
    for (const row of await store.recentMoved(accounts, since)) {
      pushed.add(`${row.userId}:${row.cardId}:${row.direction}`);
    }
    await store.prune(addDays(today, -LOG_KEEP_DAYS)).catch(() => undefined);
  } catch {
    return counts;
  }

  async function one(userId: string): Promise<Outcome[]> {
    const prefs = await store.prefs(userId);
    const wantRecap = Boolean(recapDate) && prefs.recap && !sent.has(`${userId}:weekly_recap`);
    // On the recap's Sunday the recap already shows the movers: one push about cards that day.
    const wantMoved = prefs.moved && !sent.has(`${userId}:card_moved`) && !(sunday && prefs.recap);
    if (!wantRecap && !wantMoved) return ["skipped"];
    if (inQuietHours(prefs, new Date(now)) || !inSendHours(prefs.timeZone, now)) return ["skipped"];

    const recap = weekRecap(await store.recapDays(userId, recapReadFrom(cutoff), cutoff), cutoff);
    if (!recap || recap.cards < 1) return ["skipped"];
    const outcomes: Outcome[] = [];

    if (wantRecap && recapDate) {
      const body = recapBody(recap);
      // Claimed first: whatever happens to the send, it never goes out twice.
      if (!body || !(await store.claim({ userId, kind: "weekly_recap", sentOn: recapDate, cardId: null, direction: null, at }))) {
        outcomes.push("skipped");
      } else {
        const result = await input.deliver(userId, recapPayload(body, now));
        outcomes.push(result.delivered > 0 ? "recap" : "failed");
      }
    }

    if (wantMoved) {
      let outcome: Outcome = "skipped";
      for (const move of movedCards(recap)) {
        const direction: MoveDirection = move.pct < 0 ? "down" : "up";
        if (pushed.has(`${userId}:${move.cardId}:${direction}`)) continue;
        const label = await store.cardLabel(userId, move.cardId);
        if (!label) continue;
        if (await store.claim({ userId, kind: "card_moved", sentOn: today, cardId: move.cardId, direction, at })) {
          const result = await input.deliver(userId, movedPayload(move.cardId, movedBody(label, move.pct), now));
          outcome = result.delivered > 0 ? "moved" : "failed";
        }
        break;
      }
      outcomes.push(outcome);
    }
    return outcomes;
  }

  const started = Date.now();
  for (let index = 0; index < accounts.length; index += BATCH) {
    if (Date.now() - started > BUDGET_MS) break;
    const batch = accounts.slice(index, index + BATCH);
    const results = await Promise.allSettled(batch.map((userId) => one(userId)));
    for (const result of results) {
      counts.checked += 1;
      if (result.status === "rejected") {
        counts.failed += 1;
        continue;
      }
      for (const outcome of result.value) counts[outcome] += 1;
    }
  }
  return counts;
}
