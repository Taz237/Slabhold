import type { SoldsState } from "./comp";

/**
 * The scan result sheet is showing real sold prices: the lookup is done and it holds at least one
 * sale. Looking, none found, unavailable, capped or "pick a version" is not that. The scan never
 * shows sample sales (the lookups drop them), so a sale here is a real one.
 */
export function showsRealSolds(solds: SoldsState | undefined): boolean {
  return solds?.status === "done" && solds.comp.status === "ok" && solds.comp.sales.length > 0;
}
