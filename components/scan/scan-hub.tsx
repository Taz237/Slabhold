"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Camera, CameraOff, Check, Copy, ImagePlus, ScanLine } from "lucide-react";
import { PrimaryButton, QuietButton, focusRing } from "@/components/add-card/flow-ui";
import { PhotoFileInputs } from "@/components/photo-file-inputs";
import type { CompLookup } from "@/components/scan/comp-sheet";
import { ConfirmSheet, type ConfirmSheetState } from "@/components/scan/confirm-sheet";
import { HitRevealsSetting, HitStreakBadge } from "@/components/scan/hit-reveal";
import { AddedPop } from "@/components/scan/added-pop";
import { CollectionContext } from "@/components/collection-provider";
import { SocialContext } from "@/components/social-provider";
import { haptic } from "@/lib/ios/haptics";
import { askForReview } from "@/lib/ios/review";
import { cardInputFromScan } from "@/lib/scan/quick-add";
import { nextAccent } from "@/lib/storage";
import { saveScan, saveScanMatch, saveScanMiss, saveScanMissFinish } from "@/lib/capture";
import { isNativeApp, loadNative } from "@/lib/ios/platform";
import { CAMERA_DENIED, type ScanOutcome } from "@/lib/ios/scanner";
import { PHOTO_READ_ERROR, readPhotoFile } from "@/lib/photos";
import { aiCheckRequestFor, versionFromResponse, type AiCheckRequest } from "@/lib/scan/ai-check";
import { needsBackStep, withBack, type ScanSource } from "@/lib/scan/back-step";
import { checklistChoices, closestCards, closestMatch, namedChoices, onlyPlayerRead, pickListRows, readKeyOf, withPickedCard, type ClosestCard } from "@/lib/scan/closest";
import { compQueryString, EXACT_PICK_PARAM, type ScanCompResult } from "@/lib/scan/comp";
import { COPY_READ_COPY } from "@/lib/scan/copy-read";
import { hasTeamBadge } from "@/lib/social/team-badge";
import { newScanId, scanAddPath, scanHandoffFrom } from "@/lib/scan/handoff";
import { firstPickupFromScan, saveFirstPickup } from "@/lib/cards/first-pickup";
import { readBrowserVisibilityChoice } from "@/lib/cards/visibility-choice";
import type { LiveSoldsResult } from "@/lib/scan/live-solds";
import type { ChecklistProduct } from "@/lib/cards/checklists";
import type { ProductParallel } from "@/lib/cards/product-data";
import type { ChecklistCacheReader } from "@/lib/cards/checklist-load";
import type { ScanMatch, ScanMatchResult, ScanRead, SoldTitle } from "@/lib/scan/match";
import { withParallelHint, type NamedCard } from "@/lib/scan/named-card";
import type { FeedbackSource, PictureConfidence, ScanFeedback } from "@/lib/scan/picture";
import { correctionFeedback, notThisClosest } from "@/lib/scan/not-this-card";
import { feedbackFor, type PictureStep } from "@/lib/scan/picture-step";
import { readyToSave } from "@/lib/scan/confirm";
import { EMPTY_MISS_READ, missReadFromMatch, type MissFinishPath, type MissRead } from "@/lib/scan/miss-finder";
import { downgradesPin, keepPinned, pinOf } from "@/lib/scan/pin";
import { nameKey } from "@/lib/scan/player-lookup";
import type { PhotoLook } from "@/lib/scan/photo-look";
import { versionRereadSheet } from "@/lib/scan/version-reread";
import { matchIsSure, type RevealRead, type ScanStep } from "@/lib/scan/reveal";
import { showsRealSolds } from "@/lib/scan/review-ask";
import { scanSureHowFrom, type ScanSureHow } from "@/lib/scan/scan-sure";
import { HUB_COPY, photoToRead, scanReadFrom, sheetStateFrom, withGradeLine, withVersionLine, type ScanCapture } from "@/lib/scan/session";

export type ScanHubDeps = {
  /** Async so no plugin code ships in /scan's first load. */
  scannerAvailable: () => Promise<boolean>;
  /** The native camera. Null when cancelled, "denied" when camera access is off. */
  scan: () => Promise<ScanOutcome>;
  /** This app build can open Slabhold's page in Settings (build 5 and up). */
  canOpenSettings: () => Promise<boolean>;
  openSettings: () => Promise<unknown>;
  /** A library photo, read the same way. */
  pickAndRead: () => Promise<ScanCapture | null>;
  /** The photo's look (border color, rainbow sheen), read on the phone. Null when unclear. Only orders "Which version?". */
  look: (image: string) => Promise<PhotoLook | null>;
  /** What the phone's own read gives before the card is matched: the reveal shows each field as it is known. Null: nothing yet. */
  peek: (capture: ScanCapture) => Promise<RevealRead | null>;
  /** Fills open fields from the phone's alternate readings, before anything reads the capture. */
  settle: (capture: ScanCapture) => Promise<ScanCapture>;
  /**
   * The picture match, once per scan, on the front photo (lib/scan/picture-step.ts): a card to read
   * the scan as, a short list of guesses to tap, or nothing. Null (no photo, an error, a timeout):
   * the scan reads the card's text exactly as before.
   */
  picture: (image: string, signal: AbortSignal) => Promise<PictureStep | null>;
  /** The card the collector added for this photo, saved so the next scan of it is recognized. Never awaited, never shown. */
  feedback: (feedback: ScanFeedback) => void;
  /** Read and match against the catalog. Null when the search failed. */
  identify: (capture: ScanCapture, signal: AbortSignal) => Promise<ScanMatchResult | null>;
  /**
   * The card's last eBay solds: one live search per scan (capped), or sales we
   * already have, and the matches re-ranked with those sold titles. Null on failure.
   */
  solds: (capture: ScanCapture, matches: ScanMatch[], signal: AbortSignal) => Promise<LiveSoldsResult | null>;
  compLookup: CompLookup;
  /**
   * The photo check (lib/scan/ai-check.ts), only when the sold search says it is switched on and
   * the version is still open on a raw card the scan knows: the front photo and the versions
   * "Which version?" shows go to the server, which answers with one of them or nothing. Null (not
   * sure, an error, a timeout, the month's cap): the collector picks, as before.
   */
  photoCheck: (ask: AiCheckRequest, signal: AbortSignal) => Promise<ProductParallel | null>;
  /**
   * Only the player was read: their real cards to pick from (our checklists, and what other
   * collectors picked for the same read). Null when no player was read or we know no card of theirs.
   */
  closest: (capture: ScanCapture, signal: AbortSignal) => Promise<ScanClosest | null>;
  /** Logs a scan that didn't end on the card (what we read, what we searched, why). Never awaited, never shown. */
  logMiss: (miss: ScanMissReport) => void;
  /** What the scan did read (player, year, set, card #), for the chips and the search a miss opens with. */
  readChips: (capture: ScanCapture) => Promise<MissRead>;
  /** "Find your card" on a miss: our own card catalog, by words. Null when the search failed. Never a sold-price lookup. */
  findCards: (query: string, signal: AbortSignal) => Promise<ScanMatch[] | null>;
  /** A miss that still ended with the card added, and how (scan, suggestion, search). Never awaited, never shown. */
  logFinish: (finish: ScanMissFinishReport) => void;
  /** "Add it step by step" after a miss: why it missed is held (text only) until the typed card saves, then logged as typed. Null clears it. */
  holdFinish: (miss: ScanMissReport | null) => void;
  /** The collector added the card they picked from the choices: saved so the next scan that reads the same finds it. */
  confirm: (readKey: string, card: ClosestCard) => void;
  online: () => boolean;
  /** Inside the iPhone app. There, a scanner that didn't load is an error, not "coming soon". */
  nativeApp: () => boolean;
};

/** "Picked by other collectors" shows once this many collectors picked the card: one pick is one person's word. */
export const PICKED_NOTE_MIN = 2;

export type ScanClosest = { player: string; readKey: string; cards: ClosestCard[]; /** The year and set, when only the card # is open. */ read?: string; /** The set is what's open: one row per set. */ open?: "set" };
export type ScanMissReport = { capture: ScanCapture; result: ScanMatchResult | null; closest: number; leftForSearch?: boolean };
export type ScanMissFinishReport = { miss: ScanMissReport; path: MissFinishPath; added: { sport: string; yearLabel: string; setBrand: string } };

async function defaultClosest(capture: ScanCapture, signal: AbortSignal): Promise<ScanClosest | null> {
  const [{ SCAN_DIRECTORY }, { scanPlayer }, { loadPlayerCards, fetchConfirmedCards }] = await Promise.all([
    import("@/lib/players/scan-directory"),
    import("@/lib/scan/match"),
    import("@/lib/scan/closest-load"),
  ]);
  const player = scanPlayer(scanReadFrom(capture, SCAN_DIRECTORY), SCAN_DIRECTORY);
  if (!player) return null;
  const readKey = readKeyOf({ playerName: player.name, sport: player.sport });
  const [index, confirmed] = await Promise.all([loadPlayerCards(player.sport), fetchConfirmedCards(readKey, signal)]);
  const cards = closestCards(player, index, confirmed);
  return cards.length > 0 ? { player: player.name, readKey, cards } : null;
}

/** The miss a report comes to (lib/scan/miss.ts). Null when the scan ended on a card with everything read. */
async function missOf(report: ScanMissReport) {
  const [{ SCAN_DIRECTORY }, { catalogQueriesFor, scanChecklistKey, scanPlayer }, { checklistFilesFor }, { scanMissOf }] = await Promise.all([
    import("@/lib/players/scan-directory"),
    import("@/lib/scan/match"),
    import("@/lib/cards/checklist-load"),
    import("@/lib/scan/miss"),
  ]);
  const read = scanReadFrom(report.capture, SCAN_DIRECTORY);
  const checklist = scanChecklistKey(read, SCAN_DIRECTORY);
  return scanMissOf({
    capture: report.capture,
    result: report.result,
    player: scanPlayer(read, SCAN_DIRECTORY) ?? { name: "", sport: "" },
    searched: { catalog: catalogQueriesFor(read, SCAN_DIRECTORY), checklist, checklistFiles: checklist ? checklistFilesFor(checklist).length : 0 },
    closest: report.closest,
    leftForSearch: report.leftForSearch,
  });
}

const postQuietly = (path: string, body: unknown) => fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store", keepalive: true, body: JSON.stringify(body) });

/** POST /api/scan/miss. The read text and what was searched: no photo, and a failure is silent. */
function defaultLogMiss(report: ScanMissReport): void {
  void (async () => {
    const miss = await missOf(report);
    if (miss) await postQuietly("/api/scan/miss", miss);
  })().catch(() => {});
}

/** POST /api/scan/miss/finish. The path, why it missed, and the card's sport, year and set: no photo, no player. A failure is silent. */
function defaultLogFinish(report: ScanMissFinishReport): void {
  void (async () => {
    const miss = await missOf(report.miss);
    if (!miss) return;
    const { scanMissFinishOf } = await import("@/lib/scan/miss");
    await postQuietly("/api/scan/miss/finish", scanMissFinishOf(miss, report.path, report.added));
  })().catch(() => {});
}

/** Keeps why the scan missed in this tab until the typed card saves (lib/scan/typed-confirm.ts). No photo, no read text. */
function defaultHoldFinish(report: ScanMissReport | null): void {
  saveScanMissFinish(null);
  if (!report) return;
  void (async () => {
    const miss = await missOf(report);
    if (miss) saveScanMissFinish(JSON.stringify({ reason: miss.reason, kind: miss.kind, at: Date.now() }));
  })().catch(() => {});
}

/** The player, year, set and card # as the phone read them. Nothing is looked up. */
async function defaultReadChips(capture: ScanCapture): Promise<MissRead> {
  const [{ SCAN_DIRECTORY }, { scanPlayerName }, { missReadFromScan }] = await Promise.all([
    import("@/lib/players/scan-directory"),
    import("@/lib/scan/match"),
    import("@/lib/scan/miss-finder"),
  ]);
  const read = scanReadFrom(capture, SCAN_DIRECTORY);
  return missReadFromScan(read, scanPlayerName(read, SCAN_DIRECTORY));
}

/** Add card's own catalog search (search_cards), as rows to add. */
async function defaultFindCards(query: string, signal: AbortSignal): Promise<ScanMatch[] | null> {
  const [{ searchCatalogRemote }, { matchFromCatalog }] = await Promise.all([import("@/lib/catalog/search-remote"), import("@/lib/scan/miss-finder")]);
  const cards = await searchCatalogRemote(query, signal);
  return cards ? cards.map(matchFromCatalog) : null;
}

/** POST /api/scan/confirmed. Text only; a failure is silent. */
function defaultConfirm(readKey: string, card: ClosestCard): void {
  void fetch("/api/scan/confirmed", { method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store", keepalive: true, body: JSON.stringify({ key: readKey, card }) }).catch(() => {});
}

/** The phone gives the picture match this long. The server gives up on it sooner. */
const PICTURE_WAIT_MS = 10_000;

/**
 * POST /api/scan/identify: the front photo, made smaller on the phone, and its fingerprint. Every
 * failure is "nothing": the scan goes on with the card's text.
 */
async function defaultPicture(image: string, signal: AbortSignal): Promise<PictureStep | null> {
  const [{ prepPhoto }, { pictureAnswerFrom }, { NO_PICTURE, pictureStepFrom }, { SCAN_DIRECTORY }, { loadChecklistsFor }] = await Promise.all([
    import("@/lib/scan/photo-prep-browser"),
    import("@/lib/scan/picture"),
    import("@/lib/scan/picture-step"),
    import("@/lib/players/scan-directory"),
    import("@/lib/cards/checklist-load"),
  ]);
  const { upload, hash } = await prepPhoto(image);
  if (!upload) return { ...NO_PICTURE, hash, notice: null };
  const form = new FormData();
  form.set("image", upload, "front.jpg");
  if (hash) form.set("hash", hash);
  const controller = new AbortController();
  const stop = () => controller.abort();
  signal.addEventListener("abort", stop);
  const timer = setTimeout(stop, PICTURE_WAIT_MS);
  try {
    const response = await fetch("/api/scan/identify", { method: "POST", cache: "no-store", signal: controller.signal, body: form });
    if (!response.ok) return { ...NO_PICTURE, hash, notice: null };
    const body = (await response.json()) as { notice?: unknown } | null;
    const step = await pictureStepFrom(pictureAnswerFrom(body), {
      directory: SCAN_DIRECTORY,
      checklists: (card) => loadChecklistsFor({ years: [card.yearLabel], setBrand: card.setBrand, ...(card.sport ? { sport: card.sport } : {}) }, { cache: cachedChecklists }),
    });
    return { ...step, hash, notice: typeof body?.notice === "string" ? body.notice : null };
  } catch {
    return { ...NO_PICTURE, hash, notice: null };
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", stop);
  }
}

/** POST /api/scan/feedback. The card's text and the photo's fingerprint: no photo. A failure is silent. */
function defaultFeedback(feedback: ScanFeedback): void {
  void postQuietly("/api/scan/feedback", feedback).catch(() => {});
}

/**
 * A slab is narrowed to its label strip (lib/scan/label-strip.ts) and the phone's alternate
 * readings fill open fields (lib/scan/alternates.ts); the result is plain lines.
 */
async function defaultSettle(capture: ScanCapture): Promise<ScanCapture> {
  const [{ SCAN_DIRECTORY }, { settleCapture }] = await Promise.all([import("@/lib/players/scan-directory"), import("@/lib/scan/alternates")]);
  return settleCapture(capture, SCAN_DIRECTORY);
}

/** The player, set, card # and serial as the phone read them. Nothing is looked up. */
async function defaultPeek(capture: ScanCapture): Promise<RevealRead | null> {
  const [{ SCAN_DIRECTORY }, { scanPlayerName }, { revealReadFromScan }] = await Promise.all([
    import("@/lib/players/scan-directory"),
    import("@/lib/scan/match"),
    import("@/lib/scan/reveal"),
  ]);
  const read = scanReadFrom(capture, SCAN_DIRECTORY);
  return revealReadFromScan(read, scanPlayerName(read, SCAN_DIRECTORY));
}

async function defaultIdentify(capture: ScanCapture, signal: AbortSignal): Promise<ScanMatchResult | null> {
  const [{ SCAN_DIRECTORY }, { searchCatalogRemote }, { loadProductData }, { matchScan }, { loadChecklistsFor }] = await Promise.all([
    import("@/lib/players/scan-directory"),
    import("@/lib/catalog/search-remote"),
    import("@/lib/cards/product-data"),
    import("@/lib/scan/match"),
    import("@/lib/cards/checklist-load"),
  ]);
  const read = scanReadFrom(capture, SCAN_DIRECTORY);
  let loaded: readonly ChecklistProduct[] = [];
  const result = await matchScan(read, {
    soldTitles: defaultSoldTitles,
    directory: SCAN_DIRECTORY,
    search: searchCatalogRemote,
    products: loadProductData,
    // The store's files, and the cache for a set the store has none for (never past CACHE_WAIT_MS).
    checklists: async (card) => (loaded = await loadChecklistsFor(card, { cache: cachedChecklists })),
    signal,
  });
  if (result) askForChecklist(read, loaded);
  return result;
}

/** GET /api/scan/checklists, loaded only when a scan's set has no file in the store. */
const cachedChecklists: ChecklistCacheReader = async (card) => (await import("@/lib/cards/checklist-cache-client")).fetchCachedChecklists(card);

/** Self-heal (lib/scan/checklist-ask.ts): never awaited, so the scan's answer is already on its way. A failure is silent. */
function askForChecklist(read: ScanRead, loaded: readonly ChecklistProduct[]): void {
  void import("@/lib/scan/checklist-ask").then((ask) => ask.askForChecklist(read, loaded, (gap) => postQuietly("/api/scan/checklist-gap", gap))).catch(() => {});
}

/** Cached eBay sold titles for a player: GET /api/scan/sold-titles. A cache read, never Trawl. */
async function defaultSoldTitles(playerName: string, signal: AbortSignal): Promise<SoldTitle[] | null> {
  const response = await fetch(`/api/scan/sold-titles?${new URLSearchParams({ player: playerName })}`, {
    cache: "no-store",
    signal,
  });
  if (!response.ok) return null;
  const { soldTitlesFromBody } = await import("@/lib/scan/sold-titles");
  return soldTitlesFromBody(await response.json());
}

/** POST /api/scan/solds. The read text and the ranked rows only: the photo never leaves the phone here. */
async function defaultSolds(capture: ScanCapture, matches: ScanMatch[], signal: AbortSignal): Promise<LiveSoldsResult | null> {
  const response = await fetch("/api/scan/solds", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    cache: "no-store",
    signal,
    body: JSON.stringify({
      lines: capture.lines,
      backLines: capture.backLines,
      kind: capture.kind,
      border: capture.border ?? null,
      // Names only (a border color, a sheen): the photo itself never leaves the phone here.
      look: capture.look ?? null,
      // A slab as it was settled here (label-strip.ts), so the server reads it the same way.
      versionLine: capture.versionLine ?? null,
      gradeLine: capture.gradeLine ?? null,
      labelOnly: capture.labelOnly === true,
      labelUnsure: capture.labelUnsure === true,
      labelMargin: capture.labelMargin === true,
      // The card this scan was told (the picture match, a confirmed photo, a tapped guess), so the server reads it as the same card.
      named: capture.named ?? null,
      slabRead: capture.slabRead ?? null,
      // The card this read pinned (an insert and its #): the server's re-read never drops it.
      pin: pinOf(matches[0]),
      rows: matches.filter((match) => match.catalogId).map((match) => ({
        catalogId: match.catalogId,
        playerName: match.playerName,
        sport: match.sport,
        yearLabel: match.yearLabel,
        setBrand: match.setBrand,
        cardNumber: match.cardNumber,
        parallel: match.parallel,
        isRookie: match.isRookie,
      })),
    }),
  });
  if (!response.ok) return null;
  const body = (await response.json()) as LiveSoldsResult;
  if (!body || !Array.isArray(body.matches) || !body.comp || typeof body.comp !== "object") return null;
  return body;
}

/** POST /api/scan/version. Only ever called once the server has said the photo check is on. */
async function defaultPhotoCheck(ask: AiCheckRequest, signal: AbortSignal): Promise<ProductParallel | null> {
  const response = await fetch("/api/scan/version", { method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store", signal, body: JSON.stringify(ask) });
  if (!response.ok) return null;
  return versionFromResponse(ask.choices, await response.json());
}

async function defaultCompLookup(...[identity, options]: Parameters<CompLookup>): Promise<ScanCompResult> {
  const response = await fetch(`/api/scan/comp?${compQueryString(identity, options?.serialRun, options?.query)}${options?.exact ? EXACT_PICK_PARAM : ""}`, {
    cache: "no-store",
  });
  if (!response.ok) return { status: "unavailable" };
  const body = (await response.json()) as ScanCompResult;
  return body && typeof body === "object" && "status" in body ? body : { status: "unavailable" };
}

async function defaultPickAndRead(): Promise<ScanCapture | null> {
  const native = await loadNative();
  const file = await native.pickPhoto("library");
  if (!file) return null;
  return native.recognizeCardPhoto(await readPhotoFile(file, 1280));
}

const defaultDeps: ScanHubDeps = {
  scannerAvailable: async () => isNativeApp() && (await loadNative()).scannerAvailable(),
  scan: async () => (await loadNative()).scanCard(),
  canOpenSettings: async () => isNativeApp() && (await loadNative()).appSettingsAvailable(),
  openSettings: async () => (await loadNative()).openAppSettings(),
  pickAndRead: defaultPickAndRead,
  look: async (image) => (await import("@/lib/scan/photo-look-browser")).readPhotoLook(image),
  peek: defaultPeek,
  settle: defaultSettle,
  picture: defaultPicture,
  feedback: defaultFeedback,
  identify: defaultIdentify,
  solds: defaultSolds,
  compLookup: defaultCompLookup,
  photoCheck: defaultPhotoCheck,
  closest: defaultClosest,
  logMiss: defaultLogMiss,
  readChips: defaultReadChips,
  findCards: defaultFindCards,
  logFinish: defaultLogFinish,
  holdFinish: defaultHoldFinish,
  confirm: defaultConfirm,
  online: () => (typeof navigator === "undefined" ? true : navigator.onLine !== false),
  nativeApp: isNativeApp,
};

/** The pop shows this long before the collection opens. */
const ADDED_PAUSE_MS = 700;
const ADDED_PAUSE_REDUCED_MS = 250;

/**
 * /scan, the one Scan flow. With the native scanner it opens the camera straight away: the front,
 * then the back, then the reveal, then the card with what it sold for and Add to my collection. A
 * collector who only wanted the price closes the sheet or scans another. Without the scanner (the
 * web, or an older app build) it says so and falls back to a photo or typing the card in, so no
 * button is a dead end.
 */
/**
 * The sold prices on the sheet, only when they are surely this card's: the top match, priced,
 * for its own parallel and not re-read as another version. Anything less hands over none.
 */
function shownCompFor(sheet: ConfirmSheetState | null, match: ScanMatch) {
  if (sheet?.kind !== "ready" || sheet.matches[0] !== match || sheet.solds?.status !== "done" || sheet.solds.version) return null;
  const comp = sheet.solds.comp;
  if (comp.status !== "ok") return null;
  if (comp.parallel && comp.parallel.trim().toLowerCase() !== match.parallel.trim().toLowerCase()) return null;
  return comp;
}

export function ScanHub({
  start = "camera",
  deps: overrides,
}: {
  /** "library": the Add card sheet's Upload photo. Opens the photo library instead of the camera. */
  start?: "camera" | "library";
  deps?: Partial<ScanHubDeps>;
}) {
  const deps = useMemo(() => ({ ...defaultDeps, ...overrides }), [overrides]);
  const router = useRouter();
  // Null while checking: the app asks its native module; the web knows at once.
  const [available, setAvailable] = useState<boolean | null>(null);
  const [sheet, setSheet] = useState<ConfirmSheetState | null>(null);
  const [photo, setPhoto] = useState<string | null>(null);
  // The back's photo, when the camera took the back too: the reveal card turns to it.
  const [backPhoto, setBackPhoto] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The pop after a one-tap add, while the collection opens.
  const [added, setAdded] = useState(false);
  // Null outside the app's collection (tests, previews): Add then goes through Add card.
  const collection = useContext(CollectionContext);
  const viewerId = useContext(SocialContext)?.user?.id ?? null;
  // Camera access is off for Slabhold. `settings`: this build can open the Settings app.
  const [cameraOff, setCameraOff] = useState<{ settings: boolean } | null>(null);
  const run = useRef<AbortController | null>(null);
  // The scan on the sheet, as settled, so "Is this Sapphire?" can read it again.
  const lastCapture = useRef<ScanCapture | null>(null);
  // "Flip it over": the front as scanned (before settling) and its read, while the sheet asks for the back.
  const waitingBack = useRef<{ front: ScanCapture; capture: ScanCapture; result: ScanMatchResult } | null>(null);
  // The choices on the sheet when only the player was read, and the one the collector picked from them.
  const closest = useRef<ScanClosest | null>(null);
  const pickedClosest = useRef<{ readKey: string; card: ClosestCard } | null>(null);
  // The card on the sheet, for the miss log when the collector leaves it for a search.
  const shown = useRef<{ capture: ScanCapture; result: ScanMatchResult } | null>(null);
  // This scan's own miss, as logged: an add after it says how the scan still ended on a card.
  const missed = useRef<ScanMissReport | null>(null);
  // Team only: the last scan as the phone sent it (before settling), for "Copy this read".
  const username = useContext(SocialContext)?.user?.username ?? null;
  const scannedRead = useRef<ScanCapture | null>(null);
  const [copyRead, setCopyRead] = useState<"idle" | "ready" | "copied" | "failed">("idle");
  // The version the photo check picked for the card on the sheet, so its re-read keeps saying where the pick came from.
  const photoPick = useRef<string | null>(null);
  // The picture match for the scan on the sheet: the photo's fingerprint, where the card came from and what was proposed.
  const pictured = useRef<{ hash: string | null; source: FeedbackSource; confidence: PictureConfidence | null; proposed: NamedCard | null; hints: string[]; rejected: boolean } | null>(null);
  /** The cards on screen when the collector said "Not this card?". */
  const correcting = useRef<ScanMatch[] | null>(null);
  /** Where the card on the sheet came from, so the result can say Matched, Check this or Not sure. */
  function sheetHow(matches: readonly ScanMatch[]): ScanSureHow {
    const picture = pictured.current;
    return scanSureHowFrom({
      source: picture?.source ?? null,
      confidence: picture?.confidence ?? null,
      rejected: picture?.rejected === true,
      listShown: !matchIsSure(matches),
    });
  }
  // The guesses on the sheet, the scan they are for (as read, and as first scanned) and where it came from.
  const guesses = useRef<{ cards: NamedCard[]; capture: ScanCapture; scanned: ScanCapture; source: ScanSource | null } | null>(null);
  // Admins only, and only when the server sends it: the picture match's monthly count is nearly used up.
  const [notice, setNotice] = useState<string | null>(null);
  const opened = useRef(false);
  const cameraRef = useRef<HTMLInputElement>(null);
  const libraryRef = useRef<HTMLInputElement>(null);

  /** The card is read: it shows first, then its last solds fill in. */
  const finish = useCallback(
    async (capture: ScanCapture, result: ScanMatchResult, controller: AbortController) => {
      const first = sheetStateFrom(result, true);
      // The card shows first; its last solds fill in. With no match yet, the
      // sold titles may still find it (a logo-only set), so keep looking.
      // Only the player read is not a card yet: nothing shows until its sold titles or the pick list name one.
      // The card # is open among several of his cards on the checklist: his cards to pick from. No
      // card shows as the answer, and no sold search runs until one is picked.
      const pickFirst = checklistChoices(result.matches);
      // A card with no set over rows that name one is never listed: it waits for the sold titles to name it.
      if (!pickFirst && first.kind === "ready" && !onlyPlayerRead(first.matches) && !namedChoices(result.matches)) {
        // The card is on the sheet from here: an early Add or "None of these" already knows this scan.
        shown.current = { capture, result };
        if (!capture.pickedLines?.length) missed.current = { capture, result, closest: 0 };
        const listed = withParallelHint(pickListRows(first.matches), pictured.current?.hints ?? []);
        setSheet({ ...first, matches: listed, solds: { status: "looking" }, how: sheetHow(listed) });
      }
      // No card to show yet: its sold titles are what may still name it.
      if (!pickFirst) setSheet((now) => (now?.kind === "matching" ? { ...now, step: "sales" } : now));
      const solds = pickFirst ? null : await deps.solds(capture, result.matches, controller.signal).catch(() => null);
      if (controller.signal.aborted) return;
      // Later steps only add to a pinned card (an insert and its #), never replace or drop it. An
      // answer that did is about another card: its price is set aside and the version asked.
      const pin = pinOf(result.matches[0]);
      const dropped = Boolean(solds && solds.matches.length > 0 && downgradesPin(pin, solds.matches));
      const ranked = solds && solds.matches.length > 0 ? keepPinned(pin, solds.matches, result.matches[0] ?? null) : result.matches;
      // The set still open over rows that name one: those rows to pick from, nothing preselected.
      // Only the player read keeps its own choices (his cards, and what other collectors picked).
      const pick = pickFirst ?? checklistChoices(ranked) ?? (onlyPlayerRead(ranked) ? null : namedChoices(ranked));
      // "Pick your card" never lists a row with no set.
      // A parallel the picture match suggested only moves to the top of an open version's choices.
      const matches = pick ? ranked : withParallelHint(pickListRows(ranked), pictured.current?.hints ?? []);
      // No card, or only the player read (no year, set or card #): never a dead end, never a bare name.
      if (matches.length === 0 || onlyPlayerRead(matches) || pick) {
        shown.current = null;
        // What it did read still fills the chips and the search: a miss ends with a card, not a dead end.
        const read = await deps.readChips(capture).catch(() => EMPTY_MISS_READ);
        if (controller.signal.aborted) return;
        if (result.unpinned) {
          missed.current = { capture, result, closest: 0 };
          deps.logMiss(missed.current);
          setSheet({ kind: "none", offline: false, unpinned: true, read });
          return;
        }
        // Never a dead end: with a player read, their real cards are offered to pick from.
        const found = pick ?? (await deps.closest(capture, controller.signal).catch(() => null));
        if (controller.signal.aborted) return;
        closest.current = found;
        // With the year and set read, the log keeps the card as shown: only its # was open.
        missed.current = { capture, result: { ...result, matches: pick ? matches : [] }, closest: found?.cards.length ?? 0 };
        deps.logMiss(missed.current);
        setSheet({
          kind: "none",
          offline: false,
          read,
          ...(found
            ? { closest: { player: found.player, cards: found.cards.map(closestMatch), confirmed: found.cards.map((card) => (card.confirmed ?? 0) >= PICKED_NOTE_MIN), ...(found.read ? { read: found.read } : {}), ...(found.open ? { open: found.open } : {}) } }
            : {}),
        });
        return;
      }
      shown.current = { capture, result: { ...result, matches } };
      // A card the collector picked themselves is theirs to name: only the scan's own read is logged.
      if (!capture.pickedLines?.length) {
        missed.current = { capture, result: { ...result, matches }, closest: 0 };
        deps.logMiss(missed.current);
      }
      setSheet({
        kind: "ready",
        matches,
        how: sheetHow(matches),
        solds: dropped
          ? { status: "done", comp: { status: "version" }, query: null }
          : solds
            ? { status: "done", comp: solds.comp, query: solds.query, ...(solds.queries?.length ? { queries: solds.queries } : {}), ...(solds.similar ? { similar: solds.similar } : {}) }
            : { status: "done", comp: { status: "unavailable" }, query: null },
      });
      // The photo check: only when the server says it is switched on, and only for a raw card the
      // scan knows whose version is still open. A confident pick from the picker's own list is
      // picked for the collector, exactly as a tap on its row. Anything else changes nothing.
      const ask = solds?.photoCheck === true && !dropped ? aiCheckRequestFor(capture, matches[0]) : null;
      if (!ask) return;
      const version = await deps.photoCheck(ask, controller.signal).catch(() => null);
      if (controller.signal.aborted || !version) return;
      photoPick.current = version.name;
      setSheet((now) => (now?.kind === "ready" && now.matches === matches ? { ...now, photoVersion: version } : now));
    },
    [deps],
  );

  /**
   * Read and match a scan. `source`: where a front came from, so a raw card whose front can't pin
   * its year, set or card # asks for the back once ("Flip it over"). Null: never ask (a re-read,
   * or the front and back already together).
   */
  const identify = useCallback(
    async (scanned: ScanCapture, source: ScanSource | null = null, options: { picture?: boolean } = {}) => {
      run.current?.abort();
      const controller = new AbortController();
      run.current = controller;
      waitingBack.current = null;
      closest.current = null;
      photoPick.current = null;
      guesses.current = null;
      // A new photo is not a correction of the card the last sheet showed.
      if (source !== null) correcting.current = null;
      // A new scan (not a re-read of the one on the sheet) asks the picture match once, on its front photo.
      const fresh = source !== null && options.picture !== false && !scanned.named;
      if (fresh) pictured.current = null;
      const reading = photoToRead(scanned);
      const picturing = fresh && reading ? deps.picture(reading, controller.signal).catch(() => null) : null;
      saveScanMiss(null);
      deps.holdFinish(null);
      if (!scanned.pickedLines?.length) {
        pickedClosest.current = null;
        missed.current = null;
      }
      // The scan's own read, never one a pick was added to.
      if (!scanned.pickedLines?.length && !scanned.versionLine && !scanned.gradeLine && !scanned.labelOnly && !scanned.named) {
        scannedRead.current = scanned;
        setCopyRead("ready");
      }
      setError(null);
      setPhoto(scanned.image);
      setBackPhoto(scanned.backImage ?? null);
      // The title says what the scan is doing, as it gets there. Words only: nothing waits on them.
      const showStep = (now: ScanStep) => setSheet((sheet) => (sheet?.kind === "matching" ? { ...sheet, step: now } : sheet));
      setSheet(scanned.kind === "slab" ? { kind: "matching", step: "label" } : { kind: "matching" });
      // Alternates are settled once, here, so the phone and the server read the same lines.
      const settled = await deps.settle(scanned).catch(() => scanned);
      if (controller.signal.aborted) return;
      // What the phone itself read shows under the card while the match is looked up. Never waited on.
      void deps.peek(settled).then(
        (read) => {
          if (read && !controller.signal.aborted) setSheet((now) => (now?.kind === "matching" ? { ...now, read } : now));
        },
        () => {},
      );
      // A raw card's photo look orders "Which version?". A slab's photo is mostly its case and label.
      // Read once per photo: a front kept for "Flip it over" carries its look (or null) back in.
      const look = settled.look === undefined && reading && settled.kind !== "slab" ? await deps.look(reading).catch(() => null) : (settled.look ?? null);
      if (controller.signal.aborted) return;
      let capture: ScanCapture = look ? { ...settled, look } : settled;
      let step = picturing ? await picturing : null;
      if (controller.signal.aborted) return;
      // The picture step ran without the phone's own lines. A /50 or a refractor on them can still move a Holiday number.
      if (step?.use) {
        const [{ refineHolidayStep }, { loadChecklistsFor }, { SCAN_DIRECTORY: directory }] = await Promise.all([
          import("@/lib/scan/picture-step"),
          import("@/lib/cards/checklist-load"),
          import("@/lib/players/scan-directory"),
        ]);
        const refined = await refineHolidayStep(step, [...capture.lines, ...(capture.backLines ?? [])], {
          directory,
          checklists: (card) => loadChecklistsFor({ years: [card.yearLabel], setBrand: card.setBrand, ...(card.sport ? { sport: card.sport } : {}) }, { cache: cachedChecklists }),
        });
        step = { ...step, ...refined };
      }
      let told: NamedCard | null = null;
      if (step) {
        pictured.current = { hash: step.hash, source: "ocr", confidence: step.confidence, proposed: null, hints: step.hints, rejected: false };
        if (step.notice) setNotice(step.notice);
        // A slab's grader, grade and cert from the picture match win. The label's own read is the backup.
        if (step.slab) capture = { ...capture, slabRead: step.slab };
        // Less sure, or it disagrees with our checklist on the card #: the guesses to tap. Nothing is picked for the collector.
        if (step.choices.length > 0) {
          guesses.current = { cards: step.choices, capture, scanned: step.slab ? { ...scanned, slabRead: step.slab } : scanned, source };
          lastCapture.current = { ...capture, versionLine: scanned.versionLine ?? null };
          shown.current = null;
          setSheet({ kind: "none", offline: false, closest: { player: "", cards: step.choices.map(closestMatch), confirmed: step.choices.map(() => false), guess: true } });
          return;
        }
        told = step.use;
      }
      showStep("set");
      let result: ScanMatchResult | null = null;
      if (told) {
        // The scan is read as the card it was told; our checklist and the printed serial still decide the rest.
        const named: ScanCapture = { ...capture, named: told };
        const found = await deps.identify(named, controller.signal).catch(() => null);
        if (controller.signal.aborted) return;
        // Nothing we know fits it, or the card's own print rules it out: the text reader, as before.
        if (found && found.matches.length > 0 && !found.unpinned && nameKey(found.matches[0].playerName) === nameKey(told.playerName)) {
          capture = named;
          result = found;
          if (pictured.current && step) pictured.current = { ...pictured.current, source: step.source === "memory" ? "memory" : "cardsight", proposed: told };
        }
      }
      lastCapture.current = { ...capture, versionLine: scanned.versionLine ?? null };
      if (!result) result = await deps.identify(capture, controller.signal).catch(() => null);
      if (controller.signal.aborted) return;
      const online = deps.online();
      // The search itself failed (offline): nothing more to look up.
      if (!result || !online) {
        const state = sheetStateFrom(result, online);
        if (state.kind === "ready") {
          const listed = pickListRows(state.matches);
          setSheet({ ...state, matches: listed, how: sheetHow(listed) });
        } else {
          setSheet(state);
        }
        return;
      }
      // The front alone can't pin the card: ask for the back first. No sold search runs until
      // the collector scans it or skips.
      if (source && needsBackStep(capture, result, source)) {
        waitingBack.current = { front: { ...scanned, look, ...(capture.slabRead ? { slabRead: capture.slabRead } : {}) }, capture, result };
        setSheet({ kind: "back", matches: result.matches });
        return;
      }
      await finish(capture, result, controller);
    },
    [deps, finish],
  );

  /** "Scan the back": the camera again; both sides are then read as one. A cancel keeps the step. */
  const scanBack = useCallback(async () => {
    const waiting = waitingBack.current;
    if (!waiting) return;
    let back: ScanOutcome = null;
    try {
      back = await deps.scan();
    } catch {
      setError(HUB_COPY.readFailed);
      return;
    }
    if (back === CAMERA_DENIED) {
      setCameraOff({ settings: await deps.canOpenSettings().catch(() => false) });
      return;
    }
    if (!back || waitingBack.current !== waiting) return;
    waitingBack.current = null;
    await identify(withBack(waiting.front, back), null);
  }, [deps, identify]);

  /** "Skip": the front's read goes on as it was, with its last solds. */
  const skipBack = useCallback(() => {
    const waiting = waitingBack.current;
    if (!waiting) return;
    waitingBack.current = null;
    run.current?.abort();
    const controller = new AbortController();
    run.current = controller;
    void finish(waiting.capture, waiting.result, controller);
  }, [finish]);

  /**
   * The collector says the card is the Sapphire Edition (it often prints nothing to say so): the
   * same scan is read again as if it printed SAPPHIRE, and its sales are looked up as that set.
   */
  const asSapphire = useCallback(() => {
    const capture = lastCapture.current;
    if (!capture || capture.lines.some((line) => /\bsapphire\b/i.test(line))) return;
    void identify({ ...capture, lines: [...capture.lines, "SAPPHIRE"] });
  }, [identify]);

  /**
   * The collector said who graded the slab ("Which grader?"), or its grade: the same scan is read
   * again as if the label printed it, and that grade's sales are looked up. Never a raw card's.
   */
  const asGrade = useCallback(
    (grade: string) => {
      const capture = lastCapture.current;
      if (!capture) return;
      void identify(withGradeLine(capture, grade), null);
    },
    [identify],
  );

  /**
   * The collector picked the slab's version ("Which version?"): the same scan is read again as if
   * the label printed it, and that version's sales are looked up by the label's wording. The sheet
   * stays as they left it (the row they promoted, the serial they typed). A failed or offline read
   * keeps the pick and says sold prices are unavailable.
   */
  const asVersion = useCallback(
    async (version: string, rows: ScanMatch[]) => {
      const capture = lastCapture.current;
      if (!capture || rows.length === 0) return;
      run.current?.abort();
      const controller = new AbortController();
      run.current = controller;
      const next = withVersionLine(capture, version);
      lastCapture.current = next;
      // The photo check's pick, read again like any pick: the sheet still says it came from the photo.
      const fromPhoto = photoPick.current === version && rows[0] ? { photoVersion: { name: version, serialRun: rows[0].serialRun } } : {};
      setSheet({ kind: "ready", matches: rows, solds: { status: "looking" }, ...fromPhoto, how: sheetHow(rows) });
      if (!deps.online()) {
        setSheet({ ...versionRereadSheet(rows, null), ...fromPhoto, how: sheetHow(rows) });
        return;
      }
      const solds = await deps.solds(next, rows, controller.signal).catch(() => null);
      if (controller.signal.aborted) return;
      setSheet({ ...versionRereadSheet(rows, solds), ...fromPhoto, how: sheetHow(rows) });
    },
    [deps],
  );

  /** A card picked from the closest choices: the same scan, read again as that card, with its sold prices. */
  const pickClosest = useCallback(
    (index: number) => {
      const correction = correcting.current;
      if (correction) {
        const card = correction[index];
        correcting.current = null;
        if (!card) return;
        const sent = correctionFeedback({ hash: pictured.current?.hash ?? null, match: card, confidence: pictured.current?.confidence ?? null });
        if (sent) deps.feedback(sent);
        if (pictured.current) pictured.current = { ...pictured.current, source: "pick_list", rejected: true };
        const capture = lastCapture.current;
        if (!capture) return;
        void identify(
          {
            ...capture,
            named: {
              playerName: card.playerName,
              sport: card.sport,
              yearLabel: card.yearLabel,
              setBrand: card.setBrand,
              setKnown: card.catalogId != null,
              cardNumber: card.cardNumber,
            },
          },
          null,
        );
        return;
      }
      // One of the picture match's guesses: the collector's tap is the answer, and the scan is read as that card.
      const guessed = guesses.current;
      if (guessed) {
        const card = guessed.cards[index];
        if (!card) return;
        if (pictured.current) pictured.current = { ...pictured.current, source: "pick_list", proposed: card };
        void identify({ ...guessed.capture, named: card }, null);
        return;
      }
      const found = closest.current;
      const capture = lastCapture.current;
      const card = found?.cards[index];
      if (!found || !capture || !card) return;
      // A set picked with the set open is not filed for the next collector: only a card picked from his cards is.
      pickedClosest.current = found.open === "set" ? null : { readKey: found.readKey, card };
      void identify(withPickedCard(capture, card), null);
    },
    [deps, identify],
  );

  /** "Not this card?" on the result: the pick list and the search, nothing pre-picked. */
  function openNotThis() {
    if (sheet?.kind !== "ready" || sheet.matches.length === 0) return;
    correcting.current = sheet.matches;
    guesses.current = null;
    setSheet({ kind: "none", offline: false, ...notThisClosest(sheet.matches) });
  }

  /** "None of these" on the guesses: the same scan goes on the way it always has, from the card's own text. */
  const noneOfThese = useCallback(() => {
    const guessed = guesses.current;
    if (!guessed) return;
    if (pictured.current) pictured.current = { ...pictured.current, rejected: true };
    void identify(guessed.scanned, guessed.source, { picture: false });
  }, [identify]);

  const startScan = useCallback(async () => {
    // Scan again drops the correction. A cancelled camera does too.
    correcting.current = null;
    let capture: ScanOutcome = null;
    setError(null);
    try {
      capture = await deps.scan();
    } catch {
      setCameraOff(null);
      setError(HUB_COPY.readFailed);
      return;
    }
    if (capture === CAMERA_DENIED) {
      // Not a cancel: say why nothing opened, and how to turn it back on.
      setSheet(null);
      setCameraOff({ settings: await deps.canOpenSettings().catch(() => false) });
      return;
    }
    setCameraOff(null);
    if (!capture) {
      setSheet(null);
      return;
    }
    await identify(capture, "camera");
  }, [deps, identify]);

  const pickFromLibrary = useCallback(async () => {
    let capture: ScanCapture | null = null;
    try {
      capture = await deps.pickAndRead();
    } catch {
      setError(HUB_COPY.readFailed);
      return;
    }
    if (capture) await identify(capture, "library");
  }, [deps, identify]);

  useEffect(() => {
    let live = true;
    deps.scannerAvailable().then(
      (yes) => {
        if (live) setAvailable(yes);
      },
      () => {
        if (live) setAvailable(false);
      },
    );
    return () => {
      live = false;
    };
  }, [deps]);

  // The camera (or, from Upload photo, the library) opens on arrival: the fewest taps from here to the card.
  useEffect(() => {
    if (!available || opened.current) return;
    opened.current = true;
    const open = start === "library" ? pickFromLibrary : startScan;
    void open();
  }, [available, pickFromLibrary, start, startScan]);

  useEffect(() => () => run.current?.abort(), []);

  // The result sheet holds real sold prices: a good moment to ask for a review. The iPhone app
  // only, and its own rules decide (never the first launch, once a version, once for this moment).
  useEffect(() => {
    if (sheet?.kind === "ready" && showsRealSolds(sheet.solds)) askForReview("first-scan-solds");
  }, [sheet]);

  /**
   * "Add to my collection": one tap. A card with everything read (and its version picked) is
   * saved right here: a pop, a light haptic, then the collection. No sheet after it, no detour.
   * Anything still missing (a year, a card #) goes to Add card, which asks for it.
   */
  function toAddCard(match: ScanMatch, options: { save: boolean; found?: boolean }) {
    // The collector confirmed this card for this photo: remembered, so the next scan of it needs no picture match.
    const picture = pictured.current;
    const confirmed = picture ? feedbackFor({ ...picture, match, found: options.found === true }) : null;
    if (confirmed) deps.feedback(confirmed);
    pictured.current = null;
    // The collector confirmed the card they picked from the choices: the next scan that reads the same finds it first.
    const picked = pickedClosest.current;
    const suggested = Boolean(picked && match.yearLabel === picked.card.yearLabel && match.setBrand === picked.card.setBrand && match.cardNumber === picked.card.cardNumber);
    if (picked && suggested) {
      deps.confirm(picked.readKey, picked.card);
      pickedClosest.current = null;
    }
    // A scan that missed still ended with a card: logged with how (the search, a suggestion, or the scan's own card).
    if (missed.current) {
      deps.logFinish({ miss: missed.current, path: options.found ? "search" : suggested ? "suggestion" : "scan", added: { sport: match.sport, yearLabel: match.yearLabel, setBrand: match.setBrand } });
      missed.current = null;
    }
    const input = collection && options.save ? cardInputFromScan(match, { photo, accent: nextAccent(collection.cards.length), isPublic: viewerId ? readBrowserVisibilityChoice(viewerId) === true : false }) : null;
    if (collection && input) {
      const firstCard = collection.ready && collection.cards.length === 0;
      const saved = collection.addCard(input);
      // A first card gets "Nice pickup" on Collection, with the sales this sheet showed for it.
      if (firstCard) saveFirstPickup(window.sessionStorage, firstPickupFromScan(saved.card.id, shownCompFor(sheet, match), Date.now()));
      haptic("add");
      run.current?.abort();
      setSheet(null);
      setAdded(true);
      const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
      window.setTimeout(() => router.push("/collection"), reduce ? ADDED_PAUSE_REDUCED_MS : ADDED_PAUSE_MS);
      return;
    }
    const id = newScanId();
    if (photo) saveScan(photo);
    saveScanMatch(scanHandoffFrom(match, id, { autoSave: options.save }));
    router.push(scanAddPath(id));
  }

  /**
   * One tap on a "Find your card" result. The collector named the card, so it goes the way every
   * scanned card goes: saved right here when nothing is left to ask, else Add card asks for it. A
   * search result carries no grade, so it only saves here when the scan was surely a raw card. A
   * slab, or a scan whose kind the camera couldn't tell, goes through Add card, which asks the grade.
   */
  function addFound(match: ScanMatch) {
    const raw = lastCapture.current?.kind === "card";
    toAddCard(match, { save: raw && readyToSave(match), found: true });
  }

  /**
   * "None of these" on a card the scan showed: the search opens right here, filled in with that
   * card's words, instead of sending the collector away to start over.
   */
  function leaveForSearch() {
    const left = shown.current;
    if (sheet?.kind !== "ready" || !left) return stepByStep();
    if (!left.capture.pickedLines?.length) {
      missed.current = { ...left, closest: 0, leftForSearch: true };
      deps.logMiss(missed.current);
    }
    shown.current = null;
    run.current?.abort();
    setSheet({ kind: "none", offline: !deps.online(), read: missReadFromMatch(sheet.matches[0] ?? left.result.matches[0]) });
  }

  function stepByStep() {
    // A card was shown and the collector left it: logged, so we can see what we got wrong.
    if (shown.current && !shown.current.capture.pickedLines?.length) deps.logMiss({ ...shown.current, closest: 0, leftForSearch: true });
    // A miss with the player read: the card they type in next is remembered for that read (once it saves).
    saveScanMiss(sheet?.kind === "none" && closest.current ? closest.current.readKey : null);
    // The miss is held until the card they type saves: that finish is logged as typed.
    deps.holdFinish(missed.current ? { ...missed.current, ...(sheet?.kind === "ready" ? { leftForSearch: true } : {}) } : null);
    missed.current = null;
    if (photo) saveScan(photo);
    router.push("/cards/new");
  }

  async function onWebPhoto(file: File | undefined) {
    if (!file) return;
    try {
      saveScan(await readPhotoFile(file, 960));
      router.push("/cards/new");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : PHOTO_READ_ERROR);
    }
  }

  const closeSheet = () => {
    run.current?.abort();
    waitingBack.current = null;
    correcting.current = null;
    setSheet(null);
  };

  const copyThisRead = async () => {
    const capture = scannedRead.current;
    if (!capture) return;
    const [{ scanReadCopyOf }, { copyText }] = await Promise.all([import("@/lib/scan/copy-read"), import("@/components/share-button")]);
    const top = shown.current?.result.matches[0];
    const line = top ? [top.playerName, top.yearLabel, top.setBrand, top.cardNumber ? `#${top.cardNumber}` : "", top.parallel].filter(Boolean).join(" · ") : "";
    setCopyRead((await copyText(scanReadCopyOf(capture, line))) ? "copied" : "failed");
  };

  const quietRow = (onLibrary: () => void) => (
    <div data-scan-quiet className="flex items-center justify-center gap-2">
      <QuietButton onClick={onLibrary}>
        <ImagePlus className="size-4" strokeWidth={1.75} aria-hidden />
        {HUB_COPY.library}
      </QuietButton>
      <span aria-hidden className="text-zinc-300 dark:text-white/20">
        ·
      </span>
      <TypeItLink />
    </div>
  );

  return (
    <div
      data-scan-hub
      className="relative flex min-h-[calc(100dvh-12.25rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] flex-col md:min-h-[calc(100dvh-14.75rem)]"
    >
      <HitStreakBadge className="absolute top-0 right-0 z-10 min-h-8" />

      <div className="flex min-h-0 flex-1 items-center justify-center py-6">
        <ScanFrame room={cameraOff ? "tight" : available === false ? "note" : "full"} />
      </div>

      <div className="text-center">
        <h1 className="text-[1.75rem] leading-8 font-semibold tracking-tight">{HUB_COPY.title}</h1>
        <p data-scan-line className="mt-2 text-15 leading-5 text-zinc-600 dark:text-zinc-400">
          {HUB_COPY.line}
        </p>
      </div>

      {cameraOff ? (
        <div role="alert" className="mt-6 rounded-2xl border border-zinc-200 p-4 dark:border-white/10">
          <div className="flex items-start gap-3">
            <CameraOff className="mt-0.5 size-5 shrink-0 text-zinc-500 dark:text-zinc-400" strokeWidth={1.75} aria-hidden />
            <div className="min-w-0">
              <h2 className="text-15 font-semibold">{HUB_COPY.cameraOff}</h2>
              <p className="mt-1 text-sm leading-5 text-zinc-600 dark:text-zinc-400">
                {cameraOff.settings ? HUB_COPY.cameraOffBody : HUB_COPY.cameraOffManual}
              </p>
            </div>
          </div>
          {cameraOff.settings ? (
            <QuietButton onClick={() => void deps.openSettings().catch(() => {})} className="mt-3 w-full justify-center border border-zinc-200 dark:border-white/15">
              {HUB_COPY.openSettings}
            </QuietButton>
          ) : null}
        </div>
      ) : null}

      {error ? (
        <p role="alert" className="mt-4 text-center text-sm leading-5 text-rose-600 dark:text-rose-400">
          {error}
        </p>
      ) : null}

      <div data-scan-actions className="mt-6 space-y-2">
        {available === null ? (
          <>
            <div aria-hidden className="skeleton-shimmer h-14 rounded-full" />
            <div aria-hidden className="h-11" />
          </>
        ) : available ? (
          <>
            <PrimaryButton onClick={() => void startScan()} className="min-h-14 gap-2 text-15">
              <ScanLine className="size-5" strokeWidth={1.75} aria-hidden />
              {HUB_COPY.scan}
            </PrimaryButton>
            {quietRow(() => void pickFromLibrary())}
          </>
        ) : (
          <>
            <PhotoFileInputs cameraRef={cameraRef} libraryRef={libraryRef} onPick={(file) => void onWebPhoto(file)} />
            <PrimaryButton onClick={() => cameraRef.current?.click()} className="min-h-14 gap-2 text-15">
              <Camera className="size-5" strokeWidth={1.75} aria-hidden />
              {HUB_COPY.scan}
            </PrimaryButton>
            {quietRow(() => libraryRef.current?.click())}
          </>
        )}
      </div>

      {available === false ? (
        <p data-scan-note className="mx-auto mt-2 max-w-[22rem] text-center text-13 leading-5 text-pretty text-zinc-500 dark:text-zinc-400">
          {deps.nativeApp() ? HUB_COPY.scannerDown : HUB_COPY.readerSoon}
        </p>
      ) : null}

      <div className="mt-6 border-t border-zinc-200 pt-4 dark:border-white/10">
        <HitRevealsSetting quiet />
      </div>

      {notice ? (
        <p data-scan-admin-notice role="status" className="mx-auto mt-3 max-w-[22rem] text-center text-13 leading-5 text-pretty text-zinc-500 dark:text-zinc-400">
          {notice}
        </p>
      ) : null}

      {copyRead !== "idle" && hasTeamBadge(username) ? (
        <div data-scan-copy-read className="mt-2 flex justify-center">
          <QuietButton onClick={() => void copyThisRead()} className="text-zinc-600 hover:bg-zinc-500/10 dark:text-zinc-400">
            {copyRead === "copied" ? <Check className="size-4" strokeWidth={1.75} aria-hidden /> : <Copy className="size-4" strokeWidth={1.75} aria-hidden />}
            <span aria-live="polite">{copyRead === "copied" ? COPY_READ_COPY.copied : copyRead === "failed" ? COPY_READ_COPY.failed : COPY_READ_COPY.copy}</span>
          </QuietButton>
        </div>
      ) : null}

      {added ? <AddedPop photo={photo} /> : null}
      {sheet ? (
        <ConfirmSheet
          photo={photo}
          backPhoto={backPhoto}
          lookup={deps.compLookup}
          state={sheet}
          onConfirm={toAddCard}
          onStepByStep={sheet.kind === "ready" ? leaveForSearch : stepByStep}
          onFind={deps.findCards}
          onAddFound={addFound}
          onRetake={() => void startScan()}
          onSapphire={asSapphire}
          onVersion={asVersion}
          onGrade={asGrade}
          onScanBack={() => void scanBack()}
          onSkipBack={skipBack}
          onPickClosest={pickClosest}
          onNotThis={openNotThis}
          onNoneOfThese={noneOfThese}
          onClose={closeSheet}
        />
      ) : null}
    </div>
  );
}

/** The four corners of the viewfinder: which sides each one draws, and its own rounded corner. */
const FRAME_CORNERS = [
  "top-0 left-0 rounded-tl-[1.75rem] border-t-2 border-l-2",
  "top-0 right-0 rounded-tr-[1.75rem] border-t-2 border-r-2",
  "bottom-0 left-0 rounded-bl-[1.75rem] border-b-2 border-l-2",
  "right-0 bottom-0 rounded-br-[1.75rem] border-r-2 border-b-2",
] as const;

/**
 * The frame's height: what the screen has left once the app's bars, the headline, the actions and
 * the setting are in, so the whole screen fits without a scroll. `note`: a line of help sits under
 * the actions. `tight`: the camera-off panel is showing. Desktop reserves a taller foot.
 */
const FRAME_HEIGHT = {
  full: "h-[clamp(12rem,calc(100dvh-33rem-env(safe-area-inset-top)-env(safe-area-inset-bottom)),22rem)] md:h-[clamp(12rem,calc(100dvh-35.5rem),22rem)]",
  note: "h-[clamp(12rem,calc(100dvh-36rem-env(safe-area-inset-top)-env(safe-area-inset-bottom)),22rem)] md:h-[clamp(12rem,calc(100dvh-38.5rem),22rem)]",
  tight: "h-[clamp(9rem,calc(100dvh-45rem-env(safe-area-inset-top)-env(safe-area-inset-bottom)),14rem)] md:h-[clamp(9rem,calc(100dvh-47.5rem),14rem)]",
} as const;

/**
 * The idle screen's hero: a card-shaped viewfinder waiting for a card. Corner brackets around an
 * empty card, on the same soft purple glow as the "Your card" hero, and one band of light that
 * crosses it once as the screen opens (none under reduced motion). A picture only: the Scan a card
 * button under it is the control.
 */
function ScanFrame({ room }: { room: keyof typeof FRAME_HEIGHT }) {
  const height = FRAME_HEIGHT[room];
  return (
    <div aria-hidden className="pointer-events-none relative flex justify-center">
      <div
        data-frame-glow
        className="absolute top-1/2 left-1/2 aspect-square h-[125%] max-w-full -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(closest-side,rgba(124,58,237,0.5),rgba(91,33,182,0.2)_55%,transparent)] blur-2xl"
      />
      <div data-scan-frame className={`relative aspect-[5/7] ${height}`}>
        <div className="absolute inset-3 overflow-hidden rounded-2xl bg-gradient-to-b from-white/70 to-white/30 shadow-[0_24px_48px_-12px_rgba(9,9,11,0.35)] ring-1 ring-zinc-900/10 dark:from-white/[0.09] dark:to-white/[0.03] dark:shadow-[0_24px_48px_-12px_rgba(9,9,11,0.6)] dark:ring-white/10">
          <div
            data-frame-sweep
            className="absolute -inset-y-[10%] left-0 w-[42%] bg-gradient-to-r from-transparent via-white/40 to-transparent opacity-0 mix-blend-screen motion-safe:animate-[reveal-sweep-final_900ms_cubic-bezier(0.22,1,0.36,1)_380ms_both]"
          />
        </div>
        {FRAME_CORNERS.map((corner) => (
          <span key={corner} data-frame-corner className={`absolute size-9 border-violet-600 dark:border-[#A78BFA] ${corner}`} />
        ))}
        <span className="absolute inset-x-6 top-1/2 h-px -translate-y-1/2 bg-gradient-to-r from-transparent via-violet-600/70 to-transparent dark:via-[#A78BFA]/70" />
      </div>
    </div>
  );
}

function TypeItLink() {
  return (
    <Link
      href="/cards/new"
      className={`inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 text-sm font-semibold text-violet-700 hover:bg-violet-500/10 dark:text-[#A78BFA] ${focusRing}`}
    >
      {HUB_COPY.typeIt}
    </Link>
  );
}
