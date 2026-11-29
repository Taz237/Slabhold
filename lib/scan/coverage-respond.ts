import { cardKey, confirmKeyOf, type ClosestCard } from "./closest";
import { checklistProductFromCache } from "@/lib/cards/checklist-cache";
import type { ChecklistProduct } from "@/lib/cards/checklists";
import { checklistGapFrom, gapSetName, type ChecklistGap } from "./checklist-heal";
import { scanMissFinishFromBody, scanMissFromBody, type ScanMiss, type ScanMissFinish } from "./miss";

/**
 * The scanner's two coverage routes, pure so they are tested without a database:
 *   POST /api/scan/miss       logs a scan that didn't end on the card (lib/scan/miss.ts);
 *   POST /api/scan/miss/finish logs how a miss still ended with the card added (scan, suggestion, search);
 *   GET  /api/scan/confirmed  the cards collectors confirmed for a read;
 *   POST /api/scan/confirmed  saves the card a collector confirmed for a read.
 * Text only, no photo. A miss stores nothing about who scanned. A confirmation stores one vote per
 * user per card (the user id, server-only, never sent to a phone, deleted with the account), so one
 * person can't vote a card up twice.
 * A confirmation is only saved or shown for a card our checklists have for that player, filed under
 * that player's own read: a made-up card is refused ("Not a card we know") and never shown. It is
 * saved and shown as the checklist spells it, so "T.o.p.p.s" and "Topps" never split the votes.
 * A store that fails (the tables are not there yet) never fails the scan: the answer is still ok.
 */

export type CoverageRouteDeps = {
  enabled: () => boolean;
  userId: () => Promise<string | null>;
  allow: (userId: string) => Promise<boolean>;
};

const PRIVATE = { "Cache-Control": "private, no-store" };
const KEY = /^[a-z0-9|]{3,200}$/;

const RATE_MESSAGE = "You're scanning quickly. Try again in a few minutes";
export const NOT_KNOWN_MESSAGE = "Not a card we know";

/** The signed-in user, or the response that stops the request (off, signed out, too fast). */
async function gate(deps: CoverageRouteDeps): Promise<{ userId: string } | Response> {
  if (!deps.enabled()) return Response.json({ error: "Not found" }, { status: 404 });
  const userId = await deps.userId();
  if (!userId) return Response.json({ error: "Log in to scan cards" }, { status: 401 });
  if (!(await deps.allow(userId))) return Response.json({ error: RATE_MESSAGE }, { status: 429, headers: PRIVATE });
  return { userId };
}

export async function respondScanMiss(request: Request, deps: CoverageRouteDeps & { store: (miss: ScanMiss) => Promise<void>; log?: (miss: ScanMiss) => void }): Promise<Response> {
  const gated = await gate(deps);
  if (gated instanceof Response) return gated;
  const miss = scanMissFromBody(await request.json().catch(() => null));
  if (!miss) return Response.json({ error: "A miss needs a reason" }, { status: 400 });
  // One line in the server log every time, so misses show even before the table exists.
  deps.log?.(miss);
  let stored = true;
  try {
    await deps.store(miss);
  } catch {
    stored = false;
  }
  return Response.json({ ok: true, stored }, { headers: PRIVATE });
}

/** How a miss still ended with the card added. One log line every time; the table is optional, like the miss's. */
export async function respondScanMissFinish(
  request: Request,
  deps: CoverageRouteDeps & { store: (finish: ScanMissFinish) => Promise<void>; log?: (finish: ScanMissFinish) => void },
): Promise<Response> {
  const gated = await gate(deps);
  if (gated instanceof Response) return gated;
  const finish = scanMissFinishFromBody(await request.json().catch(() => null));
  if (!finish) return Response.json({ error: "A finish needs a path and a reason" }, { status: 400 });
  deps.log?.(finish);
  let stored = true;
  try {
    await deps.store(finish);
  } catch {
    stored = false;
  }
  return Response.json({ ok: true, stored }, { headers: PRIVATE });
}

const text = (value: unknown, limit: number) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, limit) : "");

/** A confirmed card from a request body, field by field. Null unless it has a player, a year, a set and a card #. */
export function confirmedCardFromBody(value: unknown): ClosestCard | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const card: ClosestCard = {
    playerName: text(raw.playerName, 80),
    sport: text(raw.sport, 24),
    yearLabel: text(raw.yearLabel, 12),
    setBrand: text(raw.setBrand, 80),
    cardNumber: text(raw.cardNumber, 20),
  };
  if (!card.playerName || !/^\d{4}(-\d{2})?$/.test(card.yearLabel) || !card.setBrand) return null;
  if (!/^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/.test(card.cardNumber)) return null;
  return card;
}

/** The checklist's own card (player, sport, year, set, card #) for a card it has, or null. */
export type KnownCard = (card: ClosestCard) => Promise<ClosestCard | null>;

/** The most confirmed cards shown for a read. The store reads more rows so made-up ones on top can't crowd real ones out. */
export const MAX_CONFIRMED_SHOWN = 5;

export async function respondConfirmedCards(request: Request, deps: CoverageRouteDeps & { read: (key: string) => Promise<ClosestCard[]>; known: KnownCard }): Promise<Response> {
  const gated = await gate(deps);
  if (gated instanceof Response) return gated;
  const key = new URL(request.url).searchParams.get("key") ?? "";
  if (!KEY.test(key)) return Response.json({ error: "key is required" }, { status: 400 });
  try {
    const cards: ClosestCard[] = [];
    const seen = new Set<string>();
    // The same check as a save: a row that isn't this player's real card is never shown. Rows come
    // most confirmed first, so an old row under another spelling of the same card is skipped.
    for (const row of await deps.read(key)) {
      if (cards.length >= MAX_CONFIRMED_SHOWN) break;
      if (confirmKeyOf(row) !== key) continue;
      const known = await deps.known(row);
      if (!known || seen.has(cardKey(known))) continue;
      seen.add(cardKey(known));
      cards.push(row.confirmed === undefined ? known : { ...known, confirmed: row.confirmed });
    }
    return Response.json({ cards }, { headers: PRIVATE });
  } catch {
    return Response.json({ cards: [] }, { headers: PRIVATE });
  }
}

export async function respondConfirmCard(
  request: Request,
  deps: CoverageRouteDeps & { save: (key: string, card: ClosestCard, userId: string) => Promise<void>; known: KnownCard },
): Promise<Response> {
  const gated = await gate(deps);
  if (gated instanceof Response) return gated;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const key = text(body?.key, 200);
  const card = confirmedCardFromBody(body?.card);
  if (!KEY.test(key) || !card) return Response.json({ error: "A key and a card are required" }, { status: 400 });
  // The key is the card's own player's read, and the card is one our checklists have for them.
  let known: ClosestCard | null = null;
  try {
    known = confirmKeyOf(card) === key ? await deps.known(card) : null;
  } catch {
    known = null;
  }
  if (!known) return Response.json({ error: NOT_KNOWN_MESSAGE }, { status: 400, headers: PRIVATE });
  let stored = true;
  try {
    // The checklist's spelling, not the collector's: every spelling of a card is one row.
    await deps.save(key, known, gated.userId);
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    // The database's own answers: this user is voting too fast, or the row failed its checks.
    if (message.includes("scan_confirm_rate_limited")) return Response.json({ error: RATE_MESSAGE }, { status: 429, headers: PRIVATE });
    if (message.includes("scan_confirm_invalid")) return Response.json({ error: NOT_KNOWN_MESSAGE }, { status: 400, headers: PRIVATE });
    stored = false;
  }
  return Response.json({ ok: true, stored }, { headers: PRIVATE });
}

/**
 * POST /api/scan/checklist-gap: a scan read its year and set and we had no usable checklist for
 * them (lib/scan/checklist-heal.ts). The gap is logged and queued; the phone never waits on it.
 * Only the set, year, sport and reason are read from the body, stored or logged: the signed-in
 * user is checked for the rate limit and goes no further.
 */
export async function respondChecklistGap(
  request: Request,
  deps: CoverageRouteDeps & { store: (gap: ChecklistGap) => Promise<void>; log?: (gap: ChecklistGap) => void },
): Promise<Response> {
  const gated = await gate(deps);
  if (gated instanceof Response) return gated;
  const gap = checklistGapFrom(await request.json().catch(() => null));
  if (!gap) return Response.json({ error: "A gap needs a year, a set and a reason" }, { status: 400 });
  deps.log?.(gap);
  let queued = true;
  try {
    await deps.store(gap);
  } catch {
    queued = false;
  }
  return Response.json({ ok: true, queued }, { headers: PRIVATE });
}

const CACHE_YEAR = /^(?:19|20)\d{2}(?:-\d{2})?$/;
const CACHE_SPORT = /^[A-Za-z]{0,24}$/;
/** The most checklists one read returns: a year, the year before, a few sports. */
export const MAX_CACHED_CHECKLISTS = 6;

/**
 * GET /api/scan/checklists?years=2025,2024&set=Panini%20Absolute&sport=Football: the cache's
 * checklists for a year and set the store has no file for. Empty when the cache has none, or the
 * table is not there yet. Rows are checked field by field before they go out.
 */
export async function respondCachedChecklists(
  request: Request,
  deps: CoverageRouteDeps & { read: (card: { years: string[]; setBrand: string; sport: string }) => Promise<unknown[]> },
): Promise<Response> {
  const gated = await gate(deps);
  if (gated instanceof Response) return gated;
  const params = new URL(request.url).searchParams;
  const years = (params.get("years") ?? "").split(",").map((year) => year.trim()).filter((year) => CACHE_YEAR.test(year)).slice(0, 2);
  const setBrand = gapSetName(params.get("set"));
  const sport = params.get("sport") ?? "";
  if (years.length === 0 || !setBrand || !CACHE_SPORT.test(sport)) return Response.json({ error: "years and set are required" }, { status: 400 });
  let products: ChecklistProduct[] = [];
  try {
    products = (await deps.read({ years, setBrand, sport })).map(checklistProductFromCache).filter((product): product is ChecklistProduct => Boolean(product)).slice(0, MAX_CACHED_CHECKLISTS);
  } catch {
    products = [];
  }
  return Response.json({ products }, { headers: PRIVATE });
}
