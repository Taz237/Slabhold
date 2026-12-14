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

/**
 * What a refresh that got a real answer saves. A real "0 sales found" clears
 * the median, low, high and count, so a tile or chip reads "No sales yet",
 * the same as the card page. Only a failed lookup keeps the old price (see
 * valueAfterRefreshError). Sample listings are never real sales: they are
 * saved as "sample", never "ok".
 */
export function valueFromRefresh(input: {
  isSample: boolean;
  shown: Pick<CardValueResult, "median" | "low" | "high" | "nSales">;
  matchedAt: string;
  queryKey: string;
}): RefreshCardValueDraft {
  const { shown } = input;
  const hasSales =
    shown.nSales >= 1 && shown.median != null && Number.isFinite(shown.median);
  const status: CardValueStatus = input.isSample ? "sample" : hasSales ? "ok" : "no_sales";
  return {
    status,
    median: hasSales ? shown.median : null,
    low: hasSales ? shown.low : null,
    high: hasSales ? shown.high : null,
    nSales: hasSales ? shown.nSales : 0,
    matchedAt: input.matchedAt,
    queryKey: input.queryKey,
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
