import { saveScan, saveScanMatch, saveScanMiss, saveScanMissFinish, takeScan } from "@/lib/capture";
import type { ScanHandoff } from "@/lib/scan/handoff";

/**
 * Hand a claimed hit to Add card. Anything an earlier scan left behind goes first, so its photo can
 * never land on this card and its miss is never logged as this one.
 */
export function stageHit(handoff: ScanHandoff, photo: string | null) {
  takeScan();
  saveScanMiss(null);
  saveScanMissFinish(null);
  if (photo) saveScan(photo);
  saveScanMatch(handoff);
}
