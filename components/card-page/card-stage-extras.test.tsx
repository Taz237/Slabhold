import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import { JSDOM } from "jsdom";
import { act, createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "https://slabhold.test/", pretendToBeVisual: true });
const win = dom.window;
function expose(name: string, value: unknown) {
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
}
expose("window", win);
expose("document", win.document);
expose("navigator", win.navigator);
expose("HTMLElement", win.HTMLElement);
expose("Node", win.Node);
expose("Element", win.Element);
expose("IS_REACT_ACT_ENVIRONMENT", true);

after(() => win.close());

/** A made-up card and made-up photos. Test data only. */
const card = { playerName: "Dax Morrow", photoDataUrl: "https://example.test/card.jpg", accent: "#7c3aed" };
const extras = [
  { url: "https://example.test/back.jpg", label: "back" as const },
  { url: "https://example.test/corner.jpg", label: "corners" as const },
  { url: "https://example.test/plain.jpg", label: null },
];

/** The stage of a card with no extra photos: the photo, and the light that crosses it as it tilts. */
const BEFORE =
  '<link rel="preload" as="image" href="https://example.test/card.jpg" fetchPriority="high"/><section data-slot="card-hero" data-card-stage="" class="relative -mx-4 overflow-x-clip py-5"><div aria-hidden="true" data-card-glow="" class="pointer-events-none absolute inset-0 opacity-60 dark:opacity-65" style="background:radial-gradient(40% 42% at 30% 42%, #7c3aed 0%, transparent 100%), radial-gradient(40% 40% at 71% 60%, #5b21b6 0%, transparent 100%), radial-gradient(50% 48% at 50% 50%, rgba(167, 139, 250, 0.5) 0%, transparent 100%)"></div><div class="relative flex items-center justify-center px-4" style="height:calc(min(72vw, 18.5rem) * 1.4)"><button type="button" aria-label="View Dax Morrow full screen" class="tap relative block cursor-zoom-in rounded-xl border-0 bg-transparent p-0 outline-none focus-visible:ring-2 focus-visible:ring-violet-600 focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--background)]"><img src="https://example.test/card.jpg" alt="Dax Morrow" data-photo-index="0" decoding="async" loading="eager" fetchPriority="high" class="block h-auto w-auto rounded-xl shadow-[0_20px_36px_-20px_rgb(0_0_0/0.6)] ring-1 ring-black/10 dark:ring-white/10" style="max-height:calc(min(72vw, 18.5rem) * 1.4);max-width:min(calc(100vw - 2rem), 30rem)"/><span aria-hidden="true" class="pointer-events-none absolute inset-0 overflow-hidden rounded-xl"><span data-card-sheen="" class="card-sheen absolute inset-y-0 -inset-x-1/2 opacity-0"></span></span></button></div></section>';

async function stage() {
  return (await import("@/components/card-page/card-stage")).CardStage;
}

describe("card stage with extra photos", () => {
  it("looks exactly as it did when a card has no extras", async () => {
    const CardStage = await stage();
    assert.equal(renderToStaticMarkup(createElement(CardStage, { card })), BEFORE);
    assert.equal(renderToStaticMarkup(createElement(CardStage, { card, extras: [] })), BEFORE);
  });

  it("keeps the big front photo and adds a small 1 / N count with dots under it", async () => {
    const CardStage = await stage();
    const html = renderToStaticMarkup(createElement(CardStage, { card, extras }));
    assert.match(html, /data-card-photo-count=""[^>]*>.*1 \/ 4/);
    const dots = /data-card-photo-dots=""[^>]*>(.*?)<\/span><\/div>/.exec(html)?.[1] ?? "";
    assert.equal(dots.split("<span").length - 1, 4);
    // Still one image on the page: the front. Extras load in the viewer.
    assert.equal(html.split("<img").length - 1, 1);
    assert.match(html, /src="https:\/\/example\.test\/card\.jpg"/);
    assert.match(html, /aria-label="View Dax Morrow photos, 1 of 4"/);
  });

  it("takes no room: the count sits in the stage's own padding, so nothing moves", async () => {
    const CardStage = await stage();
    const html = renderToStaticMarkup(createElement(CardStage, { card, extras }));
    assert.match(html, /data-card-photo-count=""[^>]*class="[^"]*\babsolute\b/);
    assert.match(html, /style="height:calc\(min\(72vw, 18\.5rem\) \* 1\.4\)"/);
    assert.match(html, /class="relative -mx-4 overflow-x-clip py-5"/);
  });

  it("opens the viewer with [front, ...extras] and each extra's label as its caption", async () => {
    const CardStage = await stage();
    const { ImageLightboxContext } = await import("@/components/image-lightbox");
    const { createRoot } = await import("react-dom/client");
    const opened: unknown[][] = [];
    const host = win.document.createElement("div");
    win.document.body.append(host);
    const root = createRoot(host);
    await act(async () => {
      root.render(
        createElement(
          ImageLightboxContext.Provider,
          { value: (...args: unknown[]) => void opened.push(args) },
          createElement(CardStage, { card, extras }),
        ),
      );
    });
    await act(async () => {
      host.querySelector("button")!.dispatchEvent(new win.MouseEvent("click", { bubbles: true }));
    });
    assert.equal(opened.length, 1);
    const [src, alt, gallery, options] = opened[0] as [string, string, string[], { captions: (string | null)[] }];
    assert.equal(src, card.photoDataUrl);
    assert.equal(alt, "Dax Morrow");
    assert.deepEqual(gallery, [card.photoDataUrl, ...extras.map((extra) => extra.url)]);
    assert.deepEqual(options.captions, [null, "Back", "Corners", null]);
    await act(async () => root.unmount());
    host.remove();
  });

  it("a sideways swipe opens the next photo; a scroll does not", async () => {
    const { swipedToNext } = await import("@/components/card-page/card-stage");
    assert.equal(swipedToNext(-60, 4), true);
    assert.equal(swipedToNext(-20, 0), false);
    assert.equal(swipedToNext(-60, 80), false);
    assert.equal(swipedToNext(60, 0), false);
  });

  it("both card pages hand the stage their card's extras", () => {
    const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");
    for (const file of ["components/card-detail-shell.tsx", "components/public-card-view.tsx"]) {
      assert.match(read(file), /const extras = useCardExtraPhotos\(card\.id\);/, file);
      assert.match(read(file), /<CardStage card=\{card\} extras=\{extras\} \/>/, file);
    }
  });
});

describe("photo viewer captions", () => {
  it("uses a photo's caption as its alt and shows it above the dots", () => {
    const viewer = readFileSync(join(process.cwd(), "components/photo-viewer.tsx"), "utf8");
    assert.match(viewer, /alt=\{i === index \? \(captions\?\.\[i\] \?\? alt\) : ""\}/);
    assert.match(viewer, /data-photo-caption=""/);
    const lightbox = readFileSync(join(process.cwd(), "components/image-lightbox.tsx"), "utf8");
    assert.match(lightbox, /captions: options\?\.captions/);
  });
});
