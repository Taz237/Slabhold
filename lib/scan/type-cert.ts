import type { ScanGrade } from "./match";

/**
 * A slab whose label didn't give a cert number. The collector types it, and picks the grader and
 * grade. Saved on the card's own cert field. No grading company is contacted.
 */

export const TYPE_CERT_COPY = {
  link: "Type the cert number",
  cert: "Cert number",
  grader: "Grader",
  grade: "Grade",
  save: "Save cert",
  hint: "The number on the label",
} as const;

export function certEntryOpen(match: { grade: { certNumber?: string | null } | null } | null | undefined): boolean {
  if (!match?.grade) return false;
  return !(match.grade.certNumber ?? "").trim();
}

/** The card with the typed cert, grader and grade. Null when the cert or the grade isn't usable. */
export function applyTypedCert<T extends { grade: ScanGrade | null }>(
  match: T,
  input: { cert: string; company: string; grade: string },
): (T & { grade: ScanGrade }) | null {
  const cert = input.cert.replace(/[\s-]/g, "");
  const company = input.company.trim();
  const number = input.grade.trim();
  if (!/^\d{4,20}$/.test(cert) || !company || company === "Other" || !/^\d+(\.\d)?$/.test(number)) return null;
  return {
    ...match,
    grade: {
      company,
      number,
      qualifier: match.grade?.qualifier ?? "",
      certNumber: cert,
      authentic: false,
      autoGrade: match.grade?.autoGrade ?? "",
    },
  };
}
