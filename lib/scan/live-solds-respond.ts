import type { CatalogCard } from "@/lib/card-catalog";
import { scanCaptureFrom } from "@/lib/ios/scanner";
import type { LiveSoldsInput, LiveSoldsResult } from "./live-solds";
import { namedCardFromBody } from "./named-card";
import { lookFromBody } from "./photo-look";
import { pictureGradeFrom } from "./picture";
import { pinFromBody } from "./pin";

export const LIVE_SOLDS_RATE_MESSAGE = "You're scanning quickly. Try again in a few minutes";

export type LiveSoldsRouteDeps = {
  enabled: () => boolean;
  userId: () => Promise<string | null>;
  /** Requests per user per window. The live eBay lookups have their own caps inside. */
  allow: (userId: string) => Promise<boolean>;
  lookup: (input: LiveSoldsInput, userId: string) => Promise<LiveSoldsResult>;
  /**
   * The photo check runs for this collector (aiCheckFor, lib/scan/ai-check-settings.ts). Only then
   * does the answer say so, and only then does the phone send a photo for a version still open.
   * Off, not for them, or left out: the answer is exactly what it was.
   */
  photoCheck?: (userId: string) => boolean | Promise<boolean>;
};

const PRIVATE = { "Cache-Control": "private, no-store" };
/** The color names lib/ios/scanner.ts gives a border. Anything else is dropped. */
const BORDER_NAMES = new Set(["red", "orange", "gold", "green", "aqua", "blue", "purple", "pink"]);
const MAX_ROWS = 3;
const FIELD = 80;

function text(value: unknown, limit = FIELD): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, limit) : "";
}

/** The rows the phone ranked, as catalog cards. Only real catalog rows (with an id) are kept. */
export function rowsFromBody(value: unknown): CatalogCard[] {
  if (!Array.isArray(value)) return [];
  const rows: CatalogCard[] = [];
  for (const item of value.slice(0, MAX_ROWS)) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const id = text(row.catalogId, 64);
    const playerName = text(row.playerName);
    if (!id || !playerName) continue;
    rows.push({
      id,
      playerName,
      sport: text(row.sport, 24),
      yearLabel: text(row.yearLabel, 12),
      setBrand: text(row.setBrand),
      cardNumber: text(row.cardNumber, 20),
      parallel: text(row.parallel) || "Base",
      isRookie: row.isRookie === true,
    });
  }
  return rows;
}

/**
 * POST /api/scan/solds: the scan's read text (front and back), and the rows
 * the phone ranked. Returns the matches, re-ranked with eBay sold titles, and
 * the top card's last solds. No photo is sent.
 */
export async function respondLiveSolds(request: Request, deps: LiveSoldsRouteDeps): Promise<Response> {
  if (!deps.enabled()) return Response.json({ error: "Not found" }, { status: 404 });
  const userId = await deps.userId();
  if (!userId) return Response.json({ error: "Log in to see sold prices" }, { status: 401 });
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const capture = body ? scanCaptureFrom({ lines: body.lines, backLines: body.backLines, kind: body.kind }) : null;
  // The card the scan was told (the picture match, a confirmed photo, a tapped guess), so this side
  // reads the scan as the same card. A raw card whose text didn't read at all still has it.
  const named = namedCardFromBody(body?.named);
  if (!capture || (capture.lines.length === 0 && !named)) return Response.json({ error: "lines are required" }, { status: 400 });
  if (!(await deps.allow(userId))) {
    return Response.json({ error: LIVE_SOLDS_RATE_MESSAGE }, { status: 429, headers: PRIVATE });
  }
  const result = await deps.lookup(
    {
      capture: {
        lines: capture.lines,
        backLines: capture.backLines,
        kind: capture.kind,
        border: typeof body?.border === "string" && BORDER_NAMES.has(body.border) ? body.border : null,
        // The photo's look as names only (a border color, a sheen). Never the photo.
        look: lookFromBody(body?.look),
        // A slab as the phone settled it (label-strip.ts): the version and grader the collector picked, whether
        // the lines are the label strip alone, and whether a line that names the card was read unsure.
        versionLine: text(body?.versionLine) || null,
        // The grader or grade the collector picked ("Which grader?"), as the line it was added as.
        gradeLine: text(body?.gradeLine, 24) || null,
        // A page loaded before these were sent has no versionLine key: its lines are read as it
        // read them (nothing set aside), so the version it picked still lands.
        labelOnly: body?.labelOnly === true || !(body && "versionLine" in body),
        labelUnsure: body?.labelUnsure === true,
        labelMargin: body?.labelMargin === true,
        ...(named ? { named } : {}),
        ...(pictureGradeFrom(body?.slabRead) ? { slabRead: pictureGradeFrom(body?.slabRead) } : {}),
      },
      rows: rowsFromBody(body?.rows),
      // The card the phone's read pinned (an insert and its #), checked field by field.
      pin: pinFromBody(body?.pin),
    },
    userId,
  );
  const photoCheck = deps.photoCheck ? await Promise.resolve(deps.photoCheck(userId)).catch(() => false) : false;
  return Response.json(photoCheck === true ? { ...result, photoCheck: true } : result, { headers: PRIVATE });
}
