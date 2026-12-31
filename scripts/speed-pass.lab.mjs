/**
 * Lab numbers for three server waits: the proxy's missing-page check,
 * /api/card-values, and signed-in Home. Not part of `npm test`.
 *
 *   node scripts/speed-pass.lab.mjs build [app-dir]        one production build, wired to the stand-in
 *   node scripts/speed-pass.lab.mjs run [app-dir] [out.json]   the measurements (about a minute)
 *   node scripts/speed-pass.lab.mjs feel [app-dir] [out.json]  taps in a phone-size browser (scripts/instant-feel.lab.mjs)
 *
 * The database is a stand-in in this file: made-up people and cards over
 * https on 127.0.0.1. Every answer waits DB_MS, and every call is counted.
 * No Supabase, no Trawl, no AI, no real data. The app gets a dead outside
 * proxy, so nothing else can be reached.
 *
 * The proxy check is measured from far away: on Vercel a proxy runs near
 * the visitor, not next to the database, so the line adds FAR_MS per round
 * trip, connection setup included. The app's own reads run next to it (0 ms).
 *
 * These are lab numbers. They compare builds; they are not what a phone or
 * production sees.
 */
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const MODE = process.argv[2] || "run";
const APP = resolve(process.argv[3] || ".");
const OUT = process.argv[4] || null;
const RUNS = 7;
/** First taps (each on a new server) and later taps (each after GAP_MS), for the proxy. */
const TAPS = 5;
/** One database answer. Production's app server sees about 52 ms. */
const DB_MS = 50;
/** One round trip between a visitor's region and the database's, coast to coast. */
const FAR_MS = 65;
/** Between taps: past the 4 seconds Node keeps an idle connection, short of a pause that ends a visit. */
const GAP_MS = 5500;
const DB_PORT = 54321;
const APP_PORT = 3199;
const DB_URL = `https://localhost:${DB_PORT}`;
const BASE = `http://127.0.0.1:${APP_PORT}`;

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const uuid = (text) => {
  const h = createHash("sha256").update(text).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

const ENV = {
  ...process.env,
  NEXT_PUBLIC_SUPABASE_URL: DB_URL,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "lab-anon",
  SUPABASE_SERVICE_ROLE_KEY: "lab-service",
  COMPS_SOURCE: "trawl",
  NEXT_TELEMETRY_DISABLED: "1",
  HTTPS_PROXY: "", HTTP_PROXY: "", https_proxy: "", http_proxy: "", NODE_USE_ENV_PROXY: "",
};

if (MODE === "build") {
  execFileSync(process.execPath, [join(APP, "node_modules/next/dist/bin/next"), "build"], {
    cwd: APP,
    stdio: "inherit",
    // The build only needs the address. Reads during it fail, as on a laptop with no database.
    env: { ...ENV, HTTPS_PROXY: process.env.HTTPS_PROXY ?? "", https_proxy: process.env.https_proxy ?? "" },
  });
  process.exit(0);
}

// ---- made-up data ----------------------------------------------------------

const ME = uuid("me");
const T0 = Date.parse("2026-12-20T12:00:00.000Z");
const at = (minutes) => new Date(T0 - minutes * 60_000).toISOString();
/** A whole day, so two runs on one day get the same answers. */
const RECENT = new Date((Math.floor(Date.now() / 86_400_000) - 20) * 86_400_000).toISOString();

const person = (name) => ({
  id: name === "me" ? ME : uuid(`person-${name}`), username: name === "me" ? "maya_cards" : name, display_name: name.toUpperCase(), bio: "Collects",
  avatar_url: null, cover_url: null, accent: "#7C3AED", created_at: at(500_000), is_test: false,
});
const people = [person("me"), ...Array.from({ length: 40 }, (_, i) => person(`friend${i}`))];
const friends = people.slice(1, 25);

const post = (id, author, minutes, extra = {}) => ({
  id: uuid(`post-${id}`), user_id: author.id, content: `Post ${id}`, image_url: null, card: null, quoted_post_id: null,
  created_at: at(minutes), hidden_at: null, post_type: "post", show_paid: false, meta: null, like_count: 2,
  image_urls: null, gif: null, thread_id: null, thread_position: null, video: null, ...extra,
});
const outsider = people[30];
const posts = [
  ...Array.from({ length: 45 }, (_, i) => post(i, friends[i % friends.length], 10 + i * 7)),
  post("old", outsider, 90_000),
  post("quoted", people[31], 95_000),
];
posts[3].quoted_post_id = uuid("post-quoted");
const reposts = [
  { user_id: friends[2].id, post_id: uuid("post-old"), created_at: at(12) },
  { user_id: friends[5].id, post_id: uuid("post-20"), created_at: at(30) },
];
const comments = Array.from({ length: 12 }, (_, i) => ({
  id: uuid(`comment-${i}`), post_id: uuid(`post-${i}`), user_id: people[26 + (i % 6)].id, body: `Reply ${i}`,
  created_at: at(5 + i), image_urls: null, gif: null, video: null,
}));
const likes = [0, 2, 4].map((i) => ({ post_id: uuid(`post-${i}`), user_id: ME, created_at: at(3) }))
  .concat({ post_id: uuid("post-quoted"), user_id: ME, created_at: at(3) });

/** A collection of 24 whose first 7 are short on sales, so each needs its players' other public cards. */
const COLLECTION = 24;
const SHORT = 7;
const cards = [];
const sales = [];
const values = [];
const flags = [];
const FIRST = ["Dax", "Tre", "Milo", "Cade", "Rune", "Jett", "Beau"];
const LAST = ["Morrow", "Okafor", "Vance", "Hollis", "Reyes", "Castell", "Brandt", "Novak", "Idris", "Sato", "Quill", "Arden"];

function addCard(id, owner, player, number, parallel, year = 2024) {
  const label = `${year}-${year - 1999}`;
  const row = {
    id, user_id: owner, player, year, year_label: label, set: "Panini Prizm", set_name: "Panini Prizm",
    grade: null, grader: null, parallel, card_number: String(number), serial_run: null, is_auto: false, is_relic: false,
    condition_type: "raw", grade_qualifier: null, sport: "Basketball", is_public: true, created_at: at(9000), updated_at: at(9000),
    paid_price: 5, estimated_value: 10, image_url: null, is_rookie: false,
  };
  cards.push(row);
  const key = [id, label, "panini prizm", number, "Raw", "", parallel, "", "0", "0", ""].join("|");
  const count = parallel === "Base" ? 2 : 14;
  for (let i = 0; i < count; i += 1) {
    sales.push({
      query_key: key, item_id: `${id.slice(0, 8)}-${i}`, title: `${label} Panini Prizm ${player} #${number}${parallel === "Base" ? "" : ` ${parallel} Prizm`}`,
      price: 10 + i + number / 10, currency: "USD", sold_at: new Date(Date.parse(RECENT) - i * 3_600_000).toISOString(),
      grader: null, grade: null, url: `https://example.test/${i}`, fetched_at: RECENT,
    });
  }
  return row;
}

/** New ids every run, so no run is answered from a cache an earlier one filled. */
function collectionFor(run) {
  const ids = [];
  for (let i = 0; i < COLLECTION; i += 1) {
    const id = uuid(`card-${run}-${i}`);
    ids.push(id);
    const player = `${FIRST[i % FIRST.length]} ${LAST[run % LAST.length]}${i >= SHORT ? " Jr" : ""}`;
    addCard(id, ME, player, 20 + i, "Base");
    values.push({
      card_id: id, median: i < SHORT ? 12 : 30, low: 10, high: 40, n_sales: i < SHORT ? 2 : 9,
      status: i < SHORT ? "low_confidence" : "ok", query_key: null, matched_at: RECENT,
    });
    if (i >= SHORT) continue;
    for (let copy = 0; copy < 8; copy += 1) {
      const other = uuid(`copy-${run}-${i}-${copy}`);
      const owner = people[1 + ((i + copy) % 12)].id;
      addCard(other, owner, player, 20 + i, ["Silver", i % 2 ? "Blue" : "Base", "Red Ice", "Silver", "Green", "Silver", "Base", "Hyper"][copy], i % 2 && copy === 6 ? 2023 : 2024);
      if (copy === 1) flags.push({ card_id: other, user_id: owner, item_id: `${other.slice(0, 8)}-0` });
    }
  }
  return ids;
}
const collections = Array.from({ length: RUNS + 1 }, (_, run) => collectionFor(run));
cards.push({ ...cards[0], id: uuid("private-card"), is_public: false });

const limits = [];
const TABLES = {
  profiles: people, posts, reposts, comments, likes, cards, comp_flags: flags, card_values: values, sold_comps_cache: sales,
  follows: friends.map((friend) => ({ follower_id: ME, following_id: friend.id, created_at: at(8000) })),
  blocks: [], mutes: [], notifications: [], messages: [], post_cards: [], comps_rate_limits: limits,
};
const tableRows = (name) => (name === "public_cards" ? cards.filter((row) => row.is_public) : TABLES[name] ?? []);

// ---- a small PostgREST -----------------------------------------------------

function splitTop(text) {
  const parts = [];
  let depth = 0, quoted = false, start = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '"') quoted = !quoted;
    else if (!quoted && text[i] === "(") depth += 1;
    else if (!quoted && text[i] === ")") depth -= 1;
    else if (!quoted && depth === 0 && text[i] === ",") { parts.push(text.slice(start, i)); start = i + 1; }
  }
  parts.push(text.slice(start));
  return parts;
}
const bare = (value) => value.replace(/^"|"$/g, "");
function test(row, column, expression) {
  if (expression.startsWith("not.")) return !test(row, column, expression.slice(4));
  const dot = expression.indexOf(".");
  const op = expression.slice(0, dot);
  const value = expression.slice(dot + 1);
  const have = row[column];
  if (op === "is") return value === "null" ? have == null : String(have) === value;
  if (op === "in") return splitTop(value.slice(1, -1)).map(bare).includes(String(have));
  if (have == null) return false;
  if (op === "eq") return String(have) === bare(value);
  if (op === "neq") return String(have) !== bare(value);
  if (op === "ilike") return new RegExp(`^${bare(value).replace(/[.+?^${}()|[\]]/g, "\\$&").replace(/[%*]/g, ".*")}$`, "i").test(String(have));
  const left = typeof have === "number" ? have : String(have);
  const right = typeof have === "number" ? Number(value) : bare(value);
  if (op === "gte") return left >= right;
  if (op === "lte") return left <= right;
  if (op === "gt") return left > right;
  if (op === "lt") return left < right;
  throw new Error(`the stand-in has no ${op}`);
}
function group(row, text, any) {
  const checks = splitTop(text).map((part) => {
    const nested = /^(and|or)\((.*)\)$/s.exec(part);
    if (nested) return group(row, nested[2], nested[1] === "or");
    const dot = part.indexOf(".");
    return test(row, part.slice(0, dot), part.slice(dot + 1));
  });
  return any ? checks.some(Boolean) : checks.every(Boolean);
}
function select(name, params) {
  let rows = tableRows(name);
  for (const [key, value] of params) {
    if (["select", "order", "limit", "offset", "columns", "on_conflict"].includes(key)) continue;
    rows = key === "or" ? rows.filter((row) => group(row, value.slice(1, -1), true)) : rows.filter((row) => test(row, key, value));
  }
  const orders = (params.get("order") ?? "").split(",").filter(Boolean).map((part) => part.split("."));
  if (orders.length) {
    rows = [...rows].sort((a, b) => {
      for (const [column, way] of orders) {
        if (a[column] === b[column]) continue;
        return (a[column] < b[column] ? -1 : 1) * (way === "desc" ? -1 : 1);
      }
      return 0;
    });
  }
  return params.has("limit") ? rows.slice(0, Number(params.get("limit"))) : rows;
}

let calls = [];
/** Set by `feel`: answers it takes over, and the page's own address for the browser's cross-site rules. */
let browserLab = null;
async function answer(request, response) {
  const url = new URL(request.url, DB_URL);
  if (browserLab) {
    response.setHeader("access-control-allow-origin", request.headers.origin ?? "*");
    response.setHeader("access-control-allow-headers", request.headers["access-control-request-headers"] ?? "*");
    response.setHeader("access-control-allow-methods", "*");
    response.setHeader("access-control-expose-headers", "content-range");
    if (request.method === "OPTIONS") return response.writeHead(204).end();
    if (await browserLab.answer(url, request, response)) return;
  }
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  const name = url.pathname.replace("/rest/v1/", "").replace("/auth/v1/", "auth:");
  calls.push(`${request.method} ${name}`);
  await sleep(DB_MS);
  const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : null;
  const send = (status, value, headers = {}) => {
    // "connection" set by hand keeps Node from adding "keep-alive: timeout=...", which a hosted database's front end doesn't send.
    response.writeHead(status, { "content-type": "application/json", connection: "keep-alive", ...headers });
    response.end(value === undefined ? undefined : JSON.stringify(value));
  };
  if (name === "auth:user") {
    const known = request.headers.authorization === "Bearer lab-token";
    return known ? send(200, { id: ME, aud: "authenticated", role: "authenticated", email: "me@example.test", created_at: at(500_000), app_metadata: {}, user_metadata: {} }) : send(401, { message: "no session" });
  }
  if (name === "rpc/suggest_collectors") {
    return send(200, people.slice(26, 36).map((row, i) => ({ user_id: row.id, username: row.username, display_name: row.display_name, avatar_url: null, accent: row.accent, reason: "Collects basketball", score: 10 - i })));
  }
  if (name.startsWith("rpc/")) return send(200, []);
  if (request.method === "POST") { (TABLES[name] ?? []).push(body); return send(201); }
  const rows = select(name, url.searchParams);
  if (request.method === "DELETE") { const gone = new Set(rows); TABLES[name] = (TABLES[name] ?? []).filter((row) => !gone.has(row)); return send(204); }
  if (request.method === "PATCH") { for (const row of rows) Object.assign(row, body); return send(200, rows); }
  if (request.method === "HEAD") return send(200, undefined, { "content-range": `*/${rows.length}` });
  return send(200, rows);
}

/** The line to the database. With `far` set, each direction and the connection setup take their share of a round trip. */
let far = 0;
let connections = 0;
function line(port) {
  return net.createServer((near) => {
    connections += 1;
    const db = net.connect(port, "127.0.0.1");
    near.setNoDelay(true);
    db.setNoDelay(true);
    let setup = far;
    const carry = (from, to, wait) => {
      let clear = Promise.resolve();
      from.on("data", (chunk) => {
        const due = sleep(wait());
        clear = Promise.all([clear, due]).then(() => { if (!to.destroyed) to.write(chunk); });
      });
      from.on("end", () => { void clear.then(() => to.end()); });
      from.on("error", () => to.destroy());
      from.on("close", () => { void clear.then(() => to.destroy()); });
    };
    // The first bytes also wait for the TCP handshake this relay answered at once.
    carry(near, db, () => { const wait = far / 2 + setup; setup = 0; return wait; });
    carry(db, near, () => far / 2);
  });
}

// ---- the runs --------------------------------------------------------------

const session = Buffer.from(JSON.stringify({
  access_token: "lab-token", refresh_token: "lab-refresh", token_type: "bearer", expires_in: 86_400,
  expires_at: Math.floor(Date.now() / 1000) + 86_400, user: { id: ME, email: "me@example.test" },
})).toString("base64url");
const COOKIE = `sb-localhost-auth-token=base64-${session}`;

const agent = new http.Agent({ keepAlive: true });
function get(path, headers = {}) {
  return new Promise((done, fail) => {
    const started = performance.now();
    const request = http.get(`${BASE}${path}`, { agent, headers }, (response) => {
      const parts = [];
      response.on("data", (part) => parts.push(part));
      response.on("end", () => done({ ms: performance.now() - started, status: response.statusCode, location: response.headers.location, body: Buffer.concat(parts).toString() }));
    });
    request.on("error", fail);
  });
}
const middle = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
async function measured(path, headers) {
  calls = [];
  const result = await get(path, headers);
  await sleep(30);
  return { ...result, calls: [...calls] };
}
const summary = (runs) => ({
  middle: Math.round(middle(runs.map((run) => run.ms))),
  slowest: Math.round(Math.max(...runs.map((run) => run.ms))),
  runs: runs.map((run) => Math.round(run.ms)),
  calls: middle(runs.map((run) => run.calls.length)),
});
const expectStatus = (result, status, path) => {
  if (result.status !== status) throw new Error(`${path} answered ${result.status}, not ${status}`);
};

const dir = mkdtempSync(join(tmpdir(), "speed-pass-"));
let app;
let log = "";

/** A freshly started server, with no connection open to the database. */
async function startApp() {
  if (app) {
    const gone = new Promise((done) => app.once("exit", done));
    app.kill();
    await gone;
  }
  let said = "";
  app = spawn(process.execPath, [join(APP, "node_modules/next/dist/bin/next"), "start", "-p", String(APP_PORT), "-H", "127.0.0.1"], {
    cwd: APP, env: { ...ENV, NODE_EXTRA_CA_CERTS: join(dir, "cert.pem") }, stdio: ["ignore", "pipe", "pipe"],
  });
  for (const stream of [app.stdout, app.stderr]) stream.on("data", (part) => { said += part; log += part; });
  for (let i = 0; !said.includes("Ready"); i += 1) {
    if (i > 300) throw new Error(`the app did not start:\n${said}`);
    await sleep(100);
  }
}
try {
  execFileSync("openssl", ["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-days", "2", "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost", "-keyout", join(dir, "key.pem"), "-out", join(dir, "cert.pem")], { stdio: "ignore" });
  const db = https.createServer({ key: readFileSync(join(dir, "key.pem")), cert: readFileSync(join(dir, "cert.pem")), keepAliveTimeout: 120_000 }, (request, response) => {
    answer(request, response).catch((error) => { console.error("stand-in:", error); response.destroy(); });
  });
  await new Promise((done) => db.listen(0, "127.0.0.1", done));
  await new Promise((done, fail) => line(db.address().port).once("error", fail).listen(DB_PORT, "localhost", done));

  // Every run starts with the data cache a new deployment has: none.
  if (existsSync(join(APP, ".next/cache/fetch-cache"))) rmSync(join(APP, ".next/cache/fetch-cache"), { recursive: true });
  if (MODE === "feel") {
    browserLab = await import("./instant-feel.lab.mjs");
    browserLab.setup({ TABLES, people, posts, post, cards, addCard, uuid, ME, at, DB_URL, DB_MS });
    await startApp();
    const felt = await browserLab.run({ BASE, RUNS, session, middle });
    console.log(JSON.stringify(felt, null, 1));
    if (OUT) writeFileSync(OUT, JSON.stringify(felt, null, 1));
    app.kill();
    process.exit(0);
  }
  await startApp();
  const results = {};
  const answers = {};

  // 2. /api/card-values: a collection of 24, signed in, nothing cached for it yet.
  const valueRuns = [];
  for (let run = 0; run <= RUNS; run += 1) {
    const path = `/api/card-values?ids=${collections[run].join(",")}`;
    const result = await measured(path, { cookie: COOKIE });
    expectStatus(result, 200, path);
    if (run > 0) valueRuns.push(result); // run 0 warms the server up
    answers[`card-values ${run}`] = JSON.parse(result.body).values;
  }
  results["card-values"] = summary(valueRuns);
  results["card-values"].tables = tally(valueRuns[0].calls);

  // 3. Signed-in Home, a full page load. The shared, cached reads are warm, as between two visitors.
  const homeHeaders = { cookie: COOKIE, "sec-fetch-mode": "navigate", accept: "text/html" };
  await get("/", homeHeaders);
  await get("/", homeHeaders);
  const homeRuns = [];
  for (let run = 0; run < RUNS; run += 1) {
    const result = await measured("/", homeHeaders);
    expectStatus(result, 200, "/");
    if (!result.body.includes("Post 44") && !result.body.includes("Post 5")) throw new Error("Home came back without its timeline");
    homeRuns.push(result);
    // New on every load: the page's random token. New in every build: the names of its script files and the build's id.
    answers[`home ${run}`] = result.body
      .replace(/(token\\?":\\?")[0-9a-f-]{36}/g, "$1TOKEN")
      .replace(/chunks\/[\w.~-]+\.(js|css)/g, "chunks/FILE.$1")
      .replaceAll(readFileSync(join(APP, ".next/BUILD_ID"), "utf8").trim(), "BUILD");
  }
  results.home = summary(homeRuns);
  results.home.tables = tally(homeRuns[0].calls);

  // 1. The proxy's check, far from the database. A missing page is nothing but that check and a static 404.
  const statuses = {};
  const card = collections[0][0];
  const [mine, theirs] = ["maya_cards", "friend0"];
  for (const [label, path, status] of [
    ["public card", `/u/${mine}/cards/${card}`, 200],
    ["wrong owner", `/u/${theirs}/cards/${card}`, 404],
    ["private card", `/u/${mine}/cards/${uuid("private-card")}`, 404],
    ["missing card", `/u/${mine}/cards/${uuid("nothing")}`, 404],
    ["missing profile", "/u/nobody_here", 404],
    ["missing post", `/posts/${uuid("nothing")}`, 404],
    ["missing card posts", `/cards/${uuid("nothing")}/posts`, 404],
    ["real post", `/posts/${uuid("post-1")}`, 200],
    ["real profile", "/u/friend0", 200],
  ]) {
    for (const [kind, headers] of [["page", {}], ["in the app", { rsc: "1", "next-url": "/", "sec-fetch-mode": "cors" }]]) {
      let result = await get(path, headers);
      // The router adds a hash to its address. Without one, Next answers with the address to use.
      if (result.status === 307) result = await get(result.location, headers);
      expectStatus(result, status, `${label} (${kind})`);
      statuses[`${label} (${kind})`] = result.status;
    }
  }
  results.statuses = statuses;

  far = FAR_MS;
  const first = [];
  const later = [];
  const tap = async (name) => {
    connections = 0;
    const result = await measured(`/posts/${uuid(`gone-${name}`)}`);
    expectStatus(result, 404, "a missing post");
    return { ...result, connections };
  };
  for (let run = 0; run < TAPS; run += 1) {
    await startApp();
    // Loads the proxy and the 404 page. A one-letter name is missing without asking the database.
    for (let i = 0; i < 3; i += 1) await get("/u/x");
    first.push(await tap(`first-${run}`));
  }
  for (let run = 0; run < TAPS; run += 1) {
    await sleep(GAP_MS);
    later.push(await tap(`later-${run}`));
  }
  results["proxy, first tap"] = { ...summary(first), newConnections: first.reduce((sum, item) => sum + item.connections, 0) };
  results["proxy, later taps"] = { ...summary(later), newConnections: later.reduce((sum, item) => sum + item.connections, 0) };

  results.answers = createHash("sha256").update(JSON.stringify(answers)).digest("hex");
  results.sample = answers["card-values 1"][collections[1][1]];
  console.log(JSON.stringify(results, null, 1));
  if (OUT) writeFileSync(OUT, JSON.stringify({ results, answers }, null, 1));
  const noise = log.split("\n").filter((text) => /error|warn|failed/i.test(text));
  if (noise.length) console.log("app log:", [...new Set(noise)].slice(0, 10).join("\n"));
} finally {
  app?.kill();
  rmSync(dir, { recursive: true, force: true });
}
process.exit(0);

function tally(list) {
  const counts = {};
  for (const name of list) counts[name] = (counts[name] ?? 0) + 1;
  return counts;
}
