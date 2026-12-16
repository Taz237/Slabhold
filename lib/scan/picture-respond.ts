import { pictureAnswerFromCardSight } from "./cardsight";
import { jpegWithoutPhotoMemory, readPhotoMemory, type PhotoMemoryWire } from "./photo-memory/wire";
import { HASH_MATCH_MAX_DISTANCE, isPhotoHash } from "./photo-hash";
import { scanFeedbackFrom, type PictureAnswer, type PictureCard, type ScanFeedback } from "./picture";

/**
 * The picture match's two routes, pure so they are tested without a network or a database:
 *   POST /api/scan/identify  the front photo and its fingerprint in; the card it is, out;
 *   POST /api/scan/feedback  the card a collector confirmed for a photo's fingerprint.
 *
 * identify, in order, and each step only when the one before gave nothing:
 *   1. Memory. A card collectors already confirmed for a photo this close is the answer. No call.
 *   2. CardSight, when its key is set and this month's calls are under the stop line.
 *   3. Nothing ("none"): the phone reads the card's text, exactly as before.
 * Every failure (no key, no table, a timeout, an error, an over-limit answer) is "none". A scan
 * never breaks because the picture match is down.
 *
 * The photo is passed on and forgotten: it is never stored, and neither is CardSight's response.
 * Only the collector's own confirmed answer is ever saved (feedback).
 */

/** CardSight's no-cost plan is 750 calls a calendar month. At this many, no more calls are made until next month. */
export const CARDSIGHT_MONTHLY_STOP = 750;
/** Past this many calls in the month, admins see the notice. */
export const CARDSIGHT_MONTHLY_NOTICE = 700;
/** How long one CardSight call may take before the text reader takes over. */
export const CARDSIGHT_TIMEOUT_MS = 8000;
/** Admins only. Nothing here upgrades anything: a person decides. */
export const CARDSIGHT_NOTICE = "CardSight no-cost scans almost used up (750/month). Upgrade is $14.95/month. Ask Donnie.";
/** The phone sends about 1024px on the long side as a JPEG: well under this. */
export const MAX_PHOTO_BYTES = 3 * 1024 * 1024;

const PRIVATE = { "Cache-Control": "private, no-store" };
const RATE_MESSAGE = "You're scanning quickly. Try again in a few minutes";

type Gate = {
  enabled: () => boolean;
  userId: () => Promise<string | null>;
  allow: (userId: string) => Promise<boolean>;
};

export type IdentifyRouteDeps = Gate & {
  isAdmin: (userId: string) => boolean;
  /** CARDSIGHT_API_KEY, read on the server. "" when it isn't set: no call is made. */
  apiKey: () => string;
  /** The card collectors confirmed for a photo within this many bits. Null: none, or the table isn't there yet. */
  remember: (hash: string, maxDistance: number) => Promise<PictureCard | null>;
  /**
   * The card whose stored photo lines up with this one. Null: none, not sure, or the columns
   * are not there yet. Absent until the server is ready to try it.
   */
  rememberAligned?: (memory: PhotoMemoryWire, player: string) => Promise<PictureCard | null>;
  /**
   * Adds this call to the month's count before it is made. The new count, "stop" when the month
   * is at the limit, or "unavailable" when it couldn't be counted (the table isn't there yet).
   * Only a number lets the call go out.
   */
  count: (month: string, limit: number) => Promise<number | "stop" | "unavailable">;
  /** One call to CardSight. Their JSON body. Throws on any failure or a non-200 answer. */
  ask: (image: Blob, apiKey: string, signal: AbortSignal) => Promise<unknown>;
  now: () => number;
  timeoutMs?: number;
  /** Counts only, for the server log. Never the key, the photo or the answer. */
  log?: (event: { source: "memory" | "cardsight" | "none"; reason?: string; calls?: number; ms?: number }) => void;
};

/** The first day of the UTC month `now` is in, as a date: the counter's key. */
export function cardSightMonth(now: number): string {
  const date = new Date(now);
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-01`;
}

async function gate(deps: Gate, signedOut: string): Promise<{ userId: string } | Response> {
  if (!deps.enabled()) return Response.json({ error: "Not found" }, { status: 404 });
  const userId = await deps.userId();
  if (!userId) return Response.json({ error: signedOut }, { status: 401 });
  if (!(await deps.allow(userId))) return Response.json({ error: RATE_MESSAGE }, { status: 429, headers: PRIVATE });
  return { userId };
}

/** The call, or a rejection once the time is up. The call itself is told to stop too. */
function withTimeout<T>(run: (signal: AbortSignal) => Promise<T>, ms: number): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error("timeout"));
    }, ms);
  });
  return Promise.race([run(controller.signal), late]).finally(() => clearTimeout(timer));
}

export async function respondIdentify(request: Request, deps: IdentifyRouteDeps): Promise<Response> {
  const gated = await gate(deps, "Log in to scan cards");
  if (gated instanceof Response) return gated;
  const form = await request.formData().catch(() => null);
  const image = form?.get("image");
  if (!(image instanceof Blob) || image.size === 0) return Response.json({ error: "A photo is required" }, { status: 400 });
  if (image.size > MAX_PHOTO_BYTES) return Response.json({ error: "That photo is too large" }, { status: 413 });
  const hash = form?.get("hash");
  const playerField = form?.get("player");
  const player = typeof playerField === "string" ? playerField.trim().slice(0, 80) : "";
  let embedded: PhotoMemoryWire | null = null;
  let askImage: Blob = image;
  try {
    const bytes = new Uint8Array(await image.arrayBuffer());
    embedded = readPhotoMemory(bytes);
    const clean = jpegWithoutPhotoMemory(bytes);
    if (clean) {
      const copy = new ArrayBuffer(clean.byteLength);
      new Uint8Array(copy).set(clean);
      askImage = new Blob([copy], { type: image.type || "image/jpeg" });
    }
  } catch {
    embedded = null;
    askImage = image;
  }
  const started = deps.now();
  const answer = (body: PictureAnswer, notice = false) => Response.json(notice ? { ...body, notice: CARDSIGHT_NOTICE } : body, { headers: PRIVATE });

  // 1. Memory first: a card collectors already confirmed for this photo costs no call.
  if (isPhotoHash(hash)) {
    const card = await deps.remember(hash, HASH_MATCH_MAX_DISTANCE).catch(() => null);
    if (card) {
      deps.log?.({ source: "memory" });
      return answer({ source: "memory", card });
    }
    // A new angle misses the fingerprint. Line the photos up when we have a record to line up.
    if (embedded && deps.rememberAligned) {
      const aligned = await deps.rememberAligned(embedded, player).catch(() => null);
      if (aligned) {
        deps.log?.({ source: "memory" });
        return answer({ source: "memory", card: aligned });
      }
    }
  }

  // 2. CardSight, only with a key and only while the month's calls can be counted and are under the stop line.
  const apiKey = deps.apiKey().trim();
  if (!apiKey) {
    deps.log?.({ source: "none", reason: "no-key" });
    return answer({ source: "none" });
  }
  const counted = await deps.count(cardSightMonth(started), CARDSIGHT_MONTHLY_STOP).catch(() => "unavailable" as const);
  const notice = deps.isAdmin(gated.userId) && (counted === "stop" || (typeof counted === "number" && counted > CARDSIGHT_MONTHLY_NOTICE));
  if (typeof counted !== "number") {
    deps.log?.({ source: "none", reason: counted });
    return answer({ source: "none" }, notice);
  }
  let body: unknown;
  try {
    body = await withTimeout((signal) => deps.ask(askImage, apiKey, signal), deps.timeoutMs ?? CARDSIGHT_TIMEOUT_MS);
  } catch (error) {
    // The reason only (a status or "timeout"): never the key, never the photo.
    deps.log?.({ source: "none", reason: error instanceof Error && /^(timeout|status \d{3})$/.test(error.message) ? error.message : "error", calls: counted, ms: deps.now() - started });
    return answer({ source: "none" }, notice);
  }
  // Their response lives for this request only. What goes back is our own mapping of it.
  const mapped = pictureAnswerFromCardSight(body);
  deps.log?.({ source: mapped.source === "none" ? "none" : "cardsight", ...(mapped.source === "none" ? { reason: "no-card" } : {}), calls: counted, ms: deps.now() - started });
  return answer(mapped, notice);
}

export type FeedbackRouteDeps = Gate & {
  /** Saves the confirmed card. Throws when it can't (the table isn't there yet). */
  save: (userId: string, feedback: ScanFeedback) => Promise<void>;
};

/** A save that fails (no table yet) never fails the add: the answer is still ok. */
export async function respondFeedback(request: Request, deps: FeedbackRouteDeps): Promise<Response> {
  const gated = await gate(deps, "Log in to scan cards");
  if (gated instanceof Response) return gated;
  const feedback = scanFeedbackFrom(await request.json().catch(() => null));
  if (!feedback) return Response.json({ error: "A confirmed card needs its photo hash, player, year and set" }, { status: 400 });
  let stored = true;
  try {
    await deps.save(gated.userId, feedback);
  } catch {
    stored = false;
  }
  return Response.json({ ok: true, stored }, { headers: PRIVATE });
}
