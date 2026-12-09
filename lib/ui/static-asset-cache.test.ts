import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { before, describe, it } from "node:test";
import nextConfig from "@/next.config";

type Rule = { source: string; headers: { key: string; value: string }[] };
let rules: Rule[] = [];
before(async () => {
  rules = (await nextConfig.headers?.()) ?? [];
});
const cacheFor = (source: string) =>
  rules.find((rule) => rule.source === source)?.headers.find((header) => header.key === "Cache-Control")?.value ?? null;

describe("static asset caching", () => {
  it("lets a browser keep badges, icons, the logo and landing art for a day", () => {
    for (const source of ["/badges/:path*", "/icons/:path*", "/landing/:path*", "/quick-comp/:path*", "/logo.svg", "/apple-touch-icon.png"]) {
      assert.equal(cacheFor(source), "public, max-age=86400, stale-while-revalidate=604800", source);
    }
  });

  it("does not mark them immutable: the file names carry no version", () => {
    for (const rule of rules) {
      for (const header of rule.headers) assert.ok(!/immutable/.test(header.value), rule.source);
    }
  });

  it("covers every folder of pictures in public/", () => {
    const root = join(process.cwd(), "public");
    const folders = readdirSync(root, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
      .map((entry) => entry.name);
    for (const folder of folders) assert.ok(cacheFor(`/${folder}/:path*`), `public/${folder} has no cache rule`);
    for (const file of ["logo.svg", "apple-touch-icon.png"]) assert.ok(existsSync(join(root, file)), file);
  });

  it("still never caches the push service worker", () => {
    assert.equal(cacheFor("/sw.js"), "no-cache");
  });
});
