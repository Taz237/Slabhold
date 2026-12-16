import { isUuid, MAX_CARD_VALUE_IDS } from "@/lib/value/card-value-access";
import { peekCardValue } from "@/lib/value/card-value-memory";
import type { CardValueResult } from "@/lib/value/types";
import { isShareAbort } from "@/lib/share/sheet";
import type { SportsCard } from "@/lib/types";
import type { CollectionExportFile } from "./export-csv";

export type CollectionFileShare = (data: { files: File[]; title: string }) => Promise<void>;

export type DeliverCollectionDeps = {
  share?: CollectionFileShare;
  canShare?: (data: { files: File[] }) => boolean;
  download?: (file: File) => void;
};

/**
 * Hand the file to the share sheet when it can take a file (the iPhone app's
 * web view included). Otherwise save it with a normal download link.
 * Cancelling the sheet does not also download.
 */
export async function deliverCollectionFile(
  file: CollectionExportFile,
  deps: DeliverCollectionDeps = {},
): Promise<"shared" | "downloaded" | "cancelled"> {
  const blob = new File([file.text], file.filename, { type: "text/csv;charset=utf-8" });
  const share = deps.share ?? browserShare();
  const canShare = deps.canShare ?? browserCanShare();
  const download = deps.download ?? browserDownload;
  const payload = { files: [blob], title: "Slabhold collection" };
  if (share && canShare(payload)) {
    try {
      await share(payload);
      return "shared";
    } catch (error) {
      if (isShareAbort(error)) return "cancelled";
    }
  }
  download(blob);
  return "downloaded";
}

function browserShare(): CollectionFileShare | undefined {
  if (typeof navigator === "undefined" || typeof navigator.share !== "function") return undefined;
  return (data) => navigator.share(data);
}

function browserCanShare(): (data: { files: File[] }) => boolean {
  return (data) => {
    if (typeof navigator === "undefined" || typeof navigator.share !== "function") return false;
    // No canShare: try the sheet. A rejection that is not a cancel falls back to download.
    if (typeof navigator.canShare !== "function") return true;
    try {
      return navigator.canShare(data);
    } catch {
      return false;
    }
  };
}

function browserDownload(file: File): void {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export type ValuesForExportDeps = {
  remembered?: (id: string) => CardValueResult | null;
  fetchImpl?: typeof fetch;
};

/**
 * Values for this collector's cards only.
 * A value the page already holds is kept. The rest come from the existing
 * card-values read, and only for ids that belong to these cards.
 * A failed read leaves those cells blank.
 */
export async function valuesForExport(
  cards: readonly SportsCard[],
  deps: ValuesForExportDeps = {},
): Promise<Map<string, CardValueResult | null>> {
  const remembered = deps.remembered ?? peekCardValue;
  const out = new Map<string, CardValueResult | null>();
  const missing: string[] = [];
  for (const card of cards) {
    const held = remembered(card.id);
    if (held) {
      out.set(card.id, held);
      continue;
    }
    out.set(card.id, null);
    if (isUuid(card.id)) missing.push(card.id);
  }
  if (missing.length === 0) return out;
  const fetchImpl = deps.fetchImpl ?? (typeof fetch === "function" ? fetch : undefined);
  if (!fetchImpl) return out;
  try {
    const fetched = await fetchOwnValues(missing, fetchImpl);
    for (const id of missing) {
      const value = fetched.get(id);
      if (value) out.set(id, value);
    }
  } catch {
    // The spreadsheet still exports. Cells we could not read stay blank.
  }
  return out;
}

async function fetchOwnValues(
  ids: readonly string[],
  fetchImpl: typeof fetch,
): Promise<Map<string, CardValueResult>> {
  const allowed = new Set(ids);
  const out = new Map<string, CardValueResult>();
  for (let index = 0; index < ids.length; index += MAX_CARD_VALUE_IDS) {
    const batch = ids.slice(index, index + MAX_CARD_VALUE_IDS);
    const res = await fetchImpl(`/api/card-values?ids=${encodeURIComponent(batch.join(","))}`);
    if (!res.ok) throw new Error("failed");
    const body = (await res.json()) as { values?: Record<string, CardValueResult> };
    for (const [id, value] of Object.entries(body.values ?? {})) {
      if (allowed.has(id) && value) out.set(id, value);
    }
  }
  return out;
}
