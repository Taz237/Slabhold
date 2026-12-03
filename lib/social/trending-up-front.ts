import "server-only";

import { headers } from "next/headers";
import { hasSessionCookie } from "@/lib/auth/session-hint";
import { isRouterRequest } from "@/lib/supabase/router-request";
import { shouldShowTrending } from "./trending";
import { trendingUpFront } from "./trending-hint";
import { getTrendingNow } from "./trending-load";

/**
 * Whether anything is trending, for Home's first paint, from the same cached
 * read the rail's route answers with. No query of its own.
 */
export async function requestTrendingUpFront(): Promise<string | null> {
  const fullLoad = !(await isRouterRequest());
  const signedIn = hasSessionCookie((await headers()).get("cookie") ?? "");
  return trendingUpFront({ fullLoad, signedIn, read: getTrendingNow, shows: shouldShowTrending });
}
