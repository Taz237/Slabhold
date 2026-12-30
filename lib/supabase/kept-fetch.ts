import { Agent as HttpAgent, request as httpRequest } from "node:http";
import { Agent as HttpsAgent, request as httpsRequest } from "node:https";

/**
 * A GET for proxy.ts that keeps its database connection open between visits.
 *
 * The proxy runs near the visitor, not next to the database, and Node's fetch
 * drops an idle connection after 4 seconds. So nearly every tap paid for a new
 * one: two extra round trips across the country before the question was asked.
 * Only the connection is kept. Every check still asks the database.
 *
 * A kept connection can be dead by the time it's used again. When one fails, or
 * says nothing for `silentMs`, the question is asked again on a new one and the
 * first answer counts, so a dead connection never turns a 404 into a page.
 */

/** Longest pause between two visits that still reuses the connection. */
const KEEP_MS = 55_000;
/** How long a reused connection may stay silent before a new one is tried too. */
const SILENT_MS = 1_000;

type Options = { silentMs?: number; now?: () => number };

export function makeKeptFetch({ silentMs = SILENT_MS, now = Date.now }: Options = {}): typeof fetch {
  const pools = { "http:": newPool("http:"), "https:": newPool("https:") };
  let usedAt = now();

  /** `kept`: may use an open connection. Otherwise a new one, for this question only. */
  function send(url: URL, headers: Record<string, string>, kept: boolean): Promise<Response> {
    const protocol = url.protocol === "http:" ? "http:" : "https:";
    return new Promise((resolve, reject) => {
      let silent: ReturnType<typeof setTimeout> | undefined;
      let again: Promise<void> | undefined;
      const request = (protocol === "http:" ? httpRequest : httpsRequest)(
        url,
        { headers, agent: kept ? pools[protocol] : false },
        (response) => {
          const parts: Buffer[] = [];
          response.on("data", (part: Buffer) => parts.push(part));
          response.on("error", fail);
          response.on("end", () => {
            clearTimeout(silent);
            usedAt = now();
            resolve(new Response(parts.length ? Buffer.concat(parts) : null, { status: response.statusCode ?? 500 }));
          });
        },
      );
      function askAgain() {
        clearTimeout(silent);
        if (again) return;
        // The other idle connections are as old as this one.
        pools[protocol] = newPool(protocol);
        again = send(url, headers, false)
          .then(resolve, reject)
          .finally(() => request.destroy());
      }
      function fail(error: Error) {
        if (request.reusedSocket) askAgain();
        else reject(error);
      }
      request.on("error", fail);
      request.on("socket", () => {
        if (request.reusedSocket) silent = setTimeout(askAgain, silentMs);
      });
      request.end();
    });
  }

  return async (input, init) => {
    // A paused server's timers sleep too, so the age is checked by the clock.
    if (now() - usedAt > KEEP_MS) {
      pools["http:"] = newPool("http:");
      pools["https:"] = newPool("https:");
    }
    usedAt = now();
    // Node's fetch names itself "node". Same here, so the database's front end sees the same caller.
    return send(new URL(String(input)), { "user-agent": "node", ...Object.fromEntries(new Headers(init?.headers)) }, true);
  };
}

function newPool(protocol: "http:" | "https:") {
  return new (protocol === "http:" ? HttpAgent : HttpsAgent)({ keepAlive: true, timeout: KEEP_MS });
}

let shared: typeof fetch | undefined;

/** Production's kept fetch, one per server. Undefined elsewhere: the caller uses plain fetch. */
export function keptFetch(nodeEnv: string | undefined = process.env.NODE_ENV): typeof fetch | undefined {
  if (nodeEnv !== "production") return undefined;
  return (shared ??= makeKeptFetch());
}
