import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { RECAP_DAY_COLUMNS, recapDayFromRow, type RecapDay, type RecapDayRow } from "@/lib/collection/week-recap";
import { isSold } from "@/lib/format";
import { mapCardRow, type CardRow } from "@/lib/social/cards";
import { prefsFromRow, type PrefsRow } from "./prefs";
import { cardPushLabel, type ValuePushClaim, type ValuePushStore } from "./value-pushes";

const LOG = "value_push_log";
const PAGE = 1000;
/** Pages of saved card days read for one account: 10,000 card-days. */
const MAX_PAGES = 10;
const ID_CHUNK = 200;

function check(error: { message: string } | null, label: string) {
  if (error) throw new Error(`${label}: ${error.message}`);
}

function chunks<T>(items: readonly T[], size: number): T[][] {
  const groups: T[][] = [];
  for (let index = 0; index < items.length; index += size) groups.push(items.slice(index, index + size));
  return groups;
}

async function deviceOwners(admin: SupabaseClient, table: string, limit: number, optional: boolean): Promise<string[]> {
  const { data, error } = await admin.from(table).select("user_id").order("user_id", { ascending: true }).limit(limit * 10);
  // push_apns_devices may not exist on an older database: none.
  if (error && optional) return [];
  check(error, table);
  return ((data ?? []) as { user_id: string | null }[]).map((row) => row.user_id ?? "").filter(Boolean);
}

/**
 * The service-role reads and the one write behind the weekly recap and card
 * moved pushes. Reads saved values only: it never looks a price up.
 */
export function valuePushStore(admin: SupabaseClient): ValuePushStore {
  return {
    async deviceAccounts(limit) {
      const [web, iphone] = await Promise.all([
        deviceOwners(admin, "push_subscriptions", limit, false),
        deviceOwners(admin, "push_apns_devices", limit, true),
      ]);
      return [...new Set([...web, ...iphone])].sort().slice(0, limit);
    },
    async sentOn(userIds, date) {
      const out: Pick<ValuePushClaim, "userId" | "kind">[] = [];
      for (const group of chunks(userIds, ID_CHUNK)) {
        const { data, error } = await admin.from(LOG).select("user_id, kind").eq("sent_on", date).in("user_id", group);
        // No table yet: claim() fails too, so nothing sends.
        check(error, LOG);
        for (const row of (data ?? []) as { user_id: string; kind: ValuePushClaim["kind"] }[]) {
          out.push({ userId: row.user_id, kind: row.kind });
        }
      }
      return out;
    },
    async recentMoved(userIds, since) {
      const out: Pick<ValuePushClaim, "userId" | "cardId" | "direction">[] = [];
      for (const group of chunks(userIds, ID_CHUNK)) {
        const { data, error } = await admin
          .from(LOG)
          .select("user_id, card_id, direction")
          .eq("kind", "card_moved")
          .gte("sent_on", since)
          .in("user_id", group);
        check(error, LOG);
        for (const row of (data ?? []) as { user_id: string; card_id: string | null; direction: ValuePushClaim["direction"] }[]) {
          out.push({ userId: row.user_id, cardId: row.card_id, direction: row.direction });
        }
      }
      return out;
    },
    async prefs(userId) {
      const { data, error } = await admin.from("notification_prefs").select("*").eq("user_id", userId).maybeSingle();
      check(error, "notification_prefs");
      return prefsFromRow((data as PrefsRow | null) ?? null);
    },
    async recapDays(userId, from, to) {
      const out: RecapDay[] = [];
      for (let page = 0; page < MAX_PAGES; page += 1) {
        const { data, error } = await admin
          .from("card_value_snapshots")
          .select(RECAP_DAY_COLUMNS)
          .eq("user_id", userId)
          .gte("snapshot_date", from)
          .lte("snapshot_date", to)
          .order("snapshot_date", { ascending: true })
          .order("card_id", { ascending: true })
          .range(page * PAGE, page * PAGE + PAGE - 1);
        check(error, "card_value_snapshots");
        const rows = (data ?? []) as unknown as RecapDayRow[];
        for (const row of rows) {
          const day = recapDayFromRow(row);
          if (day) out.push(day);
        }
        if (rows.length < PAGE) break;
      }
      return out;
    },
    async cardLabel(userId, cardId) {
      const { data, error } = await admin.from("cards").select("*").eq("id", cardId).eq("user_id", userId).maybeSingle();
      check(error, "cards");
      if (!data) return null;
      const card = mapCardRow(data as CardRow);
      if (isSold(card)) return null;
      return cardPushLabel({ year: card.year, yearLabel: card.yearLabel, set: card.setBrand, player: card.playerName });
    },
    async claim(row) {
      try {
        const { data, error } = await admin
          .from(LOG)
          .upsert(
            {
              user_id: row.userId,
              kind: row.kind,
              sent_on: row.sentOn,
              card_id: row.cardId,
              direction: row.direction,
              sent_at: row.at,
            },
            { onConflict: "user_id,kind,sent_on", ignoreDuplicates: true },
          )
          .select("user_id");
        if (error) return false;
        // ignoreDuplicates returns no row when one was already there.
        return Array.isArray(data) && data.length === 1;
      } catch {
        return false;
      }
    },
    async prune(before) {
      const { error } = await admin.from(LOG).delete().lt("sent_on", before);
      check(error, LOG);
    },
  };
}
