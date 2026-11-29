import { loadChecklistsFor } from "@/lib/cards/checklist-load";
import type { ChecklistProduct } from "@/lib/cards/checklists";
import { SCAN_DIRECTORY } from "@/lib/players/scan-directory";
import { checklistGapOf, gapQueue, type ChecklistGap } from "./checklist-heal";
import { scanSetKey, type ScanRead } from "./match";

/**
 * Self-heal, as the scan hub calls it once a scan has its answer: the year and set this scan read
 * have no usable checklist, so ask for one (POST /api/scan/checklist-gap: the set, year, sport and
 * reason, nothing else). Loaded on demand and never awaited by the scan.
 */

let queue: ((gap: ChecklistGap | null) => void) | null = null;

export async function askForChecklist(read: ScanRead, loaded: readonly ChecklistProduct[], send: (gap: ChecklistGap) => Promise<unknown>): Promise<void> {
  const key = scanSetKey(read, SCAN_DIRECTORY);
  if (!key) return;
  // A scan that had no reason to load its checklist still has one in the store: look before asking.
  const lists = loaded.length > 0 ? loaded : await loadChecklistsFor(key);
  queue ??= gapQueue(send);
  queue(checklistGapOf(key, lists));
}
