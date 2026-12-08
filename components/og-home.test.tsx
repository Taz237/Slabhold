import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { OG_BYTE_BUDGET, renderHomeOg, renderOg } from "@/components/og-frame";
import { HOME_OG_COPY, HOME_OG_PHOTOS, HOME_OG_SLAB_PNG } from "@/components/og-home";
import { HOME_OG_ALT, LANDING_OPEN_GRAPH, LANDING_TWITTER } from "@/lib/landing/seo";
import { homeShareImage } from "@/lib/social/share-image";

const ROOT = process.cwd();
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const hash = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

describe("home link preview image", () => {
  it("says the new lines, word for word, with none of the banned words", () => {
    assert.deepEqual(HOME_OG_COPY, {
      wordmark: "Slabhold",
      headline: "The sports card",
      accent: "timeline.",
      sub: "Post your cards. Talk cards with collectors.",
      site: "slabhold.app",
    });
    const words = [...Object.values(HOME_OG_COPY), HOME_OG_ALT].join("\n");
    assert.doesNotMatch(words, /\bfree\b|\bbest\b|\bAI\b|number one|#1\b|Quick Comp|\$\s?\d/i);
  });

  it("shows the two real hero photos from the landing page, and nothing drawn in their place", () => {
    assert.deepEqual(HOME_OG_PHOTOS, {
      card: "public/landing/hero-card.jpg",
      slab: "public/landing/puka-nacua-psa10-slab.webp",
    });
    for (const file of Object.values(HOME_OG_PHOTOS)) assert.ok(existsSync(join(ROOT, file)), file);
    const source = read("components/og-home.tsx");
    // Written-out paths, so the deploy bundles these files and no others.
    assert.match(source, /join\(process\.cwd\(\), "public\/landing\/hero-card\.jpg"\)/);
    assert.match(source, /join\(process\.cwd\(\), "assets\/og\/home-slab\.png"\)/);
    assert.equal(HOME_OG_SLAB_PNG, "assets/og/home-slab.png");
    assert.ok(existsSync(join(ROOT, HOME_OG_SLAB_PNG)), "the slab's PNG copy is committed");
    assert.doesNotMatch(source, /join\(process\.cwd\(\), [a-z]/i, "no path the bundler can't follow");
    assert.doesNotMatch(source, /filter:|backdropFilter|blur\(/, "no blur on anything");
    assert.doesNotMatch(source, /teal|<svg|<path/i, "no teal and no drawn art");
    assert.match(source, /#07050D/i);
    assert.match(source, /124, ?58, ?237|#7C3AED/i);
    assert.match(source, /#A78BFA/i);
  });

  it("renders a 1200x630 PNG that is small enough for iMessage and X, and is not the plain fallback", async () => {
    const response = await renderHomeOg();
    assert.equal(response.headers.get("content-type"), "image/png");
    assert.match(response.headers.get("cache-control") ?? "", /^public/);
    const bytes = Buffer.from(await response.arrayBuffer());
    assert.equal(bytes.readUInt32BE(16), 1200);
    assert.equal(bytes.readUInt32BE(20), 630);
    assert.ok(bytes.length <= OG_BYTE_BUDGET, `${bytes.length} bytes is over the budget`);
    const fallback = Buffer.from(await (await renderOg(homeShareImage())).arrayBuffer());
    assert.notEqual(hash(bytes), hash(fallback));
  });

  it("gives the image real alt text on Open Graph, Twitter and both image routes", () => {
    assert.ok(HOME_OG_ALT.length > 40);
    assert.match(HOME_OG_ALT, /The sports card timeline/);
    assert.match(HOME_OG_ALT, /Jaxson Dart/);
    assert.match(HOME_OG_ALT, /Puka Nacua/);
    assert.deepEqual([...LANDING_OPEN_GRAPH.images], [{ url: "/opengraph-image", width: 1200, height: 630, alt: HOME_OG_ALT }]);
    assert.deepEqual([...LANDING_TWITTER.images], [{ url: "/twitter-image", width: 1200, height: 630, alt: HOME_OG_ALT }]);
    assert.equal(LANDING_TWITTER.card, "summary_large_image");
    for (const route of ["app/opengraph-image.tsx", "app/twitter-image.tsx"]) {
      assert.match(read(route), /export const alt = HOME_OG_ALT;/, route);
    }
  });
});
