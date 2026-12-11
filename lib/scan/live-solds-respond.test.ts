import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { LiveSoldsInput } from "./live-solds";
import { LIVE_SOLDS_RATE_MESSAGE, respondLiveSolds, rowsFromBody, type LiveSoldsRouteDeps } from "./live-solds-respond";

const url = "https://slabhold.test/api/scan/solds";

function post(body: unknown) {
  return new Request(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
}

function route(overrides: Partial<LiveSoldsRouteDeps> = {}) {
  const seen: LiveSoldsInput[] = [];
  const value: LiveSoldsRouteDeps = {
    enabled: () => true,
    userId: async () => "viewer",
    allow: async () => true,
    lookup: async (input) => {
      seen.push(input);
      return { matches: [], comp: { status: "none" }, query: null };
    },
    ...overrides,
  };
  return { value, seen };
}

describe("respondLiveSolds", () => {
  it("is a 404 when the scanner is off, and needs a signed-in collector", async () => {
    assert.equal((await respondLiveSolds(post({ lines: ["X"] }), route({ enabled: () => false }).value)).status, 404);
    assert.equal((await respondLiveSolds(post({ lines: ["X"] }), route({ userId: async () => null }).value)).status, 401);
  });

  it("needs the read text, and checks it before any lookup", async () => {
    const { value, seen } = route();
    assert.equal((await respondLiveSolds(post({}), value)).status, 400);
    assert.equal((await respondLiveSolds(post({ lines: [] }), value)).status, 400);
    assert.equal((await respondLiveSolds(new Request(url, { method: "POST", body: "nope" }), value)).status, 400);
    assert.equal(seen.length, 0);
  });

  it("says the photo check is on only when it is; off or left out, the answer is exactly as it was", async () => {
    const plain = { matches: [], comp: { status: "none" }, query: null };
    assert.deepEqual(await (await respondLiveSolds(post({ lines: ["X"] }), route().value)).json(), plain);
    assert.deepEqual(await (await respondLiveSolds(post({ lines: ["X"] }), route({ photoCheck: () => false }).value)).json(), plain);
    assert.deepEqual(await (await respondLiveSolds(post({ lines: ["X"] }), route({ photoCheck: () => true }).value)).json(), { ...plain, photoCheck: true });
    // The route asks the one server setting for this collector: off unless SCAN_AI_CHECK is "1"
    // (everyone) or "test" (the listed test usernames) and a key is set.
    assert.match(readFileSync(join(process.cwd(), "app/api/scan/solds/route.ts"), "utf8"), /photoCheck: aiCheckAllowedFor/);
  });

  it("caps a runaway loop of requests", async () => {
    const { value, seen } = route({ allow: async () => false });
    const response = await respondLiveSolds(post({ lines: ["AIDAN MILLER"] }), value);
    assert.equal(response.status, 429);
    assert.equal((await response.json()).error, LIVE_SOLDS_RATE_MESSAGE);
    assert.equal(seen.length, 0);
  });

  it("passes the lines, back lines and kind, and never a photo", async () => {
    const { value, seen } = route();
    const response = await respondLiveSolds(
      post({ lines: ["AIDAN MILLER"], backLines: ["BP-27"], kind: "card", image: "data:image/jpeg;base64,QUJD" }),
      value,
    );
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    // No versionLine key: a page loaded before it was sent. Its lines are read as it read them (labelOnly).
    assert.deepEqual(seen[0].capture, { lines: ["AIDAN MILLER"], backLines: ["BP-27"], kind: "card", border: null, look: null, versionLine: null, gradeLine: null, labelOnly: true, labelUnsure: false, labelMargin: false });
  });

  it("passes a slab as the phone settled it: the picked version, label-strip lines, an unsure label line", async () => {
    const { value, seen } = route();
    const lines = ["2023 DONRUSS OPTIC", "PUKA NACUA", "#238", "PSA", "GEM MT 10", "STARS"];
    await respondLiveSolds(post({ lines, kind: "slab", versionLine: "STARS", gradeLine: "PSA", labelOnly: true, labelUnsure: true }), value);
    assert.deepEqual(
      { versionLine: seen[0].capture.versionLine, gradeLine: seen[0].capture.gradeLine, labelOnly: seen[0].capture.labelOnly, labelUnsure: seen[0].capture.labelUnsure },
      { versionLine: "STARS", gradeLine: "PSA", labelOnly: true, labelUnsure: true },
    );
    // Sent with no pick and no flags: nothing is assumed. Anything but true is false.
    await respondLiveSolds(post({ lines, kind: "slab", versionLine: null, labelOnly: "yes", labelUnsure: 1 }), value);
    assert.deepEqual(
      { versionLine: seen[1].capture.versionLine, labelOnly: seen[1].capture.labelOnly, labelUnsure: seen[1].capture.labelUnsure },
      { versionLine: null, labelOnly: false, labelUnsure: false },
    );
  });

  it("passes the photo's look as names only, and drops anything it doesn't know", async () => {
    const { value, seen } = route();
    await respondLiveSolds(post({ lines: ["AIDAN MILLER"], look: { border: "green", sheen: "rainbow", pixels: [1, 2, 3] } }), value);
    await respondLiveSolds(post({ lines: ["AIDAN MILLER"], look: { border: "chartreuse", sheen: "sparkly" } }), value);
    assert.deepEqual(seen[0].capture.look, { border: "green", sheen: "rainbow" });
    assert.equal(seen[1].capture.look, null);
  });

  it("keeps at most three catalog rows, with ids", () => {
    const rows = rowsFromBody([
      { catalogId: "a", playerName: "Jaxson Dart", setBrand: "Panini Prizm", cardNumber: "332", yearLabel: "2025" },
      { catalogId: null, playerName: "Jaxson Dart" },
      { catalogId: "b", playerName: "Jaxson Dart" },
      { catalogId: "c", playerName: "Jaxson Dart" },
      { catalogId: "d", playerName: "Jaxson Dart" },
    ]);
    assert.deepEqual(rows.map((row) => row.id), ["a", "b"]);
    assert.equal(rows[0].parallel, "Base");
  });
});

describe("the live lookup's secrets stay on the server", () => {
  it("never puts the Trawl key in the client or a log", () => {
    const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");
    for (const path of ["lib/scan/live-solds.ts", "lib/scan/live-search.ts", "lib/scan/live-solds-respond.ts", "components/scan/scan-hub.tsx"]) {
      assert.doesNotMatch(read(path), /TRAWL_API_KEY|getTrawlApiKey|console\.(log|info|warn)/, path);
    }
    assert.match(read("lib/scan/live-solds-server.ts"), /^import "server-only";/);
    assert.match(read("app/api/scan/solds/route.ts"), /serverLiveSoldsDeps/);
  });
});
