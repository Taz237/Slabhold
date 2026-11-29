/**
 * Home's "Got your cards handy?" banner, for an account with no cards yet.
 *
 * Never on the visit they signed up in: only from the next session (a new
 * tab or a fresh app launch). At most 2 times in total, on 2 different days.
 * Scan or X hides it for good, and so does a first card.
 *
 * Pure, with storage passed in. components/home/first-scan-banner.tsx reads it.
 */

export const NUDGE_MAX_SHOWS = 2;
/** This tab's or app launch's id. sessionStorage, so a new session gets a new one. */
export const NUDGE_SESSION_KEY = "slabhold.scanNudge.session";

export function scanNudgeKey(userId: string): string {
  return `slabhold.scanNudge.${userId}`;
}

export type NudgeState = {
  /** The session we first saw this account in. Never shows there. */
  firstSession: string | null;
  /** Local days it showed on, "YYYY-MM-DD". */
  days: string[];
  /** The session it last showed in, so it stays up for the rest of that visit. */
  shownSession: string | null;
  /** Scanned, dismissed, or got a card: never again. */
  done: boolean;
};

export const EMPTY_NUDGE: NudgeState = { firstSession: null, days: [], shownSession: null, done: false };

export function parseNudgeState(raw: string | null): NudgeState {
  if (!raw) return { ...EMPTY_NUDGE, days: [] };
  try {
    const value = JSON.parse(raw) as Partial<NudgeState> | null;
    if (!value || typeof value !== "object") return { ...EMPTY_NUDGE, days: [] };
    return {
      firstSession: typeof value.firstSession === "string" ? value.firstSession : null,
      days: Array.isArray(value.days) ? value.days.filter((day): day is string => typeof day === "string") : [],
      shownSession: typeof value.shownSession === "string" ? value.shownSession : null,
      done: value.done === true,
    };
  } catch {
    return { ...EMPTY_NUDGE, days: [] };
  }
}

/** "YYYY-MM-DD" in the device's own time zone. */
export function localDay(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/**
 * One look at Home. Says whether the banner shows and what to store. Calling
 * it again in the same session gives the same answer and stores nothing new.
 */
export function nudgeStep(
  state: NudgeState,
  input: { sessionId: string; today: string; cardCount: number },
): { show: boolean; next: NudgeState } {
  if (state.done) return { show: false, next: state };
  // A first card ends it for good, even if that card is deleted later.
  if (input.cardCount > 0) return { show: false, next: { ...state, done: true } };
  if (!state.firstSession) return { show: false, next: { ...state, firstSession: input.sessionId } };
  if (state.firstSession === input.sessionId) return { show: false, next: state };
  if (state.shownSession === input.sessionId) return { show: true, next: state };
  if (state.days.length >= NUDGE_MAX_SHOWS || state.days.includes(input.today)) return { show: false, next: state };
  return {
    show: true,
    next: { ...state, days: [...state.days, input.today], shownSession: input.sessionId },
  };
}

type KeyValue = Pick<Storage, "getItem" | "setItem">;

/** This session's id, made on first use. Null when storage is blocked. */
export function nudgeSessionId(session: KeyValue, makeId: () => string): string | null {
  try {
    const existing = session.getItem(NUDGE_SESSION_KEY);
    if (existing) return existing;
    const id = makeId();
    session.setItem(NUDGE_SESSION_KEY, id);
    return session.getItem(NUDGE_SESSION_KEY) === id ? id : null;
  } catch {
    return null;
  }
}

/**
 * Reads, steps and saves. Blocked storage never shows the banner: with no
 * memory, it could show every visit.
 */
export function checkScanNudge(input: {
  userId: string;
  cardCount: number;
  local: KeyValue;
  session: KeyValue;
  now: Date;
  makeId: () => string;
}): boolean {
  const sessionId = nudgeSessionId(input.session, input.makeId);
  if (!sessionId) return false;
  try {
    const key = scanNudgeKey(input.userId);
    const raw = input.local.getItem(key);
    const { show, next } = nudgeStep(parseNudgeState(raw), {
      sessionId,
      today: localDay(input.now),
      cardCount: input.cardCount,
    });
    const text = JSON.stringify(next);
    if (text !== raw) input.local.setItem(key, text);
    // Shown only once it's remembered, so it can't show more than twice.
    return show && input.local.getItem(key) === text;
  } catch {
    return false;
  }
}

/** Scan or X: never again. */
export function endScanNudge(userId: string, local: KeyValue): void {
  try {
    const key = scanNudgeKey(userId);
    local.setItem(key, JSON.stringify({ ...parseNudgeState(local.getItem(key)), done: true }));
  } catch {
    // Storage blocked: the banner hides for this visit, and it never showed without storage anyway.
  }
}
