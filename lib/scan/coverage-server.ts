import "server-only";

import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { checklistPhrase } from "@/lib/cards/checklists";
import { gapLogLine, type ChecklistGap } from "./checklist-heal";
import type { ClosestCard } from "./closest";
import { checklistCardFor } from "./coverage-known";
import type { ScanMiss, ScanMissFinish } from "./miss";

/**
 * Where the scanner's misses and confirmed cards are kept: public.scan_misses and
 * public.scan_confirmations (the QA-reviewed scan SQL, applied separately; confirm_scan_card takes
 * the user id as p_user_id). Every function throws when the tables are not there; the routes
 * treat that as "not stored" and the scan goes on.
 */

/** One line per miss in the server log: readable in Vercel's logs with or without the table. */
export function logScanMiss(miss: ScanMiss): void {
  console.info(`[scan-miss] ${JSON.stringify({ reason: miss.reason, why: miss.why, kind: miss.kind, read: miss.read, searched: miss.searched, shown: miss.shown, lines: miss.lines, backLines: miss.backLines })}`);
}

export async function storeScanMiss(miss: ScanMiss): Promise<void> {
  const client = createSupabaseAdmin();
  if (!client) throw new Error("No database");
  const { error } = await client.from("scan_misses").insert({
    reason: miss.reason,
    why: miss.why,
    kind: miss.kind,
    front_lines: miss.lines,
    back_lines: miss.backLines,
    player_name: miss.read.player,
    sport: miss.read.sport,
    year_label: miss.read.year,
    set_brand: miss.read.set,
    card_number: miss.read.number,
    serial_run: miss.read.run,
    is_auto: miss.read.auto,
    is_relic: miss.read.relic,
    searched: miss.searched,
    shown: miss.shown,
  });
  if (error) throw new Error(error.message);
}

/** One line per finished miss in the server log, next to its "[scan-miss]" line. Text only. */
export function logScanMissFinish(finish: ScanMissFinish): void {
  console.info(`[scan-miss-finish] ${JSON.stringify(finish)}`);
}

/**
 * public.scan_miss_finishes (supabase/migrations/20261129180000_scan_miss_finishes.sql, unapplied).
 * Throws until that table is there; the route treats it as "not stored" and the log line stands.
 */
export async function storeScanMissFinish(finish: ScanMissFinish): Promise<void> {
  const client = createSupabaseAdmin();
  if (!client) throw new Error("No database");
  const { error } = await client.from("scan_miss_finishes").insert({
    path: finish.path,
    reason: finish.reason,
    kind: finish.kind,
    sport: finish.added.sport,
    year_label: finish.added.year,
    set_brand: finish.added.set,
  });
  if (error) throw new Error(error.message);
}

/**
 * Rows read per lookup. The route shows the top 5 that pass the checklist check, so made-up rows
 * with many votes can't push the real ones out.
 */
const CONFIRMED_ROWS_READ = 25;

export async function readConfirmedCards(key: string): Promise<ClosestCard[]> {
  const client = createSupabaseAdmin();
  if (!client) return [];
  const { data, error } = await client
    .from("scan_confirmations")
    .select("player_name, sport, year_label, set_brand, card_number, confirmations")
    .eq("read_key", key)
    .order("confirmations", { ascending: false })
    .limit(CONFIRMED_ROWS_READ);
  if (error) throw new Error(error.message);
  return ((data ?? []) as Record<string, unknown>[]).map((row) => ({
    playerName: String(row.player_name ?? ""),
    sport: String(row.sport ?? ""),
    yearLabel: String(row.year_label ?? ""),
    setBrand: String(row.set_brand ?? ""),
    cardNumber: String(row.card_number ?? ""),
    confirmed: Number(row.confirmations) || 1,
  }));
}

/** The checklist's own card for this player, year, set and card #. Null for a sport we have no list for. */
export const knownConfirmedCard = checklistCardFor;

/**
 * One more collector confirmed this card for this read: the database counts one vote per user per
 * card. It throws scan_confirm_rate_limited or scan_confirm_invalid by name; the route maps them.
 */
export async function saveConfirmedCard(key: string, card: ClosestCard, userId: string): Promise<void> {
  const client = createSupabaseAdmin();
  if (!client) throw new Error("No database");
  const { error } = await client.rpc("confirm_scan_card", {
    p_read_key: key,
    p_player_name: card.playerName,
    p_sport: card.sport,
    p_year_label: card.yearLabel,
    p_set_brand: card.setBrand,
    p_card_number: card.cardNumber,
    // One vote per user per card. Server-only: it never leaves the database, and goes with the account.
    p_user_id: userId,
  });
  if (error) throw new Error(error.message);
}

/** One line per checklist gap in the server log: the set, year, sport and reason. Nothing else. */
export function logChecklistGap(gap: ChecklistGap): void {
  console.info(gapLogLine(gap));
}

/**
 * public.checklist_gaps (supabase/migrations/20261129210000_checklist_gaps_and_cache.sql,
 * unapplied): the queue of checklists scans asked for, one row per set, year and sport with a
 * count. No user id is sent. Throws until the table is there; the route treats that as "not
 * queued" and the log line stands.
 */
export async function storeChecklistGap(gap: ChecklistGap): Promise<void> {
  const client = createSupabaseAdmin();
  if (!client) throw new Error("No database");
  const { error } = await client.rpc("queue_checklist_gap", {
    p_sport: gap.sport,
    p_year_label: gap.year,
    p_set_brand: gap.set,
    p_set_key: checklistPhrase(gap.set),
    p_reason: gap.reason,
  });
  if (error) throw new Error(error.message);
}

const startYearOf = (label: string) => Number(/^\d{4}/.exec(label)?.[0] ?? 0);

/**
 * public.checklist_cache (same migration, unapplied): checklists fetched after a gap, as the
 * store's own files are shaped. Rows for the set's key and these release years, any spelling of
 * the year ("2024", "2024-25"). Throws until the table is there; the route answers with none.
 */
export async function readCachedChecklists(card: { years: string[]; setBrand: string; sport: string }): Promise<unknown[]> {
  const client = createSupabaseAdmin();
  if (!client) return [];
  const starts = [...new Set(card.years.map(startYearOf).filter((year) => year > 0))];
  if (starts.length === 0) return [];
  let query = client
    .from("checklist_cache")
    .select("sport, year_label, product, source, read_day, teams, sections")
    .eq("set_key", checklistPhrase(card.setBrand))
    .in("start_year", starts)
    .limit(12);
  if (card.sport) query = query.eq("sport", card.sport);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return ((data ?? []) as Record<string, unknown>[]).map((row) => ({
    sport: row.sport,
    yearLabel: row.year_label,
    product: row.product,
    source: row.source,
    read: row.read_day,
    teams: row.teams,
    sections: row.sections,
  }));
}
