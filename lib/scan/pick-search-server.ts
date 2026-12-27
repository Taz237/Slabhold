import "server-only";

import { getCompsSource } from "@/lib/comps";
import { consumeRateLimit } from "@/lib/comps/rate-limit";
import { fetchTrawlSold, getTrawlApiKey } from "@/lib/comps/trawl";
import { keyedCache } from "@/lib/quick-comp/keyed-cache";
import { QUICK_COMP_DAY_MS } from "@/lib/quick-comp/limits";
import { serverQuickCompLimits } from "@/lib/quick-comp/limits-server";
import { makePickSearch, SCAN_PICK_DAILY_LIMIT, SCAN_PICK_DAY_BUCKET } from "./pick-search";

/**
 * The live search for a parallel picked on a raw card (GET /api/scan/comp, exact=1). The scan's own
 * shared cache, and a daily count of its own. The team keeps its one 200 a day guard across everything.
 */
export const pickSearch = makePickSearch({
  source: getCompsSource,
  hasTrawlKey: () => Boolean(getTrawlApiKey()),
  fetchSold: fetchTrawlSold,
  limits: {
    ...serverQuickCompLimits,
    consumeDaily: (userId) => consumeRateLimit(userId, SCAN_PICK_DAY_BUCKET, QUICK_COMP_DAY_MS, SCAN_PICK_DAILY_LIMIT),
    consumeHourly: async () => true,
  },
  cache: keyedCache,
  now: Date.now,
  // Which search failed and why (card names, status, reason). Never a user or the key.
  warn: (event) => console.warn("[scan-pick] search failed", JSON.stringify(event)),
});
