import { parseScanHandoff, type ScanHandoff } from "@/lib/scan/handoff";

// The composer's photo handoff lives on its own, so the composer and feed never load scan code.
export { saveCompose, takeCompose } from "@/lib/compose-handoff";

const SCAN_KEY = "cardflip.scan";
const SCAN_MATCH_KEY = "cardflip.scan-match";
const SCAN_MISS_KEY = "cardflip.scan-miss";
const SCAN_MISS_FINISH_KEY = "cardflip.scan-miss-finish";

function storage(): Storage | null {
  try {
    if (typeof sessionStorage === "undefined") return null;
    return sessionStorage;
  } catch {
    return null;
  }
}

export function saveScan(dataUrl: string) {
  try {
    storage()?.setItem(SCAN_KEY, dataUrl);
  } catch {
    // A blocked store must not crash the scan handoff.
  }
}

/** The scan photo without taking it, so a render can read it more than once. */
export function peekScan(): string | null {
  try {
    return storage()?.getItem(SCAN_KEY) ?? null;
  } catch {
    return null;
  }
}

export function takeScan() {
  try {
    const store = storage();
    if (!store) return null;
    const value = store.getItem(SCAN_KEY);
    if (value) store.removeItem(SCAN_KEY);
    return value;
  } catch {
    return null;
  }
}

/** The last handoff read or saved in this tab, so every render gets the same object. */
let scanMatch: ScanHandoff | null = null;

/** The scan's chosen match for Add card. Session only, never a URL: it can hold a cert number. */
export function saveScanMatch(handoff: ScanHandoff) {
  scanMatch = handoff;
  try {
    storage()?.setItem(SCAN_MATCH_KEY, JSON.stringify(handoff));
  } catch {
    // Blocked storage: the in-memory copy still carries this tab to Add card.
  }
}

/** The handoff for this scan id, or null. Kept until clearScanMatch, so a reload still has it. */
export function readScanMatch(id: string): ScanHandoff | null {
  if (scanMatch?.id === id) return scanMatch;
  try {
    const parsed = parseScanHandoff(storage()?.getItem(SCAN_MATCH_KEY) ?? null);
    if (parsed?.id !== id) return null;
    scanMatch = parsed;
    return parsed;
  } catch {
    return null;
  }
}

/** Drop the handoff, cert included, once the card is saved or the scan is abandoned. */
export function clearScanMatch() {
  scanMatch = null;
  try {
    storage()?.removeItem(SCAN_MATCH_KEY);
  } catch {
    // Nothing stored to clear.
  }
}


/**
 * A scan read a player and found no card, and the collector went to type it in: the read's key
 * (lib/scan/closest.ts), kept until the card is saved so what they typed can be remembered for the
 * next scan that reads the same. Null clears it. Text only.
 */
export function saveScanMiss(readKey: string | null) {
  try {
    if (readKey) storage()?.setItem(SCAN_MISS_KEY, readKey);
    else storage()?.removeItem(SCAN_MISS_KEY);
  } catch {
    // A blocked store must not crash the scan.
  }
}

/**
 * A miss the collector left for "Add it step by step": why it missed (JSON, lib/scan/miss-finder.ts),
 * kept until the card they type saves, so the finish is logged as typed. Null clears it. Text only.
 */
export function saveScanMissFinish(pending: string | null) {
  try {
    if (pending) storage()?.setItem(SCAN_MISS_FINISH_KEY, pending);
    else storage()?.removeItem(SCAN_MISS_FINISH_KEY);
  } catch {
    // A blocked store must not crash the scan.
  }
}

/** The held miss, taken once. Null when there is none. */
export function takeScanMissFinish(): string | null {
  try {
    const store = storage();
    if (!store) return null;
    const value = store.getItem(SCAN_MISS_FINISH_KEY);
    if (value) store.removeItem(SCAN_MISS_FINISH_KEY);
    return value;
  } catch {
    return null;
  }
}

/** The pending miss's read key, taken once. Null when there is none. */
export function takeScanMiss(): string | null {
  try {
    const store = storage();
    if (!store) return null;
    const value = store.getItem(SCAN_MISS_KEY);
    if (value) store.removeItem(SCAN_MISS_KEY);
    return value;
  } catch {
    return null;
  }
}

/**
 * Whether a miss is waiting on a typed card, without taking it. The add-card form asks this
 * before it loads lib/scan/typed-confirm.ts, so a save with no miss never downloads it.
 */
export function scanMissHeld(): boolean {
  try {
    const store = storage();
    return Boolean(store && (store.getItem(SCAN_MISS_KEY) || store.getItem(SCAN_MISS_FINISH_KEY)));
  } catch {
    return false;
  }
}
