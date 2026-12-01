/**
 * Sold prices on the typed Add card review ("Worth about"). Off unless this is
 * exactly "1". NEXT_PUBLIC_ so the review step can read it; Next inlines it at
 * build, so off is dead code and a toggle needs a redeploy.
 */
export function quickCompEnabled(
  env: { NEXT_PUBLIC_QUICK_COMP?: string } = {
    NEXT_PUBLIC_QUICK_COMP: process.env.NEXT_PUBLIC_QUICK_COMP,
  },
): boolean {
  return env.NEXT_PUBLIC_QUICK_COMP === "1";
}
