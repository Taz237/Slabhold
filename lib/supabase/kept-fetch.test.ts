import assert from "node:assert/strict";
import { createServer, type RequestListener, type Server } from "node:http";
import type { AddressInfo, Socket } from "node:net";
import { after, describe, it } from "node:test";
import { pathIsMissing } from "@/lib/social/missing-route";
import { keptFetch, makeKeptFetch } from "./kept-fetch";

const POST = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const servers: Server[] = [];
after(() => {
  for (const server of servers) {
    server.closeAllConnections();
    server.close();
  }
});

async function serve(answer: RequestListener) {
  const sockets: Socket[] = [];
  const server = createServer(answer);
  servers.push(server);
  server.on("connection", (socket) => sockets.push(socket));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, sockets };
}

/** Lets the finished connection go back to idle. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

const missing = (supabaseUrl: string, fetchImpl: typeof fetch) =>
  pathIsMissing({ pathname: `/posts/${POST}`, supabaseUrl, anonKey: "anon", cookies: [], fetchImpl });

describe("kept database connection for the missing-page check", () => {
  it("asks a second time over the same connection, with the same headers and answer", async () => {
    const seen: string[] = [];
    const { url, sockets } = await serve((request, response) => {
      seen.push(`${request.url} ${request.headers.apikey} ${request.headers.authorization}`);
      response.end("[]");
    });
    const kept = makeKeptFetch();
    assert.equal(await missing(url, kept), true);
    await settle();
    assert.equal(await missing(url, kept), true);
    assert.equal(sockets.length, 1);
    assert.deepEqual(new Set(seen), new Set([`/rest/v1/posts?id=eq.${POST}&select=id anon Bearer anon`]));
    assert.equal(seen.length, 2);
  });

  it("keeps no answer: a post deleted between two visits is missing on the second", async () => {
    let rows = [{ id: POST }];
    const { url } = await serve((_request, response) => response.end(JSON.stringify(rows)));
    const kept = makeKeptFetch();
    assert.equal(await missing(url, kept), false);
    rows = [];
    assert.equal(await missing(url, kept), true);
  });

  it("still 404s when the kept connection was dropped", async () => {
    let requests = 0;
    const { url, sockets } = await serve((request, response) => {
      requests += 1;
      // The second request lands on a connection the far end is done with.
      if (requests === 2) request.socket.destroy();
      else response.end("[]");
    });
    const kept = makeKeptFetch();
    assert.equal(await missing(url, kept), true);
    await settle();
    assert.equal(await missing(url, kept), true);
    assert.equal(requests, 3);
    assert.equal(sockets.length, 2);
  });

  it("still 404s when the kept connection has gone silent, without a long wait", async () => {
    let requests = 0;
    const { url } = await serve((_request, response) => {
      requests += 1;
      if (requests !== 2) response.end("[]");
    });
    const kept = makeKeptFetch({ silentMs: 60 });
    assert.equal(await missing(url, kept), true);
    await settle();
    const started = Date.now();
    assert.equal(await missing(url, kept), true);
    assert.ok(Date.now() - started < 1000);
    assert.equal(requests, 3);
  });

  it("takes a slow answer from the kept connection when it comes first", async () => {
    let requests = 0;
    const { url } = await serve((_request, response) => {
      requests += 1;
      if (requests === 1) response.end("[]");
      else if (requests === 2) setTimeout(() => response.end(JSON.stringify([{ id: POST }])), 90);
      // The new connection never answers.
    });
    const kept = makeKeptFetch({ silentMs: 40 });
    assert.equal(await missing(url, kept), true);
    await settle();
    assert.equal(await missing(url, kept), false);
    assert.equal(requests, 3);
  });

  it("opens a new connection after a long pause, even if timers slept through it", async () => {
    const { url, sockets } = await serve((_request, response) => response.end("[]"));
    let now = 1_000_000;
    const kept = makeKeptFetch({ now: () => now });
    await missing(url, kept);
    await settle();
    now += 60_000;
    await missing(url, kept);
    assert.equal(sockets.length, 2);
  });

  it("reads a refused or failed lookup as before: not a 404", async () => {
    const { url } = await serve((_request, response) => {
      response.statusCode = 500;
      response.end("{}");
    });
    assert.equal(await missing(url, makeKeptFetch()), false);
    assert.equal(await missing("http://127.0.0.1:1", makeKeptFetch()), false);
  });

  it("is what production uses, and tests and laptops keep plain fetch", () => {
    assert.equal(keptFetch("development"), undefined);
    assert.equal(typeof keptFetch("production"), "function");
    assert.equal(keptFetch("production"), keptFetch("production"), "one connection pool per server");
  });
});
