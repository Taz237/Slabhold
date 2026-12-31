/**
 * What a tap feels like, before and after: the browser half of
 * scripts/speed-pass.lab.mjs, which owns the build, the made-up database
 * (every answer waits DB_MS) and the number of runs. Run it from there:
 *
 *   node scripts/speed-pass.lab.mjs feel [app-dir] [out.json]
 *
 * A phone-size Chrome (390x844) does each thing RUNS times and reads the
 * page's own frames. Photos take PHOTO_MS, a slow page takes SLOW_PAGE_MS.
 * Lab numbers: they compare two builds, they are not what a phone sees.
 */
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { deflateSync } from "node:zlib";

const PHOTO_MS = 400;
const SLOW_PAGE_MS = 1200;
const FULL_PAGE_CARDS = 300;
/** A phone's processor is a good deal slower than this machine's. */
const SLOWER = 4;

let lab;
let followFails = false;
let priceNow = 20;
const photoAsks = [];

/** A plain picture, `width` x `height`, so a photo has a real shape and no file is needed. */
function png(width, height, shade) {
  const crcOf = (buffer) => {
    let crc = ~0;
    for (const byte of buffer) { crc ^= byte; for (let i = 0; i < 8; i += 1) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0); }
    return ~crc >>> 0;
  };
  const chunk = (name, data) => {
    const body = Buffer.concat([Buffer.from(name), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crcOf(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head[8] = 8; head[9] = 0;
  const rows = Buffer.alloc((width + 1) * height, shade);
  for (let y = 0; y < height; y += 1) rows[y * (width + 1)] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
}
const CARD_PHOTO = png(500, 700, 90);
const SLAB_PHOTO = png(350, 600, 140);

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const newYorkDay = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());

export function setup(shared) {
  lab = shared;
  const { TABLES, people, posts, cards, addCard, uuid, at, DB_URL } = lab;
  const photo = (name) => `${DB_URL}/storage/v1/object/public/card-photos/lab/${name}.png`;
  // Ten public cards with a photo, in five pairs.
  const pairs = [];
  for (let i = 0; i < 5; i += 1) {
    const [a, b] = ["a", "b"].map((side, n) => addCard(uuid(`duel-${i}-${side}`), people[2 + i * 2 + n].id, `Duel ${i}${side}`, 40 + i, "Silver"));
    a.image_url = photo(`duel-${i}-a`);
    b.image_url = photo(`duel-${i}-b`);
    pairs.push({ id: uuid(`pair-${i}`), day: newYorkDay(), slot: i, card_a: a.id, card_b: b.id });
  }
  TABLES.face_off_matchups = pairs;
  TABLES.face_off_votes = [];
  // One collector with a long public page.
  for (let i = 0; i < FULL_PAGE_CARDS; i += 1) {
    const row = addCard(uuid(`shelf-${i}`), people[20].id, `Shelf Card ${i}`, i, i % 3 ? "Silver" : "Base");
    row.image_url = photo(`shelf-${i}`);
  }
  // Home's second post carries a card with a price, and one post a slab photo.
  const priced = cards.find((row) => row.id === uuid("duel-0-a"));
  posts[1].card = {
    id: priced.id, playerName: priced.player, year: priced.year, yearLabel: priced.year_label, setBrand: priced.set, cardNumber: priced.card_number,
    sport: priced.sport, parallel: priced.parallel, photoDataUrl: priced.image_url, accent: "#7C3AED", estimatedSellPrice: 0, conditionType: "raw", grade: "", createdAt: at(9000),
  };
  posts[2].image_url = photo("slab-post");
  posts[2].image_urls = [photo("slab-post")];
}

/** Photos, votes and refusals. True when it answered. */
export async function answer(url, request, response) {
  const name = url.pathname.split("/").pop();
  if (url.pathname.startsWith("/storage/")) {
    photoAsks.push(name);
    await sleep(PHOTO_MS);
    response.writeHead(200, { "content-type": "image/png", "cache-control": "public, max-age=3600" });
    response.end(name.startsWith("slab") ? SLAB_PHOTO : CARD_PHOTO);
    return true;
  }
  const json = async (status, value) => {
    for await (const part of request) void part;
    await sleep(lab.DB_MS);
    response.writeHead(status, { "content-type": "application/json" });
    response.end(JSON.stringify(value));
    return true;
  };
  if (name === "cast_face_off_vote") return json(200, [{ outcome: "saved", side: "a", votes_a: 6, votes_b: 4 }]);
  if (name === "can_interact") return json(200, true);
  if (name === "follows" && request.method === "POST" && followFails) return json(500, { message: "the lab said no", code: "XX000" });
  return false;
}

export async function run({ BASE, RUNS, session, middle }) {
  const root = execFileSync("npm", ["root", "-g"]).toString().trim();
  const { chromium } = createRequire(`${root}/`)("playwright");
  const browser = await chromium.launch({ channel: process.env.LAB_BROWSER || "chrome", args: ["--no-proxy-server"] });
  const { uuid, ME } = lab;
  const results = {};
  const only = process.env.LAB_ONLY?.split(",");
  const wanted = (name) => !only || only.includes(name);

  async function open({ shots = false } = {}) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: shots ? 2 : 1, isMobile: true, hasTouch: true, ignoreHTTPSErrors: true, colorScheme: "dark" });
    await context.addCookies([{ name: "sb-localhost-auth-token", value: `base64-${session}`, url: BASE }]);
    await context.addInitScript((me) => {
      // A clock the lab can push forward, as if the phone sat in a pocket.
      const now = Date.now.bind(Date);
      window.__later = 0;
      Date.now = () => now() + window.__later;
      try {
        for (const [key, value] of [["setup", "done"], ["tour.seen", "1"], ["install-step", "later"], ["add-to-home.dismissed", "1"]]) localStorage.setItem(`slabhold.${key}.${me}`, value);
      } catch { /* no storage */ }
      /** Milliseconds from now until `check` is true on a drawn frame. */
      window.__until = (check, limit = 9000) => {
        const from = performance.now();
        const test = new Function(`return (${check})`);
        return new Promise((done) => {
          const look = () => {
            const ms = performance.now() - from;
            if (test()) done(Math.round(ms));
            else if (ms > limit) done(null);
            else requestAnimationFrame(look);
          };
          look();
        });
      };
      window.__shifts = [];
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) window.__shifts.push(entry.value);
      }).observe({ type: "layout-shift", buffered: true });
    }, ME);
    // Lab only: no analytics, no challenge scripts.
    await context.route(/\/_vercel\/|turnstile|challenges\.cloudflare/, (route) => route.fulfill({ status: 204, body: "" }));
    const page = await context.newPage();
    page.on("pageerror", (error) => { results.pageErrors = [...(results.pageErrors ?? []), error.message]; });
    return { context, page };
  }
  const settled = (page) => page.waitForFunction(() => !document.querySelector("[data-seeded-viewer], [data-pending-shell]"), null, { timeout: 15_000 });
  const sum = (list) => ({ middle: middle(list), slowest: Math.max(...list), runs: list });

  // 2. Face-off: "Next pair" to both photos drawn.
  if (wanted("next-pair")) {
    const waits = [];
    for (let i = 0; i < RUNS; i += 1) {
      const { context, page } = await open();
      await page.goto(`${BASE}/face-off`);
      await page.waitForFunction(() => [...document.querySelectorAll("[data-face-stage] img")].filter((img) => img.complete && img.naturalWidth).length === 2);
      await page.waitForTimeout(700);
      await page.locator("[data-face-stage] button").first().click();
      await page.waitForFunction(() => [...document.querySelectorAll("button")].some((node) => node.textContent === "Next pair"));
      // A look at the votes. The first tap is still settling for the first half second.
      await page.waitForTimeout(700);
      waits.push(await page.evaluate(async () => {
        const first = document.querySelector("[data-face-stage] img").src;
        [...document.querySelectorAll("button")].find((node) => node.textContent === "Next pair").click();
        return window.__until(`(() => { const all = [...document.querySelectorAll("[data-face-stage] img")]; return all.length === 2 && all[0].src !== ${JSON.stringify(first)} && all.every((img) => img.complete && img.naturalWidth); })()`);
      }));
      await context.close();
    }
    results["next pair, both photos drawn (ms)"] = sum(waits);
  }

  // 3. Home again after 20 minutes on another screen: first post drawn, and no old price on the way.
  if (wanted("home-again")) {
    const waits = [];
    let oldPriceFrames = 0;
    let gotNewPost = 0;
    for (let i = 0; i < RUNS; i += 1) {
      priceNow = 20;
      const { context, page } = await open();
      await page.route("**/api/card-values?*", async (route) => {
        await sleep(300);
        const ids = new URL(route.request().url()).searchParams.get("ids").split(",");
        const value = { status: "ok", median: priceNow, low: priceNow - 1, high: priceNow + 1, nSales: 6, matchedAt: new Date().toISOString(), lastSoldAt: new Date().toISOString() };
        await route.fulfill({ json: { values: Object.fromEntries(ids.map((id) => [id, value])) } });
      });
      await page.goto(`${BASE}/`);
      await page.waitForSelector("[data-feed-key]");
      await settled(page);
      await page.waitForFunction(() => /\$20/.test(document.querySelector("[data-price-strip]")?.textContent ?? ""), null, { timeout: 15_000 });
      await page.locator('a[href="/notifications"]').first().click();
      await page.waitForURL("**/notifications");
      await page.waitForTimeout(500);
      await page.evaluate(() => { window.__later = 20 * 60_000; });
      priceNow = 35;
      const fresh = lab.post(`new-${i}`, lab.people[3], 0, { content: `Fresh one ${i}`, created_at: new Date().toISOString() });
      lab.posts.push(fresh);
      const seen = await page.evaluate(async () => {
        const old = [];
        let on = true;
        const watch = () => {
          if (document.querySelector("[data-feed-key]") && /\$20/.test(document.querySelector("[data-price-strip]")?.textContent ?? "")) old.push(1);
          if (on) requestAnimationFrame(watch);
        };
        document.querySelector('a[href="/"]').click();
        watch();
        const ms = await window.__until(`location.pathname === "/" && document.querySelector("[data-feed-key]")`);
        await window.__until(`/\\$35/.test(document.querySelector("[data-price-strip]")?.textContent ?? "")`);
        await window.__until(`/Fresh one/.test(document.querySelector("[data-page]")?.textContent ?? "")`, 3000);
        on = false;
        return { ms, old: old.length, fresh: /Fresh one/.test(document.body.textContent), price: document.querySelector("[data-price-strip]")?.textContent };
      });
      waits.push(seen.ms);
      oldPriceFrames += seen.old;
      gotNewPost += seen.fresh ? 1 : 0;
      results["home again, price after"] = seen.price;
      lab.posts.splice(lab.posts.indexOf(fresh), 1);
      await context.close();
    }
    results["home again after 20 min, first post drawn (ms)"] = sum(waits);
    results["home again, frames with the old price"] = oldPriceFrames;
    results["home again, runs where the new post came in by itself"] = `${gotNewPost} of ${RUNS}`;
  }

  // 5. A post opened from a link: does its photo change size when you like it?
  if (wanted("photo-jump")) {
    const jumps = [];
    const shifts = [];
    for (let i = 0; i < RUNS; i += 1) {
      const { context, page } = await open();
      await page.goto(`${BASE}/posts/${uuid("post-2")}`);
      await page.waitForFunction(() => { const img = document.querySelector("[data-photo-frame] img"); return img?.complete && img.naturalWidth; });
      await settled(page);
      await page.waitForTimeout(600);
      const result = await page.evaluate(async () => {
        const height = () => document.querySelector("[data-photo-frame]").getBoundingClientRect().height;
        const before = height();
        window.__shifts.length = 0;
        document.querySelector('button[aria-label*="ike" i]').click();
        await new Promise((done) => setTimeout(done, 700));
        return { jump: Math.round(Math.abs(height() - before)), shift: window.__shifts.reduce((a, b) => a + b, 0) };
      });
      jumps.push(result.jump);
      shifts.push(Number(result.shift.toFixed(3)));
      lab.TABLES.likes = lab.TABLES.likes.filter((row) => row.post_id !== uuid("post-2") || row.created_at === lab.at(3));
      await context.close();
    }
    results["post photo, size change on a like (px)"] = sum(jumps);
    results["post photo, layout shift on a like"] = sum(shifts);
  }

  // 8. A collector's 300 cards: the browser's own layout and style time to open the page, and a full scroll.
  if (wanted("full-page")) {
    const opens = [];
    const relayouts = [];
    for (let i = 0; i < RUNS; i += 1) {
      const { context, page } = await open();
      const cdp = await context.newCDPSession(page);
      await cdp.send("Performance.enable");
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: SLOWER });
      const work = async () => {
        const { metrics } = await cdp.send("Performance.getMetrics");
        const of = (name) => metrics.find((item) => item.name === name).value * 1000;
        return of("LayoutDuration") + of("RecalcStyleDuration");
      };
      await page.goto(`${BASE}/u/friend19/cards`);
      await page.waitForFunction((n) => document.querySelectorAll("[data-tile]").length === n, FULL_PAGE_CARDS, { timeout: 30_000 });
      await page.waitForTimeout(1500);
      opens.push(Math.round(await work()));
      // Turning the phone, or bigger text: every drawn tile is laid out again.
      relayouts.push(await page.evaluate(() => {
        const main = document.querySelector("[data-page]");
        const from = performance.now();
        for (let n = 0; n < 5; n += 1) { main.style.fontSize = `${15 + (n % 2)}px`; main.style.width = `${380 - n}px`; void main.offsetHeight; }
        return Math.round((performance.now() - from) / 5);
      }));
      await context.close();
    }
    results[`${FULL_PAGE_CARDS} cards, layout and style work to open (ms, processor slowed ${SLOWER}x)`] = sum(opens);
    results[`${FULL_PAGE_CARDS} cards, one full layout (ms, processor slowed ${SLOWER}x)`] = sum(relayouts);
  }

  // 9. A slow page with no skeleton of its own: tap to the first sign that something is happening.
  if (wanted("slow-page")) {
    const signs = [];
    for (let i = 0; i < RUNS; i += 1) {
      const { context, page } = await open();
      // Nothing fetched ahead, as when the tap beats the prefetch. Then the page itself is slow.
      await page.route(/\/u\/friend0\/followers/, async (route) => {
        if (route.request().headers()["next-router-prefetch"]) return route.abort();
        await sleep(SLOW_PAGE_MS);
        await route.continue();
      });
      await page.goto(`${BASE}/u/friend0`);
      await settled(page);
      await page.waitForSelector('a[href="/u/friend0/followers"]');
      await page.waitForTimeout(1200);
      signs.push(await page.evaluate(async () => {
        document.querySelector('a[href="/u/friend0/followers"]').click();
        const ms = await window.__until(`document.documentElement.dataset.navWait !== undefined || location.pathname.endsWith("/followers")`);
        await window.__until(`location.pathname.endsWith("/followers")`);
        await new Promise((done) => setTimeout(done, 100));
        if (document.documentElement.dataset.navWait !== undefined) throw new Error("the line stayed up");
        return ms;
      }));
      await context.close();
    }
    results["slow page, first sign after the tap (ms)"] = sum(signs);
  }

  // 1. No signal: like, then unlike. And "Follow all", saved and refused.
  if (wanted("no-signal")) {
    let wrong = 0;
    let stuck = 0;
    for (let i = 0; i < RUNS; i += 1) {
      const { context, page } = await open();
      await page.goto(`${BASE}/`);
      await page.waitForSelector("[data-feed-key]");
      await settled(page);
      await page.waitForTimeout(800);
      const heart = page.locator("[data-feed-key]").nth(1).locator('button[aria-label*="ike" i]').first();
      const on = () => heart.evaluate((node) => Boolean(node.querySelector("svg.fill-current")));
      const start = await on();
      await page.route("**/*", (route) => (route.request().method() === "POST" ? route.abort() : route.continue()));
      await heart.evaluate((node) => { node.click(); setTimeout(() => node.click(), 40); });
      await page.waitForTimeout(1200);
      if ((await on()) !== start) wrong += 1;
      await heart.evaluate((node) => node.click());
      await page.waitForTimeout(1200);
      if ((await on()) !== start) stuck += 1;
      await context.close();
    }
    results["no signal, like then unlike, heart left wrong"] = `${wrong} of ${RUNS}`;
    results["no signal, one like, heart left wrong"] = `${stuck} of ${RUNS}`;
  }
  if (wanted("follow-all")) {
    const flips = [];
    let takenBack = 0;
    for (const fails of [false, true]) {
      for (let i = 0; i < RUNS; i += 1) {
        const before = [...lab.TABLES.follows];
        followFails = fails;
        const { context, page } = await open();
        await page.goto(`${BASE}/`);
        await page.waitForSelector("[data-feed-key]");
        await settled(page);
        const all = page.getByRole("button", { name: /^Follow all/ }).first();
        await all.waitFor({ timeout: 10_000 });
        await page.waitForTimeout(500);
        // The first person's own button, under "Follow all".
        const followed = `document.querySelector("#collectors-to-follow button[aria-pressed]").getAttribute("aria-pressed") === "true"`;
        const ms = await page.evaluate(async (check) => {
          [...document.querySelectorAll("button")].find((node) => /^Follow all/.test(node.textContent)).click();
          return window.__until(check, 4000);
        }, followed);
        if (!fails) flips.push(ms);
        else {
          await page.waitForTimeout(1000);
          if (!(await page.evaluate(`(${followed})`))) takenBack += 1;
        }
        await context.close();
        lab.TABLES.follows = before;
      }
    }
    followFails = false;
    results["Follow all, buttons flip (ms)"] = sum(flips);
    results["Follow all refused, buttons back"] = `${takenBack} of ${RUNS}`;
  }
  await browser.close();
  return results;
}
