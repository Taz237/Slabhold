import "server-only";

import type { TrawlSoldResponse } from "./types";

const TRAWL_SOLD_URL = "https://api.trawl.dev/ebay/v1/sold";

export function getTrawlApiKey() {
  return process.env.TRAWL_API_KEY?.trim() || "";
}

export type TrawlFetchResult =
  | { ok: true; body: TrawlSoldResponse; rateLimitRemaining: string | null }
  | {
      ok: false;
      status: number;
      error: string;
      outOfCredits: boolean;
      rateLimitRemaining: string | null;
    };

function daysAgoIso(days: number): string {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

export async function fetchTrawlSold(
  query: string,
  options?: { days?: number; maxPages?: number },
): Promise<TrawlFetchResult> {
  const key = getTrawlApiKey();
  if (!key) {
    return {
      ok: false,
      status: 0,
      error: "TRAWL_API_KEY is not set",
      outOfCredits: false,
      rateLimitRemaining: null,
    };
  }

  const days = options?.days ?? 90;
  const maxPages = options?.maxPages ?? 1;
  const params = new URLSearchParams({
    query,
    site: "EBAY_US",
    date_from: daysAgoIso(days),
    max_pages: String(maxPages),
    details: "1",
  });

  let response: Response;
  try {
    response = await fetch(`${TRAWL_SOLD_URL}?${params}`, {
      headers: { "x-api-key": key },
      cache: "no-store",
      signal: AbortSignal.timeout(8_000),
    });
  } catch (err) {
    const name = err instanceof Error ? err.name : "";
    const timedOut = name === "TimeoutError" || name === "AbortError";
    const error = timedOut ? "Trawl request timed out" : "Trawl request failed";
    // Status and reason only: never the key, the query or a user.
    console.warn("[trawl] failed", 0, error);
    return {
      ok: false,
      status: 0,
      error,
      outOfCredits: false,
      rateLimitRemaining: null,
    };
  }

  const rateLimitRemaining = response.headers.get("X-RateLimit-Remaining");
  if (rateLimitRemaining != null) {
    console.info("[trawl] X-RateLimit-Remaining:", rateLimitRemaining);
  }

  let unreadable = false;
  const body = (await response.json().catch(() => {
    unreadable = true;
    return {};
  })) as TrawlSoldResponse & {
    error?: string;
  };

  if (!response.ok) {
    const retryAfter = response.headers.get("Retry-After");
    const outOfCredits = response.status === 429 && !retryAfter;
    const error = body.error || `Trawl request failed (${response.status})`;
    // Status and reason only: never the key, the query or a user.
    console.warn("[trawl] failed", response.status, error);
    return {
      ok: false,
      status: response.status,
      error,
      outOfCredits,
      rateLimitRemaining,
    };
  }

  // A 200 we cannot read is a failed lookup, not "0 sales found". Treating it
  // as empty would clear a good stored value.
  if (unreadable) {
    const error = "Trawl answer could not be read";
    console.warn("[trawl] failed", response.status, error);
    return {
      ok: false,
      status: response.status,
      error,
      outOfCredits: false,
      rateLimitRemaining,
    };
  }

  return { ok: true, body, rateLimitRemaining };
}
