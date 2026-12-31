"use client";

import { startTransition, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MAX_CARD_VALUE_IDS } from "./card-value-access";
import { rememberCardValues } from "./card-value-memory";
import { PRICE_CHECK_LIMIT_MESSAGE } from "./price-check-limit";
import type { CardValueResult } from "./types";

export { PRICE_CHECK_LIMIT_MESSAGE };

const emptyMap = new Map<string, CardValueResult>();

/** One automatic retry after a failed card-value read. Not used for 429 or timeout. */
export const CARD_VALUES_RETRY_MS = 2000;

/** A hung card-value read is a failure. It does not stay loading. */
export const CARD_VALUES_TIMEOUT_MS = 10_000;

/** Requests stay quiet until a returned Retry-After window has passed. */
let rateLimitedUntil = 0;

export function resetCardValuesRateLimit(): void {
  rateLimitedUntil = 0;
}

function noteRetryAfter(header: string | null): void {
  if (header == null || header.trim() === "") return;
  const seconds = Number(header);
  if (!Number.isFinite(seconds) || seconds <= 0) return;
  rateLimitedUntil = Date.now() + seconds * 1000;
}

/**
 * A failed read (non-OK, 429, network, timeout) keeps the last good map.
 * Callers surface `error` instead of treating the miss as $0.
 */
export function cardValuesAfterFailure<T>(previous: Map<string, T>): Map<string, T> {
  return previous;
}

export class CardValuesRateLimitError extends Error {
  constructor() {
    super(PRICE_CHECK_LIMIT_MESSAGE);
    this.name = "CardValuesRateLimitError";
  }
}

async function loadCardValues(
  key: string,
  signal: AbortSignal,
  fetchImpl: typeof fetch,
): Promise<Map<string, CardValueResult>> {
  const ids = key.split(",").filter(Boolean);
  const next = new Map<string, CardValueResult>();
  for (let index = 0; index < ids.length; index += MAX_CARD_VALUE_IDS) {
    if (signal.aborted) {
      const aborted = new Error("aborted");
      aborted.name = "AbortError";
      throw aborted;
    }
    if (Date.now() < rateLimitedUntil) throw new CardValuesRateLimitError();
    const batch = ids.slice(index, index + MAX_CARD_VALUE_IDS).join(",");
    const res = await fetchImpl(`/api/card-values?ids=${encodeURIComponent(batch)}`, {
      signal,
    });
    if (res.status === 429) {
      noteRetryAfter(res.headers.get("Retry-After"));
      throw new CardValuesRateLimitError();
    }
    if (!res.ok) throw new Error("failed");
    const body = (await res.json()) as {
      values?: Record<string, CardValueResult>;
    };
    for (const [id, value] of Object.entries(body.values ?? {})) {
      next.set(id, value);
    }
  }
  return next;
}

/** True when every card in `key` (ids joined by commas) already has a value in hand. */
export function valuesCover(key: string, values: Map<string, CardValueResult>): boolean {
  if (!key || values.size === 0) return false;
  return key.split(",").every((id) => values.has(id));
}

/**
 * The last whole read of a screen that asks to keep it (Collection), so
 * opening it again draws those prices at once while a new read runs. Only
 * the same set of cards matches, so it is never another account's.
 */
let lastRead: { key: string; values: Map<string, CardValueResult>; at: number } | null = null;

/** Older than this, a remembered price isn't worth a glance: wait for the new read. */
export const KEEP_VALUES_MS = 15 * 60_000;

function lastValuesFor(key: string): Map<string, CardValueResult> | null {
  return key && lastRead?.key === key && Date.now() - lastRead.at < KEEP_VALUES_MS ? lastRead.values : null;
}

/** A card's details changed, so its price may have too: the next open waits for the new read. */
export function forgetLastCardValues(): void {
  lastRead = null;
}

/** The same prices, read again: keep the map on screen, so nothing redraws. */
export function sameCardValues(a: ReadonlyMap<string, CardValueResult>, b: ReadonlyMap<string, CardValueResult>): boolean {
  if (a === b) return true;
  if (a.size !== b.size) return false;
  for (const [id, value] of b) {
    if (JSON.stringify(a.get(id)) !== JSON.stringify(value)) return false;
  }
  return true;
}

export type CardValuesSessionResult = {
  loading: boolean;
  error: boolean;
  values: Map<string, CardValueResult>;
  message: string | null;
};

/**
 * Load trusted values for many cards (no Trawl). Requests stay at 100 ids.
 * Failures keep the previous map and set `error`. A 429 is not retried.
 */
export function useCardValues(
  cardIds: string[],
  /** Values the server read for this request, for these ids. Drawn at once, not read again. */
  initial?: { key: string; values: Record<string, CardValueResult> } | null,
  /** `keep`: draw this screen's last read at once when it opens again, then read. */
  { keep = false }: { keep?: boolean } = {},
) {
  const key = useMemo(() => {
    const ids = [...new Set(cardIds.filter(Boolean))].sort();
    return ids.join(",");
  }, [cardIds]);

  /** The last visit's read, on screen until this visit's own read lands. */
  const [fromLast] = useState(() => (keep && !initial ? lastValuesFor(key) : null));
  const [heldKey, setHeldKey] = useState(() => (fromLast ? key : ""));
  const [values, setValues] = useState<Map<string, CardValueResult>>(() =>
    initial && initial.key === key
      ? new Map(Object.entries(initial.values))
      : (fromLast ?? emptyMap),
  );
  /** Last key whose fetch settled — keeps loading true on first paint / key change. */
  const [settledKey, setSettledKey] = useState(() => (initial && initial.key === key ? key : ""));
  /** The server already read this key: the first effect run keeps it, once. */
  const seededKey = useRef(initial && initial.key === key ? key : null);
  const [error, setError] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const valuesRef = useRef(values);

  const retry = useCallback(() => {
    setAttempt((current) => current + 1);
  }, []);

  /** When the values in hand were read. Null: nothing read yet, or a read is on its way. */
  const readAt = useRef<number | null>(null);

  /**
   * Values read longer ago than this are too old to show as the price: drop
   * them and read again. They show as loading until the new read, and a read
   * that fails leaves no price, not the old one.
   */
  const rereadOlderThan = useCallback((ms: number) => {
    if (readAt.current === null || Date.now() - readAt.current < ms) return;
    readAt.current = null;
    setValues(emptyMap);
    setPending(true);
    setAttempt((current) => current + 1);
  }, []);

  useEffect(() => {
    valuesRef.current = values;
  }, [values]);

  useEffect(() => {
    const seeded = seededKey.current;
    seededKey.current = null;
    if (seeded && seeded === key) {
      rememberCardValues(valuesRef.current);
      return;
    }
    if (!key) {
      setValues(emptyMap);
      setSettledKey("");
      setError(false);
      setErrorMessage(null);
      setPending(false);
      return;
    }

    let cancelled = false;
    setPending(true);
    const session = loadCardValuesSession({
      key,
      previous: valuesRef.current,
    });

    session.done.then((result) => {
      if (cancelled) return;
      // A failed read keeps what it had. Nothing in hand counts as old, so the next return asks again.
      if (!result.error) readAt.current = Date.now();
      else if (valuesRef.current.size === 0) readAt.current = 0;
      if (!result.error) {
        rememberCardValues(result.values);
        if (keep) lastRead = { key, values: result.values, at: Date.now() };
      }
      // Prices land on every tile at once. A transition keeps that redraw
      // from blocking input.
      startTransition(() => {
        setPending(false);
        setError(result.error);
        setErrorMessage(result.message);
        setSettledKey(key);
        setHeldKey("");
        if (result.error) setValues((current) => cardValuesAfterFailure(current));
        else setValues((current) => (sameCardValues(current, result.values) ? current : result.values));
      });
    }).catch(() => {
      if (cancelled) return;
      setValues((current) => cardValuesAfterFailure(current));
      setPending(false);
      setError(true);
      setErrorMessage(null);
      setSettledKey(key);
      setHeldKey("");
    });

    return () => {
      cancelled = true;
      session.abort();
    };
  }, [attempt, keep, key]);

  // A refresh of cards that all have a value keeps those on screen: no skeleton over known prices.
  const held = Boolean(heldKey) && heldKey === key;
  const loading = Boolean(key) && !held && (settledKey !== key || pending) && !(valuesCover(key, values) && !error);

  return {
    values,
    loading,
    /** On screen from the last visit, not checked yet on this one. */
    held,
    error,
    errorMessage,
    retry,
    rereadOlderThan,
  };
}

export function loadCardValuesSession(options: {
  key: string;
  previous: Map<string, CardValueResult>;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  retryMs?: number;
}): { done: Promise<CardValuesSessionResult>; abort: () => void } {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? CARD_VALUES_TIMEOUT_MS;
  const retryMs = options.retryMs ?? CARD_VALUES_RETRY_MS;
  let stopped = false;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let timeoutTimer: ReturnType<typeof setTimeout> | undefined;
  let active: AbortController | null = null;

  const done = new Promise<CardValuesSessionResult>((resolve) => {
    const finish = (
      failed: boolean,
      next: Map<string, CardValueResult>,
      message: string | null,
    ) => {
      if (stopped) return;
      stopped = true;
      if (retryTimer) clearTimeout(retryTimer);
      if (timeoutTimer) clearTimeout(timeoutTimer);
      resolve({
        loading: false,
        error: failed,
        values: next,
        message,
      });
    };

    const run = (isRetry: boolean) => {
      if (stopped) return;
      const controller = new AbortController();
      active = controller;
      if (timeoutTimer) clearTimeout(timeoutTimer);
      timeoutTimer = setTimeout(() => controller.abort(), timeoutMs);

      loadCardValues(options.key, controller.signal, fetchImpl)
        .then((next) => {
          if (stopped || controller !== active) return;
          if (controller.signal.aborted) {
            finish(true, cardValuesAfterFailure(options.previous), null);
            return;
          }
          finish(false, next, null);
        })
        .catch((err: unknown) => {
          if (stopped || controller !== active) return;
          if (timeoutTimer) clearTimeout(timeoutTimer);
          const rateLimited = err instanceof CardValuesRateLimitError;
          const timedOut = controller.signal.aborted;
          if (!rateLimited && !timedOut && !isRetry) {
            retryTimer = setTimeout(() => run(true), retryMs);
            return;
          }
          finish(
            true,
            cardValuesAfterFailure(options.previous),
            rateLimited ? PRICE_CHECK_LIMIT_MESSAGE : null,
          );
        });
    };

    run(false);
  });

  return {
    done,
    abort() {
      stopped = true;
      if (retryTimer) clearTimeout(retryTimer);
      if (timeoutTimer) clearTimeout(timeoutTimer);
      active?.abort();
    },
  };
}

export function useCardValue(cardId: string | null) {
  const ids = useMemo(() => (cardId ? [cardId] : []), [cardId]);
  const { values, loading, error, errorMessage, retry } = useCardValues(ids);
  return {
    value: cardId ? (values.get(cardId) ?? null) : null,
    loading,
    error,
    errorMessage,
    retry,
  };
}

/** Fire-and-forget background refresh (does not await Trawl). */
export function scheduleCardValueRefresh(cardId: string) {
  if (!cardId) return;
  forgetLastCardValues();
  void fetch("/api/card-values/refresh", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id: cardId }),
  }).catch(() => {
    /* ignore */
  });
}
