import { comparePhotos, type PhotoScore } from "./align";
import { COLOR_VETO, MATCH_MIN_INLIERS, THUMB_LONG_SIDE } from "./constants";
import { buildPhotoRecord, type PhotoRecord } from "./features";

/**
 * The offline compare. The script and the CI test both call this, so the numbers are the
 * production decision, not a second copy of it.
 */

export type EvalPhoto = { id: string; w: number; h: number; rgb: Uint8Array };

export type EvalInput = {
  photos: readonly EvalPhoto[];
  sameGroups: Readonly<Record<string, readonly string[]>>;
  lookalikes: readonly (readonly [string, string])[];
};

export type PairScore = { a: string; b: string; inliers: number; color: number | null; match: boolean; group?: string };

export type EvalReport = {
  same: PairScore[];
  topDifferent: PairScore[];
  lookalikes: PairScore[];
  samePairs: number;
  sameMatched: number;
  differentPairs: number;
  differentMatched: number;
  /** Lowest inlier count among same-card pairs, and the highest among different cards. */
  sameLow: number | null;
  differentHigh: number | null;
  /** sameLow minus differentHigh. Positive means every same card scored above every different card. */
  margin: number | null;
  skipped: string[];
};

function groupsOf(sameGroups: EvalInput["sameGroups"]): Map<string, Set<string>> {
  const groups = new Map<string, Set<string>>();
  for (const [name, ids] of Object.entries(sameGroups)) {
    for (const id of ids) {
      const set = groups.get(id) ?? new Set<string>();
      set.add(name);
      groups.set(id, set);
    }
  }
  return groups;
}

function sharedGroup(groups: Map<string, Set<string>>, left: string, right: string): string | null {
  const names = groups.get(left);
  if (!names) return null;
  for (const name of names) if (groups.get(right)?.has(name)) return name;
  return null;
}

function scoreOf(left: PhotoRecord | null, right: PhotoRecord | null): PhotoScore {
  if (!left || !right) return { inliers: 0, color: null, match: false };
  return comparePhotos(left, right);
}

function pair(a: string, b: string, score: PhotoScore, group?: string): PairScore {
  const [first, second] = a < b ? [a, b] : [b, a];
  return { a: first, b: second, inliers: score.inliers, color: score.color, match: score.match, ...(group ? { group } : {}) };
}

export function evaluatePhotoMemory(input: EvalInput): EvalReport {
  const records = new Map<string, PhotoRecord | null>();
  const skipped: string[] = [];
  for (const photo of input.photos) {
    if (!Number.isInteger(photo.w) || !Number.isInteger(photo.h) || photo.w < 1 || photo.h < 1 || photo.rgb.length !== photo.w * photo.h * 3) {
      records.set(photo.id, null);
      skipped.push(photo.id);
      continue;
    }
    const record = buildPhotoRecord(photo.w, photo.h, photo.rgb);
    records.set(photo.id, record);
    if (!record) skipped.push(photo.id);
  }
  const ids = [...records.keys()].sort();
  const groups = groupsOf(input.sameGroups);
  const same: PairScore[] = [];
  const different: PairScore[] = [];
  for (let i = 0; i < ids.length; i += 1) {
    for (let j = i + 1; j < ids.length; j += 1) {
      const group = sharedGroup(groups, ids[i], ids[j]);
      const scored = pair(ids[i], ids[j], scoreOf(records.get(ids[i]) ?? null, records.get(ids[j]) ?? null), group ?? undefined);
      if (group) same.push(scored);
      else different.push(scored);
    }
  }
  same.sort((left, right) => (left.group ?? "").localeCompare(right.group ?? "") || left.a.localeCompare(right.a) || left.b.localeCompare(right.b));
  const topDifferent = [...different].sort((left, right) => right.inliers - left.inliers || (left.color ?? 999) - (right.color ?? 999) || left.a.localeCompare(right.a)).slice(0, 10);
  const sameLow = same.length ? Math.min(...same.map((row) => row.inliers)) : null;
  const differentHigh = different.length ? Math.max(...different.map((row) => row.inliers)) : null;
  const lookalikes = input.lookalikes.map(([left, right]) => pair(left, right, scoreOf(records.get(left) ?? null, records.get(right) ?? null)));
  return {
    same,
    topDifferent,
    lookalikes,
    samePairs: same.length,
    sameMatched: same.filter((row) => row.match).length,
    differentPairs: different.length,
    differentMatched: different.filter((row) => row.match).length,
    sameLow,
    differentHigh,
    margin: sameLow === null || differentHigh === null ? null : sameLow - differentHigh,
    skipped,
  };
}

function colorText(color: number | null): string {
  return color === null ? "na" : color.toFixed(2);
}

export function formatPhotoMemoryReport(report: EvalReport): string {
  const lines = [`THUMB_LONG_SIDE=${THUMB_LONG_SIDE}`, `MATCH_MIN_INLIERS=${MATCH_MIN_INLIERS}`, `COLOR_VETO=${COLOR_VETO}`];
  for (const row of report.same) lines.push(`SAME ${row.group} ${row.a} ${row.b} inliers=${row.inliers} color=${colorText(row.color)} match=${row.match ? "yes" : "no"}`);
  lines.push("TOP_DIFFERENT");
  for (const row of report.topDifferent) lines.push(`DIFFERENT ${row.a} ${row.b} inliers=${row.inliers} color=${colorText(row.color)}`);
  lines.push("LOOKALIKES");
  for (const row of report.lookalikes) lines.push(`LOOKALIKE ${row.a} ${row.b} inliers=${row.inliers} color=${colorText(row.color)} match=${row.match ? "yes" : "no"}`);
  for (const id of report.skipped) lines.push(`SKIP ${id}`);
  lines.push(`SAME_PAIRS=${report.samePairs}`);
  lines.push(`SAME_MATCHED=${report.sameMatched}`);
  lines.push(`DIFFERENT_PAIRS=${report.differentPairs}`);
  lines.push(`DIFFERENT_MATCHED=${report.differentMatched}`);
  lines.push(`SAME_LOW=${report.sameLow === null ? "na" : report.sameLow}`);
  lines.push(`DIFFERENT_HIGH=${report.differentHigh === null ? "na" : report.differentHigh}`);
  lines.push(`MARGIN=${report.margin === null ? "na" : report.margin}`);
  return `${lines.join("\n")}\n`;
}
