import "@/lib/test/server-only-stub";
import assert from "node:assert/strict";
import { priceInfoLines } from "@/components/card-page/value-head";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { installDom } from "@/lib/test/dom";
import { PRICE_BASIS_LINE, TRAWL_ATTRIBUTION } from "@/lib/comps/price-basis";
import { CompEmpty } from "@/components/comp-basis";
import { COLLECTION_LOAD_ERROR } from "@/components/collection-provider";
import { AppStoreBadge } from "@/components/landing/app-store-badge";
import { APP_STORE_URL } from "@/lib/landing/app-store";

installDom();
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function read(path: string) {
  return readFileSync(join(process.cwd(), path), "utf8");
}

function count(haystack: string, needle: string) {
  return haystack.split(needle).length - 1;
}

function sourceFiles(dir: string): string[] {
  return readdirSync(join(process.cwd(), dir)).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(join(process.cwd(), path)).isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

describe("launch copy: USD price basis", () => {
  it("is one line in lib/comps/price-basis.ts, used by the public comps", () => {
    assert.equal(PRICE_BASIS_LINE, "Prices in USD from recent US sold listings");
    for (const path of [...sourceFiles("components"), ...sourceFiles("app"), ...sourceFiles("lib")]) {
      if (path === join("lib", "comps", "price-basis.ts")) continue;
      assert.equal(read(path).includes(PRICE_BASIS_LINE), false, `${path} repeats the USD line`);
    }
    assert.match(read("components/public-card-comps.tsx"), /\{PRICE_BASIS_LINE\}/);
  });
  it("reaches the card page and the public card page behind ⓘ", () => {
    // Both card pages draw the value section, whose ⓘ always carries the USD basis with live prices.
    assert.match(read("components/card-detail.tsx"), /<CardValueView\b/);
    assert.match(read("components/public-card-view.tsx"), /<CardValueView\b/);
    assert.match(read("components/card-page/card-value.tsx"), /<PriceInfo lines=\{info\}/);
    assert.ok(priceInfoLines().includes(PRICE_BASIS_LINE));
  });
});

describe("launch copy: marketplace wording", () => {
  it("waits for a recent sale, not an eBay sale, on the empty read", () => {
    const empty = renderToStaticMarkup(createElement(CompEmpty, {}));
    assert.match(empty, /We&#x27;ll show a value once this card has a recent sale\./);
    assert.doesNotMatch(empty, /sells on eBay/);
  });

  it("keeps the Trawl attribution as it is", () => {
    assert.equal(TRAWL_ATTRIBUTION, "Sold data via Trawl (third-party, not affiliated with eBay)");
  });
});

describe("launch copy: collection load error", () => {
  it("shows a plain message and keeps the raw error in the console", () => {
    assert.equal(COLLECTION_LOAD_ERROR, "Couldn't load your collection");
    const provider = read("components/collection-provider.tsx");
    assert.match(provider, /console\.warn\(/);
    // Both load paths (first load and reload) show the plain message.
    assert.equal(count(provider, "report(error, COLLECTION_LOAD_ERROR)"), 2);
  });

  it("offers Retry next to the error and keeps the welcome on an empty collection", () => {
    const dash = read("components/dashboard.tsx");
    assert.match(dash, /\{syncError\}[\s\S]{0,200}<button[^>]*type="button"[^>]*onClick=\{\(\) => void reload\(\)\}[^>]*>\s*Retry\s*<\/button>/);
    assert.match(dash, /className="[^"]*hit-44[^"]*"[^>]*>\s*Retry/);
    assert.doesNotMatch(dash, /syncError \? null :/);
    assert.match(
      dash,
      /shouldShowFirstCardWelcome\(\{ cardCount: cards\.length, ready, syncError: loadFailed \? syncError : null \}\) \? \(\s*<FirstCardWelcome handle=/,
    );
    // A failed load shows Couldn't load with Try again, never the welcome.
    assert.match(dash, /if \(loadFailed && cards\.length === 0\)[\s\S]{0,300}<ReadRetry title=\{COLLECTION_LOAD_ERROR\} onRetry=\{reload\} \/>/);
  });
});

describe("launch copy: about, privacy and metadata", () => {
  it("says what Slabhold is and links Privacy next to Terms and Support", () => {
    const about = read("app/(app)/about/page.tsx").replace(/\s+/g, " ");
    assert.match(
      about,
      /Slabhold is where sports card collectors comp their cards with recent sold prices, track what their collection is worth, and talk cards\./,
    );
    const terms = about.indexOf('href="/terms"');
    const privacy = about.indexOf('href="/privacy"');
    const support = about.indexOf('href="/support"');
    assert.ok(terms > 0 && privacy > 0 && support > 0);
  });

  it("drops the unset support email fallback from Privacy", () => {
    const privacy = read("app/(app)/privacy/page.tsx");
    assert.doesNotMatch(privacy, /not set up yet|TODO/);
    assert.match(privacy, /href=\{`mailto:\$\{email\}`\}/);
  });

  it("adds the Apple smart banner for the App Store app", () => {
    assert.match(read("app/layout.tsx"), /itunes: \{ appId: "6831357026" \}/);
  });
});

describe("launch copy: App Store link", () => {
  it("links to the App Store listing without saying free", () => {
    assert.equal(APP_STORE_URL, "https://apps.apple.com/app/id6831357026");
    const source = read("components/landing/app-store-badge.tsx");
    assert.doesNotMatch(source, /free/i);
    assert.match(source, /^"use client";/);
  });

  it("draws Apple's official badge in the nav, the hero and the close, ahead of Open Slabhold", () => {
    assert.doesNotMatch(read("components/landing-page.tsx"), /"use client"/);
    const landing = read("components/landing-page.tsx");
    assert.equal(count(landing, '<AppStoreBadge variant="nav" />'), 1);
    const sections = read("components/landing/sections.tsx");
    assert.equal(count(sections, '<AppStoreBadge variant="primary" />'), 2);
    for (const group of sections.split('<div className="lp-ctas">').slice(1)) {
      assert.ok(group.indexOf('<AppStoreBadge variant="primary" />') < group.indexOf("<LandingOpen"), "the App Store comes first");
    }
  });

  it("shows the badge on the web and hides it inside the iOS app", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    act(() => root.render(createElement(AppStoreBadge, { variant: "primary" })));
    const link = host.querySelector("a");
    assert.ok(link);
    assert.equal(link.getAttribute("href"), APP_STORE_URL);
    assert.equal(link.querySelector("img")?.getAttribute("src"), "/landing/app-store-badge.svg");
    assert.equal(link.textContent, "", "the official artwork, with no label of our own");
    act(() => root.unmount());

    const win = window as Window & { Capacitor?: { isNativePlatform: () => boolean } };
    win.Capacitor = { isNativePlatform: () => true };
    try {
      const native = createRoot(host);
      act(() => native.render(createElement(AppStoreBadge, { variant: "primary" })));
      assert.equal(host.querySelector("a"), null);
      act(() => native.unmount());
    } finally {
      delete win.Capacitor;
      host.remove();
    }
  });
});
