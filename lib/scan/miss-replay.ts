import { CHECKLIST_INDEX, checklistFilesFor, loadChecklistsFor } from "@/lib/cards/checklist-load";
import { checklistPhrase, type ChecklistIndexEntry, type ChecklistProduct } from "@/lib/cards/checklists";
import { sameSeason } from "@/lib/cards/product-data";
import type { IndexedDirectoryPlayer } from "@/lib/players/types";
import { checklistGapOf, type ChecklistGap } from "./checklist-heal";
import { rankScanMatches, scanChecklistKey, scanSetKey } from "./match";
import { scanReadFrom } from "./session";

/**
 * A logged miss (a row of public.scan_misses) run through today's scanner again, offline: the
 * lines the phone read then, the checklist files in the repo now. No catalog search and no sold
 * titles, so it shows what the checklists alone settle. Used by scripts/replay-scan-misses.ts for
 * the audit (did we have a file, did it load) and the before and after. Pure but for the file loads.
 */

/** The columns of scan_misses the replay reads. Text only, as the table stores it. */
export type MissRow = {
  created_at?: string;
  reason?: string;
  kind?: string;
  front_lines?: string[];
  back_lines?: string[];
  player_name?: string;
  sport?: string;
  year_label?: string;
  set_brand?: string;
  card_number?: string;
  searched?: { checklist?: string; checklistFiles?: number } | null;
};

export type MissReplay = {
  /** What the miss logged. */
  before: { reason: string; player: string; sport: string; year: string; set: string; number: string; checklistFiles: number; hadBack: boolean };
  /** The audit: did the store have a file for the year, set and sport the miss logged. */
  audit: { indexHadFile: boolean; indexFiles: string[] };
  /** The same lines today. */
  after: { player: string; sport: string; year: string; set: string; number: string; checklistFiles: number; open: string[]; gap: ChecklistGap | null };
  /** Every field the scan needs is filled now and wasn't then. */
  nowComplete: boolean;
  /** Fields filled now that were empty in the log, and the other way round. */
  gained: string[];
  lost: string[];
  /** A field that was logged and reads differently now: worth a look by hand. */
  changed: string[];
};

const lines = (value: unknown): string[] => (Array.isArray(value) ? value.filter((line): line is string => typeof line === "string") : []);
const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

/** The store's files for a logged year, set and sport, whatever today's matching makes of the spelling. */
export function indexFilesFor(row: Pick<MissRow, "year_label" | "set_brand" | "sport">, entries: readonly ChecklistIndexEntry[] = CHECKLIST_INDEX): string[] {
  const year = text(row.year_label);
  const set = text(row.set_brand);
  if (!year || !set) return [];
  const phrase = checklistPhrase(set);
  const sport = text(row.sport).toLowerCase();
  return entries.filter((entry) => sameSeason(entry.yearLabel, year) && checklistPhrase(entry.product) === phrase && (!sport || entry.sport.toLowerCase() === sport)).map((entry) => entry.file);
}

const FIELDS = ["player", "year", "set", "number"] as const;

export async function replayMiss(
  row: MissRow,
  directory: readonly IndexedDirectoryPlayer[],
  load: (key: Parameters<typeof loadChecklistsFor>[0]) => Promise<ChecklistProduct[]> = loadChecklistsFor,
): Promise<MissReplay> {
  const front = lines(row.front_lines);
  const back = lines(row.back_lines);
  const before = {
    reason: text(row.reason),
    player: text(row.player_name),
    sport: text(row.sport),
    year: text(row.year_label),
    set: text(row.set_brand),
    number: text(row.card_number),
    checklistFiles: typeof row.searched?.checklistFiles === "number" ? row.searched.checklistFiles : 0,
    hadBack: back.length > 0,
  };
  const indexFiles = indexFilesFor(row);
  const read = scanReadFrom({ lines: front, backLines: back.length > 0 ? back : null, image: null, kind: row.kind === "slab" ? "slab" : row.kind === "card" ? "card" : null }, directory);
  const key = scanChecklistKey(read, directory);
  const files = key ? checklistFilesFor(key) : [];
  const checklists = key ? await load(key) : [];
  const top = rankScanMatches(read, [], { directory, products: null, soldTitles: [], checklists }).matches[0];
  const setKey = scanSetKey(read, directory);
  const lists = checklists.length > 0 || !setKey ? checklists : await load(setKey);
  const after = {
    player: top?.playerName ?? "",
    sport: top?.sport ?? "",
    year: top?.yearLabel ?? "",
    set: top?.setBrand ?? "",
    number: top?.cardNumber ?? "",
    checklistFiles: files.length,
    open: top ? FIELDS.filter((field) => !(field === "player" ? top.playerName : field === "year" ? top.yearLabel : field === "set" ? top.setBrand : top.cardNumber).trim() || (field !== "player" && top.sureness[field] === "unsure")) : [...FIELDS],
    gap: checklistGapOf(setKey, lists),
  };
  const was = (field: (typeof FIELDS)[number]) => before[field];
  const now = (field: (typeof FIELDS)[number]) => after[field];
  const same = (left: string, right: string) => (left.toLowerCase().replace(/^panini\s+/, "").replace(/[^a-z0-9]+/g, "") === right.toLowerCase().replace(/^panini\s+/, "").replace(/[^a-z0-9]+/g, ""));
  return {
    before,
    audit: { indexHadFile: indexFiles.length > 0, indexFiles },
    after,
    nowComplete: after.open.length === 0,
    gained: FIELDS.filter((field) => !was(field) && Boolean(now(field))),
    lost: FIELDS.filter((field) => Boolean(was(field)) && !now(field)),
    changed: FIELDS.filter((field) => Boolean(was(field)) && Boolean(now(field)) && !same(was(field), now(field))),
  };
}

export type ReplaySummary = {
  misses: number;
  withBack: number;
  loadedZeroThen: number;
  loadedZeroNow: number;
  hadFileButLoadedNone: number;
  noFileInStore: number;
  nowComplete: number;
  gainedAField: number;
  changedAField: number;
  /** Sets scans read that the store has no file for, most missed first: what to import next. */
  missingSets: { set: string; misses: number }[];
};

export function summarizeReplay(replays: readonly MissReplay[]): ReplaySummary {
  const missing = new Map<string, number>();
  for (const replay of replays) {
    if (replay.after.gap?.reason !== "no_checklist") continue;
    const label = [replay.after.gap.year, replay.after.gap.set, replay.after.gap.sport].filter(Boolean).join(" ");
    missing.set(label, (missing.get(label) ?? 0) + 1);
  }
  return {
    misses: replays.length,
    withBack: replays.filter((replay) => replay.before.hadBack).length,
    loadedZeroThen: replays.filter((replay) => replay.before.checklistFiles === 0).length,
    loadedZeroNow: replays.filter((replay) => replay.after.checklistFiles === 0).length,
    hadFileButLoadedNone: replays.filter((replay) => replay.audit.indexHadFile && replay.before.checklistFiles === 0).length,
    noFileInStore: replays.filter((replay) => Boolean(replay.before.year && replay.before.set) && !replay.audit.indexHadFile).length,
    nowComplete: replays.filter((replay) => replay.nowComplete).length,
    gainedAField: replays.filter((replay) => replay.gained.length > 0).length,
    changedAField: replays.filter((replay) => replay.changed.length > 0).length,
    missingSets: [...missing.entries()].map(([set, misses]) => ({ set, misses })).sort((a, b) => b.misses - a.misses),
  };
}
