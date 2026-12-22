import "server-only";

import { cache } from "react";
import { formatGrade, parseGrade } from "@/lib/card-options";
import { createAnonReader } from "@/lib/supabase/anon";
import { isUuid } from "@/lib/value/card-value-access";
import type { HitCard } from "./claim";

/** Read logged out from public_cards, which has no cert, price paid or notes, and no private card. The exact serial isn't read. */
const COLUMNS =
  "id, user_id, player, sport, year, year_label, set, set_name, card_number, parallel, serial_run, is_rookie, is_auto, is_relic, grade, grader, grade_qualifier, image_url";

const text = (value: unknown) => (typeof value === "string" ? value.trim() : value == null ? "" : String(value));
const whole = (value: unknown) => (typeof value === "number" && Number.isInteger(value) && value > 0 ? value : null);

export const loadHitCard = cache(async (cardId: string): Promise<HitCard | null> => {
  const client = createAnonReader();
  if (!client || !isUuid(cardId)) return null;
  const { data, error } = await client.from("public_cards").select(COLUMNS).eq("id", cardId).maybeSingle();
  if (error) throw new Error("Couldn't load this card");
  if (!data) return null;
  const row = data as unknown as Record<string, unknown>;
  // Read fresh with the card, so a failed read is an error to retry and never "not found".
  const person = await client.from("profiles").select("username, display_name").eq("id", text(row.user_id)).maybeSingle();
  if (person.error) throw new Error("Couldn't load this card");
  const username = text(person.data?.username);
  if (!username) return null;
  const grader = text(row.grader);
  const grade = text(row.grade);
  return {
    id: text(row.id),
    ownerId: text(row.user_id),
    owner: { username, displayName: text(person.data?.display_name) || username },
    playerName: text(row.player),
    sport: text(row.sport),
    yearLabel: text(row.year_label) || text(row.year),
    setBrand: text(row.set_name) || text(row.set),
    cardNumber: text(row.card_number),
    parallel: text(row.parallel),
    serialRun: whole(row.serial_run),
    isRookie: row.is_rookie === true,
    isAuto: row.is_auto === true,
    isRelic: row.is_relic === true,
    grade: grader ? formatGrade(grader, /^\d+(?:\.\d+)?$/.test(grade) ? grade : parseGrade(grade).number) : grade,
    gradeQualifier: text(row.grade_qualifier),
    imageUrl: text(row.image_url) || null,
  };
});
