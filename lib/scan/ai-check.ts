import { parallelMatchKey } from "@/lib/cards/parallels";
import type { ProductParallel } from "@/lib/cards/product-data";
import type { ScanMatch } from "./match";
import { photoToRead, type ScanCapture } from "./session";
import { versionChoicesFor, versionFromSerial } from "./version-list";

/**
 * The photo check: a second opinion on a card's version, from a vision model that looks at the
 * photo itself. Off unless SCAN_AI_CHECK is "1" (everyone) or "test" (the listed test usernames) on the server (lib/scan/ai-check-server.ts).
 *
 * It runs only when the scan already knows the card (player, year and set) and "Which version?"
 * is still open. The model is given the photo and the very list the picker shows, and must answer
 * with one version from that list or "Not sure". Everything here is pure, and every rule that
 * keeps a wrong answer off the sheet is in code, not in the prompt:
 *   - an answer that is not on the list is dropped;
 *   - Base never settles (no silent Base: the collector says so in one tap);
 *   - a numbered version settles only when the phone itself read that print run;
 *   - a slab is never sent (its label names the version, and the label wins);
 *   - anything else (not sure, an error, a timeout, the month's cap) leaves the picker as it is.
 * It never touches prices: a settled version is priced exactly as if the collector had tapped it.
 */

/** The model's way to say it can't tell. Never a version name. */
export const AI_CHECK_NOT_SURE = "Not sure";

/** About 1.5 MB of JPEG as base64. The phone's 1280px crop is far under this. */
export const AI_CHECK_MAX_IMAGE_LENGTH = 2_000_000;
/** The longest list sent. A longer one is left to the collector: too many look-alikes to call from a photo. */
export const AI_CHECK_MAX_CHOICES = 60;

const FIELD = 80;

/** The card as the scan already knows it. Text only. */
export type AiCheckCard = {
  playerName: string;
  sport: string;
  yearLabel: string;
  setBrand: string;
  cardNumber: string;
  insertName: string;
  /** The print run the phone read off the card. Null when it read none. */
  serialRun: number | null;
  isAuto: boolean;
};

/** What the phone sends: the front photo, the card, and the versions "Which version?" shows. */
export type AiCheckRequest = {
  image: string;
  kind: "card";
  /** The front's read text. Only ever used to refuse a slab; never sent to the model. */
  lines: string[];
  card: AiCheckCard;
  choices: ProductParallel[];
};

export type AiCheckOpenReason =
  /** The switch is off, or there is no key. */
  | "off"
  /** The model said it can't tell, or wasn't confident. */
  | "not_sure"
  /** The model named something that isn't on the list. */
  | "not_on_list"
  /** The model said Base. Base is never picked for the collector. */
  | "base"
  /** A numbered version, and the phone read no serial at that print run. */
  | "numbered"
  /** A slab, a card we don't know well enough, or a list with nothing to choose between. */
  | "not_eligible"
  /** The month's spend reached the cap. */
  | "cap"
  /** This collector's daily limit. */
  | "limit"
  | "timeout"
  | "error";

export type AiCheckOutcome = { status: "settled"; version: ProductParallel } | { status: "open"; reason: AiCheckOpenReason };

/** What the model answered, as parsed. Null: nothing usable came back. */
export type AiCheckAnswer = { version: string; confident: boolean } | null;

const key = (name: string) => parallelMatchKey(name) || name.trim().toLowerCase();
const isBase = (name: string) => key(name) === "base";

function clean(value: unknown, limit = FIELD): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, limit) : "";
}

/**
 * The versions the model may pick from: the picker's own list (lib/scan/version-list.ts), each
 * name once. Two rows that share a name are both dropped: the name alone couldn't say which.
 */
export function aiCheckChoices(match: ScanMatch): ProductParallel[] {
  const listed = versionChoicesFor(match);
  const counts = new Map<string, number>();
  for (const option of listed) counts.set(key(option.name), (counts.get(key(option.name)) ?? 0) + 1);
  return listed.filter((option) => option.name.trim() && counts.get(key(option.name)) === 1 && key(option.name) !== key(AI_CHECK_NOT_SURE));
}

/**
 * The request for this scan, or null when the photo check has no business running:
 *   - a slab (the label says the version, and the label wins) or a capture with no photo;
 *   - a version the scan already read, or that its serial already names;
 *   - a serial stamp that read shaky;
 *   - a card the scan doesn't know yet (no player, year or set, or one of them still unsure);
 *   - a card # still open among several of the player's cards;
 *   - fewer than two real versions to choose between.
 */
export function aiCheckRequestFor(capture: ScanCapture, match: ScanMatch | null | undefined): AiCheckRequest | null {
  if (!match) return null;
  if (capture.kind === "slab" || match.grade || capture.versionLine || capture.gradeLine || capture.labelOnly) return null;
  const image = photoToRead(capture) ?? "";
  if (!image.startsWith("data:image/jpeg;base64,") && !image.startsWith("data:image/png;base64,")) return null;
  if (image.length > AI_CHECK_MAX_IMAGE_LENGTH) return null;
  if (match.parallel || versionFromSerial(match)) return null;
  // A serial that read shaky: the card is numbered, to a run we can't trust. Left to the collector.
  if (match.runUnsure) return null;
  if (!match.playerName || !match.yearLabel || !match.setBrand) return null;
  if (match.sureness.player === "unsure" || match.sureness.year === "unsure" || match.sureness.set === "unsure") return null;
  if (match.cardChoices?.length) return null;
  const choices = aiCheckChoices(match);
  if (choices.length < 2 || choices.length > AI_CHECK_MAX_CHOICES) return null;
  // Nothing to settle: Base is never picked for the collector, so a list of Base alone is not asked.
  if (choices.every((option) => isBase(option.name))) return null;
  return {
    image,
    kind: "card",
    lines: capture.lines.slice(0, 40).map((line) => line.slice(0, 120)),
    card: {
      playerName: match.playerName,
      sport: match.sport,
      yearLabel: match.yearLabel,
      setBrand: match.setBrand,
      cardNumber: match.cardNumber,
      insertName: match.insertName ?? "",
      serialRun: match.serialRun,
      isAuto: match.isAuto,
    },
    choices,
  };
}

/** The request as the server reads it off the wire. Null when anything it needs is missing or off. */
export function aiCheckRequestFromBody(value: unknown): AiCheckRequest | null {
  if (!value || typeof value !== "object") return null;
  const body = value as Record<string, unknown>;
  const image = typeof body.image === "string" ? body.image : "";
  if (!image.startsWith("data:image/jpeg;base64,") && !image.startsWith("data:image/png;base64,")) return null;
  if (image.length > AI_CHECK_MAX_IMAGE_LENGTH || !/^[A-Za-z0-9+/=]+$/.test(image.slice(image.indexOf(",") + 1))) return null;
  if (body.kind !== "card") return null;
  const card = body.card && typeof body.card === "object" ? (body.card as Record<string, unknown>) : null;
  if (!card) return null;
  const run = typeof card.serialRun === "number" && Number.isInteger(card.serialRun) && card.serialRun > 0 ? card.serialRun : null;
  const choices: ProductParallel[] = [];
  for (const item of Array.isArray(body.choices) ? body.choices.slice(0, AI_CHECK_MAX_CHOICES + 1) : []) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const name = clean(row.name);
    if (!name) continue;
    const serialRun = typeof row.serialRun === "number" && Number.isInteger(row.serialRun) && row.serialRun > 0 ? row.serialRun : null;
    choices.push({ name, serialRun, ...(row.runVaries === true ? { runVaries: true as const } : {}) });
  }
  return {
    image,
    kind: "card",
    lines: Array.isArray(body.lines) ? body.lines.filter((line): line is string => typeof line === "string").slice(0, 40).map((line) => line.slice(0, 120)) : [],
    card: {
      playerName: clean(card.playerName),
      sport: clean(card.sport, 24),
      yearLabel: clean(card.yearLabel, 12),
      setBrand: clean(card.setBrand),
      cardNumber: clean(card.cardNumber, 20),
      insertName: clean(card.insertName),
      serialRun: run,
      isAuto: card.isAuto === true,
    },
    choices,
  };
}

/**
 * The list the model sees: the phone's choices that our own checklist also has for this card and
 * set. A name the checklist doesn't have never reaches the model. Our own row is the one kept, so
 * the print run is the checklist's, never the wire's.
 */
export function listedChoices(choices: readonly ProductParallel[], checklist: readonly ProductParallel[]): ProductParallel[] {
  const out: ProductParallel[] = [];
  for (const option of choices) {
    const own = checklist.filter((item) => key(item.name) === key(option.name));
    if (own.length !== 1 || out.some((item) => key(item.name) === key(own[0].name))) continue;
    if (key(own[0].name) === key(AI_CHECK_NOT_SURE)) continue;
    out.push(own[0]);
  }
  return out;
}

/**
 * The model's answer against the list. Settled only when it is confident, names exactly one
 * version on the list, that version is not Base, and a numbered version's print run is one the
 * phone itself read. Everything else is open: the collector picks, as today.
 */
export function settleFromAnswer(choices: readonly ProductParallel[], answer: AiCheckAnswer, card: Pick<AiCheckCard, "serialRun">): AiCheckOutcome {
  if (!answer) return { status: "open", reason: "error" };
  const name = answer.version.trim();
  if (!name || key(name) === key(AI_CHECK_NOT_SURE)) return { status: "open", reason: "not_sure" };
  const found = choices.filter((option) => key(option.name) === key(name));
  if (found.length !== 1) return { status: "open", reason: "not_on_list" };
  if (!answer.confident) return { status: "open", reason: "not_sure" };
  const version = found[0];
  if (isBase(version.name)) return { status: "open", reason: "base" };
  // A numbered card prints its serial. Numbered versions settle only at the print run the phone
  // itself read, and a card whose serial was read is never settled as an unnumbered version.
  const fitsRun = version.runVaries ? card.serialRun != null : version.serialRun === card.serialRun;
  if (!fitsRun) return { status: "open", reason: "numbered" };
  return { status: "settled", version };
}

/**
 * The server's answer as the phone takes it: the version only when it is one of the choices the
 * phone itself offered. The row used is the phone's own, never one off the wire.
 */
export function versionFromResponse(choices: readonly ProductParallel[], value: unknown): ProductParallel | null {
  if (!value || typeof value !== "object") return null;
  const body = value as { status?: unknown; version?: unknown };
  if (body.status !== "settled" || !body.version || typeof body.version !== "object") return null;
  const name = clean((body.version as { name?: unknown }).name);
  if (!name) return null;
  const found = choices.filter((option) => key(option.name) === key(name));
  return found.length === 1 && !isBase(found[0].name) ? found[0] : null;
}
