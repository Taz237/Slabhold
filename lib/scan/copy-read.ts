import type { ScanCapture } from "./session";

/**
 * "Copy this read" (team only): a scan's text as JSON, ready to paste into a bake-off fixture.
 * The lines, each line's place, how sure the phone was and what the sheet showed. Never the photo,
 * and never a real cert: any run of 7 or more digits keeps its length with made-up digits.
 */

export const COPY_READ_COPY = { copy: "Copy this read", copied: "Copied", failed: "Couldn't copy" } as const;

const MADE_UP = "1234567890";
const masked = (text: string) => text.replace(/\d{7,}/g, (digits) => MADE_UP.repeat(Math.ceil(digits.length / MADE_UP.length)).slice(0, digits.length));

type Copied = Pick<ScanCapture, "lines" | "backLines" | "kind"> & Partial<Pick<ScanCapture, "image" | "boxes" | "confidences" | "sources" | "alternates" | "cert">> & { backImage?: string | null };

export function scanReadCopyOf(capture: Copied, shown: string): string {
  return JSON.stringify(
    {
      kind: capture.kind,
      lines: capture.lines.map(masked),
      ...(capture.backLines ? { backLines: capture.backLines.map(masked) } : {}),
      ...(capture.boxes ? { boxes: capture.boxes } : {}),
      ...(capture.confidences ? { confidences: capture.confidences } : {}),
      ...(capture.sources ? { sources: capture.sources } : {}),
      ...(capture.alternates ? { alternates: capture.alternates.map((line) => line.map(masked)) } : {}),
      ...(capture.cert ? { cert: masked(capture.cert) } : {}),
      shown: masked(shown),
    },
    null,
    1,
  );
}
