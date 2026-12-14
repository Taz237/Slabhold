import type { CardValueResult, CardValueStatus } from "./types";

export type RefreshCardValueDraft = {
  status: CardValueStatus;
  median: number | null;
  low: number | null;
  high: number | null;
  nSales: number;
  matchedAt: string;
  queryKey: string;
};

export type RefreshCardValueDecision = {
  value: RefreshCardValueDraft;
  /** True only when sample data was not allowed to replace a real stored value. */
  keptPreviousMedian: boolean;
};

/**
 * What a finished refresh saves.
 *
 * A real answer is saved as it is. That includes "0 sales found": the stored
 * median, low and high are cleared and the status becomes "no_sales", so a
 * tile, a chip or a preview never shows a price the card page no longer backs.
 *
 * Sample data is not a real answer. It never replaces or clears a real "ok"
 * value for the same card (query_key). matched_at still moves to now.
 *
 * A failed lookup never reaches here: see valueAfterRefreshError.
 */
export function refreshCardValueResult(
  previous: (Pick<
    CardValueResult,
    "status" | "median" | "low" | "high" | "nSales" | "matchedAt"
  > & { queryKey: string | null }) | null,
  next: RefreshCardValueDraft,
): RefreshCardValueDecision {
  const sameCard =
    previous != null &&
    previous.queryKey != null &&
    previous.queryKey === next.queryKey;
  const keepPrevious =
    sameCard &&
    next.status === "sample" &&
    previous.status === "ok" &&
    previous.median != null &&
    Number.isFinite(previous.median) &&
    previous.nSales >= 1;

  if (!keepPrevious || previous == null || previous.median == null) {
    return { value: next, keptPreviousMedian: false };
  }

  return {
    keptPreviousMedian: true,
    value: {
      status: "ok",
      median: previous.median,
      low: previous.low,
      high: previous.high,
      nSales: previous.nSales,
      matchedAt: next.matchedAt,
      queryKey: next.queryKey,
    },
  };
}

export type StoredValueOnError = {
  status: CardValueStatus;
  median: number | null;
  low: number | null;
  high: number | null;
  nSales: number;
  matchedAt: string | null;
  queryKey: string | null;
};

/**
 * A refresh error keeps the last stored price when query_key is unchanged
 * or the saved row has no card key. A different key writes an empty
 * unavailable row so the old price is never shown.
 */
export function valueAfterRefreshError(
  previous: StoredValueOnError | null,
  queryKey: string,
  attemptedAt: string,
): StoredValueOnError & { keep: boolean; matchedAt: string; queryKey: string } {
  const keepPrevious =
    previous != null &&
    (previous.queryKey == null || previous.queryKey === queryKey);
  if (keepPrevious && previous) {
    return {
      keep: true,
      status: previous.status,
      median: previous.median,
      low: previous.low,
      high: previous.high,
      nSales: previous.nSales,
      matchedAt: attemptedAt,
      queryKey,
    };
  }
  return {
    keep: false,
    status: "unavailable",
    median: null,
    low: null,
    high: null,
    nSales: 0,
    matchedAt: attemptedAt,
    queryKey,
  };
}

/**
 * A Trawl error left the stored price in place. matched_at still moves to this
 * attempt so the daily queue rotates. Price fields are copied through unchanged.
 */
export function preserveValueOnFailedAttempt<
  T extends {
    median: number | null;
    low: number | null;
    high: number | null;
    nSales: number;
    matchedAt: string | null;
  },
>(previous: T, attemptedAt: string): T {
  return { ...previous, matchedAt: attemptedAt };
}
