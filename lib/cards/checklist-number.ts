/**
 * "BCP-52", "bcp 52" and "#BCP52" are one number. On its own so a screen that only compares card
 * numbers (lib/scan/handoff.ts) doesn't load the rest of the checklist code with it.
 */
export function checklistNumberKey(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}
