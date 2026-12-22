import "server-only";

import { cache } from "react";
import { formatGrade, parseGrade } from "@/lib/card-options";
import { createAnonReader } from "@/lib/supabase/anon";
import { isUuid } from "@/lib/value/card-value-access";
import { createSupabaseServer } from "@/lib/supabase/server";
import { buildRun, runForViewer, type CardRun, type RunProfile, type RunRow } from "./print-run";

/**
 * The Run's rows, read as a logged-out visitor from the public_cards view, which never holds a
 * private card. No sold prices are asked for. "error" when a read failed, so a bad minute is never
 * shown as "0 found".
 */

const COLUMNS = "id, user_id, player, year, year_label, set, set_name, card_number, parallel, serial_run, serial_no, is_auto, is_relic, grade, grader, image_url";
const ROW_LIMIT = 1000;

type Row = Record<string, unknown>;
const text = (value: unknown) => (typeof value === "string" ? value : value == null ? "" : String(value));
const whole = (value: unknown) => (typeof value === "number" && Number.isInteger(value) ? value : null);

function gradeOf(row: Row): string {
  const grader = text(row.grader).trim();
  const grade = text(row.grade).trim();
  if (!grader) return grade;
  return formatGrade(grader, /^\d+(?:\.\d+)?$/.test(grade) ? grade : parseGrade(grade).number);
}

function runRow(row: Row): RunRow {
  return {
    id: text(row.id),
    userId: text(row.user_id),
    playerName: text(row.player),
    year: Number(row.year) || 0,
    yearLabel: text(row.year_label),
    setBrand: text(row.set_name) || text(row.set),
    cardNumber: text(row.card_number),
    parallel: text(row.parallel),
    serialRun: whole(row.serial_run),
    serialNo: whole(row.serial_no),
    isAuto: row.is_auto === true,
    isRelic: row.is_relic === true,
    grade: gradeOf(row),
    imageUrl: text(row.image_url) || null,
  };
}

export const loadCardRun = cache(async (cardId: string): Promise<CardRun | null | "error"> => {
  const client = createAnonReader();
  if (!client || !isUuid(cardId)) return null;
  const anchor = await client.from("public_cards").select(COLUMNS).eq("id", cardId).maybeSingle();
  if (anchor.error) return "error";
  if (!anchor.data) return null;
  const own = runRow(anchor.data as Row);
  if (own.serialRun == null) return null;
  // By run and year, not by player: people spell a name more than one way (buildRun compares them).
  const others = await client.from("public_cards").select(COLUMNS).eq("serial_run", own.serialRun).eq("year", own.year).limit(ROW_LIMIT);
  if (others.error) return "error";
  const rows = [own, ...((others.data ?? []) as Row[]).map(runRow).filter((row) => row.id !== own.id)];
  const people = await client.from("profiles").select("id, username, display_name, avatar_url, is_test").in("id", [...new Set(rows.map((row) => row.userId))]);
  if (people.error) return "error";
  const profiles = ((people.data ?? []) as Row[]).map(
    (row): RunProfile => ({ id: text(row.id), username: text(row.username), displayName: text(row.display_name), avatarUrl: text(row.avatar_url) || null, isTest: row.is_test === true }),
  );
  return buildRun(cardId, rows, profiles);
});

/**
 * The run for whoever is asking, filtered here so a blocked person's name or photo is never sent.
 * Blocks work both ways, as on Owners (lib/cards/owners.ts): can_interact is false when either side
 * blocked the other. If that can't be checked, that person is left out.
 */
export const loadRunForViewer = cache(async (cardId: string): Promise<CardRun | null | "error"> => {
  const run = await loadCardRun(cardId);
  if (!run || run === "error") return run;
  const supabase = await createSupabaseServer();
  const viewerId = supabase ? ((await supabase.auth.getUser()).data.user?.id ?? null) : null;
  if (!supabase || !viewerId) return run;
  const others = [...new Set(run.copies.filter((copy) => !copy.here && copy.ownerId !== viewerId).map((copy) => copy.ownerId))];
  const hidden = await Promise.all(
    others.map(async (id) => {
      const { data, error } = await supabase.rpc("can_interact", { other: id });
      return error || data !== true ? id : null;
    }),
  );
  return runForViewer(run, hidden.filter((id): id is string => id !== null));
});
