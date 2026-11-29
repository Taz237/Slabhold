import { checklistNumberKey, sameChecklistProduct, type ChecklistProduct } from "@/lib/cards/checklists";

/**
 * Self-heal for the checklist store. A scan that read its year and set, and found no checklist we
 * can use for them (or one that doesn't have the card # it printed), asks for that checklist: one
 * small request, sent after the scan has its answer and never waited on.
 *
 * Text only, and little of it: the set, the year, the sport and why. No photo, no player, no card
 * #, no read lines, nothing about who scanned. The request is queued (POST /api/scan/checklist-gap);
 * the fetch itself runs later through the same importers the store was built with
 * (scripts/heal-checklists.ts). Pure, so the hub only wires it.
 */

export type ChecklistGapReason =
  /** No checklist for this year and set, in the store or the cache. */
  | "no_checklist"
  /** A checklist loaded, and the card # the card printed is not on it. */
  | "number_missing";

export type ChecklistGap = { sport: string; year: string; set: string; reason: ChecklistGapReason };

const GAP_SPORTS = new Set(["Baseball", "Basketball", "Football", "Hockey", "Soccer"]);
const YEAR = /^(?:19|20)\d{2}(?:-\d{2})?$/;
const MAX_SET = 60;
const MAX_SET_WORDS = 6;

/** A set name as a card prints one: letters, digits, "&", "'" and "-". Never a sentence, never a long number. */
export function gapSetName(value: unknown): string {
  if (typeof value !== "string") return "";
  const name = value.replace(/\s+/g, " ").trim();
  if (!name || name.length > MAX_SET || name.split(" ").length > MAX_SET_WORDS) return "";
  if (!/^[A-Za-z0-9&'’ -]+$/.test(name) || /\d{5,}/.test(name) || !/[A-Za-z]{2}/.test(name)) return "";
  return name;
}

/** A gap with every field checked, or null. Used on what the phone sends and on what the route receives. */
export function checklistGapFrom(value: unknown): ChecklistGap | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const set = gapSetName(raw.set);
  const year = typeof raw.year === "string" ? raw.year.trim() : "";
  const sport = typeof raw.sport === "string" && GAP_SPORTS.has(raw.sport) ? raw.sport : "";
  const reason = raw.reason === "no_checklist" || raw.reason === "number_missing" ? raw.reason : null;
  if (!set || !YEAR.test(year) || !reason) return null;
  return { sport, year, set, reason };
}

/** The year, set and card # a scan read (match.ts scanSetKey). */
export type GapScanKey = { years: readonly string[]; setBrand: string; sport: string; cardNumber: string };

/**
 * The checklist this scan needed and didn't have, or null. `loaded` is everything the scan's
 * checklist load returned (the store's files and the cache).
 *   - nothing for the year and set: "no_checklist";
 *   - a list for them without the card # the card printed: "number_missing".
 * With two years possible (a © year and the one before), a list for either is a list.
 */
export function checklistGapOf(key: GapScanKey | null, loaded: readonly ChecklistProduct[]): ChecklistGap | null {
  if (!key || key.years.length === 0) return null;
  const mine = loaded.filter(
    (product) =>
      key.years.some((yearLabel) => sameChecklistProduct(product, { yearLabel, setBrand: key.setBrand })) &&
      (!key.sport || product.sport.toLowerCase() === key.sport.toLowerCase()),
  );
  let reason: ChecklistGapReason | null = null;
  if (mine.length === 0) reason = "no_checklist";
  else if (key.cardNumber) {
    const number = checklistNumberKey(key.cardNumber);
    const listed = mine.some((product) => product.sections.some((section) => section.cards.some(([cardNumber]) => checklistNumberKey(cardNumber) === number)));
    if (number && !listed) reason = "number_missing";
  }
  if (!reason) return null;
  return checklistGapFrom({ sport: key.sport, year: mine[0]?.yearLabel ?? key.years[0], set: key.setBrand, reason });
}

/** One gap, one key: "football|2024|panini absolute". */
export function gapKey(gap: Pick<ChecklistGap, "sport" | "year" | "set">): string {
  return [gap.sport, gap.year, gap.set].map((part) => part.toLowerCase().replace(/\s+/g, " ").trim()).join("|");
}

/** The server log's line for a gap: the four fields and nothing else. */
export function gapLogLine(gap: ChecklistGap): string {
  return `[checklist-gap] ${JSON.stringify({ sport: gap.sport, year: gap.year, set: gap.set, reason: gap.reason })}`;
}

/**
 * Sends each gap once per session, and never makes the scan wait: it returns before the request
 * starts, and a request that fails or throws is dropped silently. `send` is the POST.
 */
export function gapQueue(send: (gap: ChecklistGap) => Promise<unknown>): (gap: ChecklistGap | null) => void {
  const sent = new Set<string>();
  return (gap) => {
    if (!gap) return;
    const key = `${gapKey(gap)}|${gap.reason}`;
    if (sent.has(key)) return;
    sent.add(key);
    // A later turn of the loop: nothing here runs before the scan's own answer is on its way.
    setTimeout(() => {
      try {
        void send(gap).catch(() => {});
      } catch {
        // A send that throws is a gap not asked for: the scan is untouched.
      }
    }, 0);
  };
}
