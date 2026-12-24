"use client";

import { useEffect, useState } from "react";
import type { SavedCardDay } from "@/lib/collection/performance";
import type { SnapshotRow } from "@/lib/collection/value-series";
import {
  MOVER_HISTORY_DAYS,
  readCardValueHistory,
  readCardDaySnapshots,
  readCollectionSnapshots,
  type CardHistory,
} from "@/lib/collection/value-history-read";
import { loadSupabaseBrowser } from "@/lib/supabase/browser-lazy";

export { MOVER_HISTORY_DAYS, type CardHistory };

export type CollectionSnapshots = { rows: SnapshotRow[]; loading: boolean };

/**
 * What Collection last read, so opening it again draws the chart at once
 * while a new read runs. `owner` is the account whose rows these are: another
 * account, or no owner given, starts empty.
 */
const last: {
  snapshots: { owner: string; rows: SnapshotRow[] } | null;
  history: { owner: string; history: CardHistory } | null;
  days: { key: string; rows: SavedCardDay[] } | null;
} = { snapshots: null, history: null, days: null };

/** Same flat rows, read again: keep the ones on screen, so the chart doesn't draw twice. */
export function keptRows<T extends object>(current: T[], next: T[]): T[] {
  if (current.length !== next.length) return next;
  const same = next.every((row, index) => {
    const was = current[index];
    return (Object.keys(row) as (keyof T)[]).every((field) => row[field] === was[field]);
  });
  return same ? current : next;
}

/** Saved daily collection values, oldest first. Own rows only (RLS). Off when a parent already has them. */
export function useCollectionSnapshots(enabled = true, owner: string | null = null): CollectionSnapshots {
  const [state, setState] = useState<CollectionSnapshots>(() =>
    enabled && owner && last.snapshots?.owner === owner
      ? { rows: last.snapshots.rows, loading: false }
      : { rows: [], loading: enabled },
  );

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    void loadSupabaseBrowser()
      .then(async (supabase) => {
        const rows = supabase ? await readCollectionSnapshots(supabase) : [];
        if (cancelled) return;
        // A failed read comes back empty too: it never blanks a chart already up.
        if (owner && rows.length) last.snapshots = { owner, rows };
        setState((now) => ({ rows: rows.length ? keptRows(now.rows, rows) : now.rows, loading: false }));
      })
      .catch(() => {
        // supabase-js failed to load: settle like a failed read, so the hero stops loading.
        if (!cancelled) setState((now) => ({ rows: now.rows, loading: false }));
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, owner]);

  return state;
}

/**
 * Daily per-card values for the last 30 days, for Top movers. An empty map when
 * the table is not there yet or the read fails: Top movers then uses the price paid.
 */
export function useCardValueHistory(enabled: boolean, owner: string | null = null): CardHistory {
  const [history, setHistory] = useState<CardHistory>(() =>
    enabled && owner && last.history?.owner === owner ? last.history.history : new Map(),
  );

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    void loadSupabaseBrowser()
      .then(async (supabase) => {
        const next = supabase ? await readCardValueHistory(supabase) : null;
        if (cancelled || !next) return;
        if (owner) last.history = { owner, history: next };
        setHistory(next);
      })
      // supabase-js failed to load: the map stays empty, so Top movers uses the price paid.
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [enabled, owner]);

  return history;
}

export type CardDays = { rows: SavedCardDay[]; loading: boolean; failed: boolean };

/**
 * Saved per-card days for these cards, for Performance. Refetched only when
 * the set of ids changes. Off when a parent (or a test) already has them.
 */
export function useCardDaySnapshots(cardIds: readonly string[], enabled: boolean): CardDays {
  const key = [...new Set(cardIds)].sort().join(",");
  const [state, setState] = useState<CardDays & { key: string }>(() =>
    // The ids are the account's own cards, so they are the owner too.
    enabled && key && last.days?.key === key
      ? { rows: last.days.rows, loading: false, failed: false, key }
      : { rows: [], loading: enabled, failed: false, key: "" },
  );

  useEffect(() => {
    if (!enabled || !key) return;
    let cancelled = false;
    void loadSupabaseBrowser()
      .then(async (supabase) => {
        const rows = supabase ? await readCardDaySnapshots(supabase, key.split(",")) : null;
        if (cancelled) return;
        if (rows) last.days = { key, rows };
        setState((now) => {
          const shown = now.key === key ? now.rows : [];
          return { rows: rows ? keptRows(shown, rows) : shown, loading: false, failed: rows == null && !shown.length, key };
        });
      })
      .catch(() => {
        if (cancelled) return;
        setState((now) => {
          const shown = now.key === key ? now.rows : [];
          return { rows: shown, loading: false, failed: !shown.length, key };
        });
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, key]);

  if (!enabled || !key) return { rows: [], loading: false, failed: false };
  // A new set of ids is loading until its own read lands.
  if (state.key !== key) return { rows: [], loading: true, failed: false };
  return state;
}
