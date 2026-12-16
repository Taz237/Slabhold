import { availableParallelism } from "node:os";
import { MessageChannel, Worker, receiveMessageOnPort } from "node:worker_threads";
import { cardColorDistance, comparePhotos, type PhotoScore } from "./align";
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

/** The report prints color for these pairs even when they sit under the match line. */
function withColor(records: Map<string, PhotoRecord | null>, row: PairScore): PairScore {
  if (row.color !== null) return row;
  const left = records.get(row.a) ?? null;
  const right = records.get(row.b) ?? null;
  if (!left || !right) return row;
  return { ...row, color: cardColorDistance(left.color, right.color) };
}

function pair(a: string, b: string, score: PhotoScore, group?: string): PairScore {
  const [first, second] = a < b ? [a, b] : [b, a];
  return { a: first, b: second, inliers: score.inliers, color: score.color, match: score.match, ...(group ? { group } : {}) };
}

function usablePhoto(photo: EvalPhoto): boolean {
  return Number.isInteger(photo.w) && Number.isInteger(photo.h) && photo.w >= 1 && photo.h >= 1 && photo.rgb.length === photo.w * photo.h * 3;
}

function recordsOnThisThread(photos: readonly EvalPhoto[]): Map<string, PhotoRecord | null> {
  const records = new Map<string, PhotoRecord | null>();
  for (const photo of photos) {
    records.set(photo.id, usablePhoto(photo) ? buildPhotoRecord(photo.w, photo.h, photo.rgb) : null);
  }
  return records;
}

function loaderArgv(): string[] {
  const out: string[] = [];
  const argv = process.execArgv;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i] ?? "";
    if (arg === "--require" || arg === "--import" || arg === "-r") {
      const next = argv[i + 1];
      if (next) out.push(arg, next);
      i += 1;
    } else if (arg.startsWith("--require=") || arg.startsWith("--import=")) out.push(arg);
  }
  return out;
}

function openWorkers(count: number): Worker[] {
  const argv = loaderArgv();
  if (argv.length === 0) throw new Error("photo compare needs the TypeScript loader");
  const opened = Array.from({ length: count }, () => {
    const signal = new Int32Array(new SharedArrayBuffer(4));
    const worker = new Worker(new URL("./eval-worker.ts", import.meta.url), { execArgv: argv, workerData: { signal } });
    return { worker, signal };
  });
  try {
    for (const row of opened) {
      Atomics.wait(row.signal, 0, 0, 5000);
      if (Atomics.load(row.signal, 0) !== 1) throw new Error("photo compare worker did not start");
    }
  } catch (error) {
    for (const row of opened) void row.worker.terminate();
    throw error;
  }
  return opened.map((row) => row.worker);
}

function dispatch(worker: Worker, body: object): () => unknown {
  const { port1, port2 } = new MessageChannel();
  const signal = new Int32Array(new SharedArrayBuffer(4));
  worker.postMessage({ ...body, port: port2, signal }, [port2]);
  return () => {
    Atomics.wait(signal, 0, 0, 180000);
    if (Atomics.load(signal, 0) !== 1) throw new Error("photo compare failed");
    const message = receiveMessageOnPort(port1);
    if (!message) throw new Error("photo compare returned nothing");
    return message.message;
  };
}

/** Build and compare across the cores. Same scores as one thread; the eval is a few seconds instead of about 15. */
function recordsInParallel(photos: readonly EvalPhoto[]): Map<string, PhotoRecord | null> | null {
  const ready = photos.filter(usablePhoto);
  const cores = Math.min(4, ready.length, availableParallelism());
  if (cores < 2) return null;
  const workers = openWorkers(cores);
  try {
    const buckets: EvalPhoto[][] = Array.from({ length: cores }, () => []);
    ready.forEach((photo, index) => buckets[index % cores]?.push(photo));
    const finish = workers.map((worker, index) => dispatch(worker, { kind: "build", photos: buckets[index] ?? [] }));
    const records = new Map<string, PhotoRecord | null>();
    for (const photo of photos) if (!usablePhoto(photo)) records.set(photo.id, null);
    finish.forEach((done) => {
      const built = done() as { id: string; record: PhotoRecord | null }[];
      for (const row of built) records.set(row.id, row.record);
    });
    const ids = [...records.keys()].sort();
    const list = ids.map((id) => records.get(id) ?? null);
    const pairs: number[] = [];
    for (let i = 0; i < ids.length; i += 1) {
      for (let j = i + 1; j < ids.length; j += 1) pairs.push(i, j);
    }
    const width = Math.ceil(pairs.length / 2 / cores) * 2;
    const scored = workers.map((worker, index) => dispatch(worker, { kind: "compare", records: list, pairs: pairs.slice(index * width, (index + 1) * width) }));
    const preset = new Map<string, PhotoScore>();
    scored.forEach((done) => {
      const rows = done() as { i: number; j: number; inliers: number; color: number | null; match: boolean }[];
      for (const row of rows) {
        const left = ids[row.i];
        const right = ids[row.j];
        if (!left || !right) continue;
        const key = left < right ? `${left}\0${right}` : `${right}\0${left}`;
        preset.set(key, { inliers: row.inliers, color: row.color, match: row.match });
      }
    });
    presetStore.set(records, preset);
    return records;
  } finally {
    for (const worker of workers) void worker.terminate();
  }
}

const presetStore = new WeakMap<Map<string, PhotoRecord | null>, Map<string, PhotoScore>>();

export function evaluatePhotoMemory(input: EvalInput): EvalReport {
  let records: Map<string, PhotoRecord | null>;
  if (input.photos.length >= 16) {
    try {
      records = recordsInParallel(input.photos) ?? recordsOnThisThread(input.photos);
    } catch {
      records = recordsOnThisThread(input.photos);
    }
  } else records = recordsOnThisThread(input.photos);
  const skipped = input.photos.filter((photo) => !records.get(photo.id)).map((photo) => photo.id);
  const preset = presetStore.get(records);
  const ids = [...records.keys()].sort();
  const groups = groupsOf(input.sameGroups);
  const same: PairScore[] = [];
  const different: PairScore[] = [];
  const scoreNamed = (left: string, right: string): PhotoScore => {
    const key = left < right ? `${left}\0${right}` : `${right}\0${left}`;
    const hit = preset?.get(key);
    if (hit) return hit;
    return scoreOf(records.get(left) ?? null, records.get(right) ?? null);
  };
  for (let i = 0; i < ids.length; i += 1) {
    for (let j = i + 1; j < ids.length; j += 1) {
      const left = ids[i];
      const right = ids[j];
      if (!left || !right) continue;
      const group = sharedGroup(groups, left, right);
      const scored = pair(left, right, scoreNamed(left, right), group ?? undefined);
      if (group) same.push(scored);
      else different.push(scored);
    }
  }
  const samePainted = same.map((row) => withColor(records, row));
  samePainted.sort((left, right) => (left.group ?? "").localeCompare(right.group ?? "") || left.a.localeCompare(right.a) || left.b.localeCompare(right.b));
  const byInliers = [...different].sort((left, right) => right.inliers - left.inliers);
  const cutoff = byInliers[Math.min(9, byInliers.length - 1)]?.inliers ?? 0;
  const topDifferent = byInliers
    .filter((row) => row.inliers >= cutoff)
    .map((row) => withColor(records, row))
    .sort((left, right) => right.inliers - left.inliers || (left.color ?? 999) - (right.color ?? 999) || left.a.localeCompare(right.a))
    .slice(0, 10);
  const sameLow = samePainted.length ? Math.min(...samePainted.map((row) => row.inliers)) : null;
  const differentHigh = different.length ? Math.max(...different.map((row) => row.inliers)) : null;
  const lookalikes = input.lookalikes.map(([left, right]) => withColor(records, pair(left, right, scoreNamed(left, right))));
  return {
    same: samePainted,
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
