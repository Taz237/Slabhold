import { parseGrade, RAW_GRADE } from "@/lib/card-options";
import { SCAN_HANDOFF_VERSION, type ScanHandoff } from "@/lib/scan/handoff";
import { isNotSureParallel } from "@/lib/value/match-confidence";
import type { HitCard } from "./claim";

// Apart from claim.ts: the card page only needs the link, not the scan code.

/** The parallel when the breaker knew it, or "". */
export function hitParallel(card: Pick<HitCard, "parallel">): string {
  return isNotSureParallel(card.parallel) ? "" : card.parallel.trim();
}

/**
 * The hit as Add card takes a scan. The breaker typed or scanned these and can see the card, so they
 * are filled in, and Add card opens on Review for the new owner to check. It never saves on its own.
 * A field the breaker left empty stays empty and is asked. No cert, serial, price or note is ever
 * carried: the new owner reads the serial off their own card.
 */
export function hitHandoff(card: HitCard, id: string): ScanHandoff {
  const grade = parseGrade(card.grade);
  const graded = Boolean(grade.company) && grade.company !== RAW_GRADE;
  // "Parallel (not sure)" is a question the breaker left open, so the new owner is asked it.
  const parallel = hitParallel(card);
  const sure = (value: string) => (value.trim() ? ("sure" as const) : ("unsure" as const));
  return {
    v: SCAN_HANDOFF_VERSION,
    id,
    catalogId: null,
    playerName: card.playerName,
    sport: card.sport,
    yearLabel: card.yearLabel,
    setBrand: card.setBrand,
    cardNumber: card.cardNumber,
    parallel,
    serialRun: card.serialRun,
    serialNo: "",
    isRookie: card.isRookie,
    isAuto: card.isAuto,
    ...(card.isRelic ? { isRelic: true } : {}),
    grade: graded ? { company: grade.company, number: grade.number, qualifier: card.gradeQualifier, certNumber: "", authentic: false, autoGrade: "" } : null,
    sureness: { player: sure(card.playerName), year: sure(card.yearLabel), set: sure(card.setBrand), number: sure(card.cardNumber), parallel: sure(parallel) },
    autoSave: false,
    insertName: "",
  };
}
