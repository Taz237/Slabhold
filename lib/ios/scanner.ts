import type { ScanCapture } from "@/lib/scan/session";

/**
 * The native card scanner's results (ios-app SlabholdScanner, PR 10): a
 * full-screen camera the collector taps to take (or a library photo picked on
 * the camera screen), the card's photo and Apple Vision text reading on the
 * phone. Only the read text and the photos come
 * back. The plugin calls live in lib/ios/native.ts, like every Capacitor import;
 * this file only checks what comes back, so no plugin code ships in a route's
 * first load. Builds without the plugin report unavailable, and the scan hub
 * falls back to a photo.
 */

export type RawScan = {
  cancelled?: boolean;
  /** With `cancelled`: camera access is off for Slabhold, so the camera never opened. */
  denied?: unknown;
  lines?: unknown;
  backLines?: unknown;
  /** The photo to save and show: the whole slab, holder or card, or the photo as it was taken or picked. */
  image?: unknown;
  /** The tight crop the phone read the border color from. Only for our own reads, never saved or shown. An older build sends none. */
  readImage?: unknown;
  kind?: unknown;
  border?: unknown;
  /** New keys, all optional, so an older app build still works: each line's next best readings. */
  alternates?: unknown;
  backAlternates?: unknown;
  /** A slab's cert number from its barcode. */
  cert?: unknown;
  /** The back's straightened photo (front then back), for the reveal. */
  backImage?: unknown;
  /** The camera asked for the back, whether it was taken or skipped. */
  backAsked?: unknown;
  /**
   * One entry per front line, same order (CardTextReader.swift, CardRead.jsObject). Optional: an
   * older app build sends none, and a list that doesn't line up with `lines` is dropped whole.
   * boxes: [x, y, width, height] in the straightened crop, each 0...1, origin bottom left
   * (Apple Vision's own), so a slab's label strip is the top of the crop: y near 1.
   */
  boxes?: unknown;
  /** How sure Vision was of each line, 0...1. */
  confidences?: unknown;
  /** Which pass read each line: "card", "label", "serial", "vote" or "edge". */
  sources?: unknown;
};

export const SCANNER_PLUGIN = "SlabholdScanner";

const MAX_LINES = 80;
const MAX_LINE_LENGTH = 200;
/** About 4 MB of base64: a 1280px JPEG is far under this. */
const MAX_IMAGE_LENGTH = 4_000_000;

function lines(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  return value
    .filter((line): line is string => typeof line === "string")
    .slice(0, MAX_LINES)
    .map((line) => line.slice(0, MAX_LINE_LENGTH));
}

const MAX_ALTERNATES = 3;

/** One list of alternates per line, capped like lines. Null when missing or not a list of lists. */
function alternates(value: unknown, count: number): string[][] | null {
  if (!Array.isArray(value) || !value.every((item) => Array.isArray(item))) return null;
  return (value as unknown[][]).slice(0, count).map((list) =>
    list
      .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
      .slice(0, MAX_ALTERNATES)
      .map((item) => item.slice(0, MAX_LINE_LENGTH)),
  );
}

/** A cert number is 7 to 12 digits and nothing else. */
function cert(value: unknown): string | null {
  return typeof value === "string" && /^\d{7,12}$/.test(value) ? value : null;
}

function image(value: unknown): string | null {
  if (typeof value !== "string" || !value || value.length > MAX_IMAGE_LENGTH) return null;
  if (value.startsWith("data:image/jpeg;base64,") || value.startsWith("data:image/png;base64,")) return value;
  if (/^[A-Za-z0-9+/=]+$/.test(value)) return `data:image/jpeg;base64,${value}`;
  return null;
}

/** The passes the phone names (TextLine.source). Anything else is dropped with the whole list. */
const LINE_SOURCES = new Set(["card", "label", "serial", "vote", "edge"]);
/** Vision's boxes can poke a hair past the crop. Further out than this is not a box. */
const BOX_SLACK = 0.05;

const unit = (value: unknown, slack = 0): value is number => typeof value === "number" && Number.isFinite(value) && value >= -slack && value <= 1 + slack;
const clamp = (value: number) => Math.min(1, Math.max(0, value));

/** One [x, y, width, height] per line, each 0...1 (origin bottom left). Null unless every entry is a box. */
function boxes(value: unknown, count: number): number[][] | null {
  if (!Array.isArray(value) || value.length !== count) return null;
  const out: number[][] = [];
  for (const item of value) {
    if (!Array.isArray(item) || item.length !== 4 || !item.every((part) => unit(part, BOX_SLACK))) return null;
    out.push((item as number[]).map(clamp));
  }
  return out;
}

/** One confidence per line, 0...1. Null unless every entry is one. */
function confidences(value: unknown, count: number): number[] | null {
  if (!Array.isArray(value) || value.length !== count || !value.every((item) => unit(item))) return null;
  return [...(value as number[])];
}

/** One known pass name per line. Null unless every entry is one. */
function sources(value: unknown, count: number): string[] | null {
  if (!Array.isArray(value) || value.length !== count) return null;
  if (!value.every((item) => typeof item === "string" && LINE_SOURCES.has(item))) return null;
  return [...(value as string[])];
}

/** A plugin result checked field by field. Null on cancel or anything unusable. */
export function scanCaptureFrom(raw: unknown): ScanCapture | null {
  if (!raw || typeof raw !== "object") return null;
  const scan = raw as RawScan;
  if (scan.cancelled) return null;
  const front = lines(scan.lines);
  if (!front) return null;
  const back = lines(scan.backLines);
  const capture: ScanCapture = {
    lines: front,
    backLines: back,
    image: image(scan.image),
    kind: scan.kind === "card" || scan.kind === "slab" ? scan.kind : null,
    border: borderColorName(scan.border),
  };
  // The newer app build's extras, only when it sent them: an older build's result is unchanged.
  const frontAlternates = alternates(scan.alternates, front.length);
  if (frontAlternates) capture.alternates = frontAlternates;
  const backAlternates = back ? alternates(scan.backAlternates, back.length) : null;
  if (backAlternates) capture.backAlternates = backAlternates;
  const barcode = cert(scan.cert);
  if (barcode) capture.cert = barcode;
  // Where each front line sits, how sure Vision was and which pass read it. Only when the phone
  // sent a string for every line (so nothing shifted) and each list has one entry per line.
  // An older build sends none of them, and its result is unchanged.
  const whole = Array.isArray(scan.lines) && scan.lines.length === front.length && scan.lines.every((line) => typeof line === "string");
  if (whole && front.length > 0) {
    const where = boxes(scan.boxes, front.length);
    if (where) capture.boxes = where;
    const sure = confidences(scan.confidences, front.length);
    if (sure) capture.confidences = sure;
    const passes = sources(scan.sources, front.length);
    if (passes) capture.sources = passes;
  }
  const reading = image(scan.readImage);
  if (reading) capture.readImage = reading;
  // Front then back: the back's photo, only beside its read, and that the camera asked at all.
  const backPhoto = back ? image(scan.backImage) : null;
  if (backPhoto) capture.backImage = backPhoto;
  if (scan.backAsked === true) capture.backAsked = true;
  return capture;
}

/** The scanner never opened because camera access is off for Slabhold. */
export const CAMERA_DENIED = "denied";
export type ScanOutcome = ScanCapture | typeof CAMERA_DENIED | null;

/** scanCaptureFrom, plus the one cancel the hub must not swallow: camera access is off. */
export function scanOutcomeFrom(raw: unknown): ScanOutcome {
  const capture = scanCaptureFrom(raw);
  if (capture) return capture;
  if (!raw || typeof raw !== "object") return null;
  const scan = raw as RawScan;
  return scan.cancelled === true && scan.denied === true ? CAMERA_DENIED : null;
}

/**
 * The border's color name from the phone's [hue, saturation, brightness]
 * (each 0...1). Null when it's not a clear color (white, grey, black, washed
 * out): then it never breaks a tie. Pink/Red cards read pink or red.
 */
export function borderColorName(value: unknown): string | null {
  if (!Array.isArray(value) || value.length !== 3 || !value.every((part) => typeof part === "number" && part >= 0 && part <= 1)) {
    return null;
  }
  const [hue, saturation, brightness] = value as number[];
  if (saturation < 0.3 || brightness < 0.25) return null;
  const degrees = hue * 360;
  if (degrees >= 345 || degrees < 12) return "red";
  if (degrees < 40) return "orange";
  if (degrees < 70) return "gold";
  if (degrees < 165) return "green";
  if (degrees < 200) return "aqua";
  if (degrees < 255) return "blue";
  if (degrees < 290) return "purple";
  return "pink";
}
