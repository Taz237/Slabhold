/**
 * Lab numbers for image weight: how many image requests the main feed and a
 * profile make at iPhone size (390x844), and how many bytes they pull down.
 * Not part of `npm test`: it needs a running build and the pre-installed Playwright.
 *
 *   npx next build && npx next start -p 3100 &
 *   node scripts/image-weight.lab.mjs http://localhost:3100 [upload-max-age-seconds] [new|old]
 *
 * Runs on local accounts (no Supabase) and made-up people. Every avatar, cover,
 * post photo and card photo is a noise picture drawn here and served by a small
 * stand-in for the photo store, at the sizes the app uploads (480px avatars,
 * 960px photos). The stand-in answers the way a store does: `max-age` from the
 * upload (second argument, default 3600), an ETag, and 304 when nothing changed.
 * It marks each answer two hours old, so the return visit is "two hours later".
 *
 * The third argument is how the avatars were stored. "new" (default): each has
 * a 128px small copy beside it, the way the app uploads avatars now. "old":
 * none has a small copy, like avatars uploaded before small copies existed.
 *
 * Two visits, each on the feed then a profile, scrolled to the bottom:
 *   first visit   an empty browser cache
 *   return visit  the same browser, reopened
 * These are lab numbers on fake pictures. They compare builds; they are not
 * what a real collector's phone downloads.
 */
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";

const { chromium } = createRequire(import.meta.url)("playwright");

const BASE = process.argv[2] || "http://localhost:3100";
const UPLOAD_MAX_AGE = Number(process.argv[3] || 3600);
const AVATARS = process.argv[4] === "old" ? "old" : "new";
const PEOPLE = 12;
const POSTS = 30;
const ME = "flipcity";
const PROFILE = "collector1";

/** Shortest side of an avatar's small copy. Matches SMALL_AVATAR_PX in lib/social/avatar-small.ts. */
const SMALL_AVATAR = 128;
const isSmallCopy = (path) => path.endsWith("-small.jpg");

const SIZES = { avatars: [480, 480], covers: [960, 320], "post-images": [960, 1280], "card-photos": [960, 1344] };

/** Draws one noisy JPEG per (bucket, name) in the browser, so no image package is needed. */
async function drawPictures(browser, wanted) {
  const page = await browser.newPage();
  const pictures = new Map();
  for (const path of wanted) {
    const [bucket] = path.split("/");
    const [width, height] = SIZES[bucket];
    const base64 = await page.evaluate(
      ({ width, height, seed, shrinkTo }) => {
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        const paint = ctx.createLinearGradient(0, 0, width, height);
        paint.addColorStop(0, `hsl(${seed % 360} 60% 45%)`);
        paint.addColorStop(1, `hsl(${(seed * 7) % 360} 50% 20%)`);
        ctx.fillStyle = paint;
        ctx.fillRect(0, 0, width, height);
        // Soft blocks of colour, so the file weighs something like a photo.
        let state = seed + 1;
        const next = () => (state = (state * 1103515245 + 12345) % 2147483648) / 2147483648;
        for (let i = 0; i < 900; i += 1) {
          ctx.fillStyle = `hsl(${Math.floor(next() * 360)} 45% ${20 + Math.floor(next() * 50)}% / 0.35)`;
          ctx.fillRect(next() * width, next() * height, 8 + next() * 60, 8 + next() * 60);
        }
        if (!shrinkTo) return canvas.toDataURL("image/jpeg", 0.82).split(",")[1];
        // A small copy is the same picture drawn down, the way the app makes one.
        const small = document.createElement("canvas");
        small.width = shrinkTo;
        small.height = shrinkTo;
        small.getContext("2d").drawImage(canvas, 0, 0, shrinkTo, shrinkTo);
        return small.toDataURL("image/jpeg", 0.82).split(",")[1];
      },
      {
        width,
        height,
        // A small copy shares its full picture's seed, so it is that picture.
        seed: parseInt(createHash("md5").update(path.replace("-small.jpg", "-full.jpg")).digest("hex").slice(0, 6), 16),
        shrinkTo: isSmallCopy(path) ? SMALL_AVATAR : 0,
      },
    );
    pictures.set(path, Buffer.from(base64, "base64"));
  }
  await page.close();
  return pictures;
}

/** The stand-in photo store. */
function serveStore(pictures) {
  const server = createServer((request, response) => {
    const path = decodeURIComponent(new URL(request.url, "http://x").pathname.replace("/storage/v1/object/public/", ""));
    const body = pictures.get(path);
    if (!body) {
      response.writeHead(404).end();
      return;
    }
    const etag = `"${createHash("md5").update(body).digest("hex")}"`;
    const headers = { "Cache-Control": `max-age=${UPLOAD_MAX_AGE}`, ETag: etag, Age: "7200", "Access-Control-Allow-Origin": "*" };
    if (request.headers["if-none-match"] === etag) {
      response.writeHead(304, headers).end();
      return;
    }
    response.writeHead(200, { ...headers, "Content-Type": "image/jpeg", "Content-Length": body.length }).end(body);
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server)));
}

function fixtures(origin) {
  const url = (path) => `${origin}/storage/v1/object/public/${path}`;
  const paths = [];
  const at = (path) => (paths.push(path), url(path));
  const hoursAgo = (hours) => new Date(Date.now() - hours * 3600 * 1000).toISOString();
  const avatar = (n) => {
    if (AVATARS === "old") return at(`avatars/lab-user-${n}.jpg`);
    paths.push(`avatars/lab-user-${n}/pic-small.jpg`);
    return at(`avatars/lab-user-${n}/pic-full.jpg`);
  };
  const users = Array.from({ length: PEOPLE }, (_, i) => ({
    id: `lab-user-${i + 1}`,
    email: `collector${i + 1}@example.com`,
    username: `collector${i + 1}`,
    displayName: `Collector ${i + 1}`,
    bio: "Made-up collector for the image lab.",
    avatarDataUrl: avatar(i + 1),
    coverDataUrl: at(`covers/lab-user-${i + 1}.jpg`),
    accent: "#7c5cff",
    createdAt: hoursAgo(24 * 30),
    passwordHash: "",
  }));
  const card = (owner, n) => ({
    id: `lab-card-${owner}-${n}`,
    playerName: `Lab Player ${n}`,
    year: 2023,
    setBrand: "Lab Set",
    cardNumber: String(n),
    sport: "Football",
    photoDataUrl: at(`card-photos/lab-card-${owner}-${n}.jpg`),
    accent: "#7c5cff",
    estimatedSellPrice: 40 + n,
    grade: "PSA 10",
    parallel: "Base",
    purchasePrice: 30,
  });
  const collections = Object.fromEntries(users.map((user, i) => [user.id, Array.from({ length: 6 }, (_, n) => card(i + 1, n + 1))]));
  const posts = Array.from({ length: POSTS }, (_, i) => {
    const author = users[i % PEOPLE];
    // A third each: a photo post, a card post, a text post.
    const photo = i % 3 === 0 ? at(`post-images/lab-post-${i + 1}.jpg`) : null;
    return {
      id: `lab-post-${i + 1}`,
      authorId: author.id,
      body: `Lab post ${i + 1}. Pickups from the week.`,
      imageDataUrl: photo,
      ...(photo ? { images: [photo] } : {}),
      card: i % 3 === 1 ? collections[author.id][i % 6] : null,
      quotedPostId: null,
      createdAt: hoursAgo(i + 1),
    };
  });
  return { users, posts, collections, paths };
}

async function seed(context, data) {
  // No request routing anywhere in this file: Playwright turns the browser cache off when it routes.
  const page = await context.newPage();
  await page.goto(`${BASE}/`);
  await page.waitForFunction(() => localStorage.getItem("cardflip.social.v1"));
  await page.evaluate(
    ({ users, posts, collections, me }) => {
      const db = JSON.parse(localStorage.getItem("cardflip.social.v1"));
      const viewer = db.users.find((user) => user.username === me);
      db.sessionUserId = viewer.id;
      db.users = [viewer, ...users];
      db.posts = posts;
      db.collections = collections;
      db.follows = users.map((user) => ({ followerId: viewer.id, followingId: user.id, createdAt: new Date().toISOString() }));
      db.likes = [];
      db.reposts = [];
      db.comments = [];
      db.notifications = [];
      db.messages = [];
      localStorage.setItem("cardflip.social.v1", JSON.stringify(db));
      localStorage.setItem(`slabhold.setup.${viewer.id}`, "done");
      localStorage.setItem(`slabhold.tour.seen.${viewer.id}`, "1");
      localStorage.setItem(`slabhold.install-step.${viewer.id}`, "later");
      localStorage.setItem(`slabhold.add-to-home.dismissed.${viewer.id}`, "1");
    },
    { users: data.users, posts: data.posts, collections: data.collections, me: ME },
  );
  await page.close();
}

/** Opens a screen, scrolls to the bottom, and counts what went over the network for images. */
async function measure(context, path) {
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.enable");
  const images = new Map();
  const unchanged = new Set();
  cdp.on("Network.responseReceived", (event) => {
    if (event.type !== "Image") return;
    images.set(event.requestId, { id: event.requestId, cached: Boolean(event.response.fromDiskCache), bytes: 0 });
  });
  // A "nothing changed" answer reaches the page as the stored 200. The raw status is here.
  cdp.on("Network.responseReceivedExtraInfo", (event) => {
    if (event.statusCode === 304) unchanged.add(event.requestId);
  });
  cdp.on("Network.loadingFinished", (event) => {
    const entry = images.get(event.requestId);
    if (entry) entry.bytes = event.encodedDataLength;
  });
  await page.addInitScript(() => {
    window.__shift = 0;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) if (!entry.hadRecentInput) window.__shift += entry.value;
    }).observe({ type: "layout-shift", buffered: true });
  });
  await page.goto(`${BASE}${path}`);
  await page.waitForTimeout(2500);
  const firstScreen = [...images.values()].filter((entry) => !entry.cached).length;
  for (let i = 0; i < 60; i += 1) {
    const done = await page.evaluate(() => {
      window.scrollBy(0, 600);
      return window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2;
    });
    await page.waitForTimeout(150);
    if (done) break;
  }
  await page.waitForTimeout(2000);
  const sent = [...images.values()].filter((entry) => !entry.cached);
  const result = {
    screen: path,
    onPage: await page.evaluate(() => document.images.length),
    requests: sent.length,
    beforeScroll: firstScreen,
    notModified: sent.filter((entry) => unchanged.has(entry.id)).length,
    kilobytes: Math.round(sent.reduce((sum, entry) => sum + entry.bytes, 0) / 102.4) / 10,
    layoutShift: Math.round((await page.evaluate(() => window.__shift)) * 1000) / 1000,
  };
  await page.close();
  return result;
}

const profileDir = mkdtempSync(join(tmpdir(), "image-lab-"));
const launch = () =>
  chromium.launchPersistentContext(profileDir, {
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    colorScheme: "dark",
    hasTouch: true,
    isMobile: true,
  });

const drawer = await chromium.launch();
const plan = fixtures("http://store");
const pictures = await drawPictures(drawer, plan.paths);
await drawer.close();
const store = await serveStore(pictures);
const data = fixtures(`http://127.0.0.1:${store.address().port}`);

const rows = [];
for (const visit of ["first visit", "return visit"]) {
  const context = await launch();
  if (visit === "first visit") await seed(context, data);
  for (const path of ["/", `/u/${PROFILE}`]) rows.push({ visit, ...(await measure(context, path)) });
  await context.close();
}
store.close();
rmSync(profileDir, { recursive: true, force: true });

const avatarBytes = (pick) => {
  const sizes = [...pictures].filter(([path]) => path.startsWith("avatars/") && pick(path)).map(([, body]) => body.length);
  return sizes.length ? `${Math.round(sizes.reduce((a, b) => a + b, 0) / sizes.length / 102.4) / 10} KB` : "none";
};
console.log(`Lab numbers. Upload max-age ${UPLOAD_MAX_AGE}s. ${PEOPLE} made-up people, ${POSTS} posts.`);
console.log(`Avatars stored the ${AVATARS} way. Average full avatar ${avatarBytes((path) => !isSmallCopy(path))}, small copy ${avatarBytes(isSmallCopy)}.`);
console.table(rows);
