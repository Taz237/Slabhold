import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { act, createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createRoot, type Root } from "react-dom/client";
import { ImageConfigContext } from "next/dist/shared/lib/image-config-context.shared-runtime";
import { imageConfigDefault } from "next/dist/shared/lib/image-config";
import { installDom } from "@/lib/test/dom";
import { SlabFrame, slabPhoto, type ArtCard } from "@/components/card-slab-frame";
import { CardSlabArt, photoClass, turnedPhotoStyle } from "@/components/card-slab-art";
import { PostCardTile } from "@/components/post-card-tile";
import { ProfileCardGrid } from "@/components/profile-card-grid";
import nextConfig from "@/next.config";
import { forgetCardShapes, rememberShape } from "@/lib/ui/card-shape";
import { SIDEWAYS_CARD_PHOTOS, photoTurn } from "@/lib/ui/sideways-photos";
import type { PublicCard } from "@/lib/social/types";

installDom();

const RAW: ArtCard = {
  playerName: "Demo Collector",
  year: 2023,
  yearLabel: "",
  setBrand: "Prizm",
  grade: "",
  gradeQualifier: "",
  certNumber: "",
  accent: "#7C3AED",
  conditionType: "raw",
};
const SLAB: ArtCard = { ...RAW, grade: "PSA 10", grader: "PSA", certNumber: "12345678", conditionType: "graded" };

// Plain <img> sources, so a load event is handled at once in these tests.
/** The whole slab, as the scanner saves it: 749 x 1280. */
const WHOLE_SLAB = "https://example.com/demo/whole-slab.jpg";
/** Cropped tight to the card inside the case: 914 x 1280. */
const TIGHT = "https://example.com/demo/tight.jpg";
const WIDE = "https://example.com/demo/wide.jpg";
/** A horizontal card saved on its side: the whole card, 914 x 1280. In our storage, so it goes through next/image. */
const SIDEWAYS = "https://knuwflptobyutrauxblj.supabase.co/storage/v1/object/public/card-photos/u1/sideways.jpg";
const SIDEWAYS_PLAIN = "https://example.com/demo/sideways.jpg";

function publicCard(partial: Partial<PublicCard> = {}): PublicCard {
  return {
    id: "c1",
    playerName: "Demo Collector",
    year: 2023,
    setBrand: "Prizm",
    cardNumber: "1",
    sport: "Basketball",
    photoDataUrl: null,
    accent: "#7C3AED",
    estimatedSellPrice: 0,
    createdAt: "2024-01-01T00:00:00.000Z",
    ...partial,
  };
}

function withImages(element: ReactElement) {
  return createElement(ImageConfigContext.Provider, { value: { ...imageConfigDefault, ...nextConfig.images } }, element);
}

function frame(card: ArtCard, props: { shape?: "portrait" | "landscape" | "slab" | "photo"; label?: "grader" | "sample"; fit?: "tile" | "hug" } = {}) {
  return renderToStaticMarkup(
    <SlabFrame card={card} {...props}>
      <i />
    </SlabFrame>,
  );
}

let root: Root | null = null;
let host: HTMLElement;

beforeEach(() => {
  forgetCardShapes();
  if (root) act(() => root!.unmount());
  document.body.innerHTML = "";
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

function load(img: HTMLImageElement, width: number, height: number) {
  Object.defineProperty(img, "naturalWidth", { configurable: true, value: width });
  Object.defineProperty(img, "naturalHeight", { configurable: true, value: height });
  act(() => {
    img.dispatchEvent(new window.Event("load"));
  });
}

function postTile(card: PublicCard) {
  act(() => root!.render(withImages(createElement(PostCardTile, { card, href: "/cards/c1", priceText: null }))));
}

describe("Photos that already show the real slab", () => {
  it("draws our case only around a graded card's photo that is card-shaped or sideways", () => {
    assert.equal(slabPhoto(SLAB, "slab"), "whole-slab");
    assert.equal(slabPhoto(SLAB, "photo"), "photo");
    assert.equal(slabPhoto(SLAB, "tall"), "photo");
    assert.equal(slabPhoto(SLAB, "portrait"), null);
    assert.equal(slabPhoto(SLAB, "landscape"), null);
    assert.equal(slabPhoto(RAW, "slab"), null);
    assert.equal(slabPhoto(RAW, "photo"), null);
    // Made-up sample slabs always wear their own label.
    assert.equal(slabPhoto(SLAB, "photo", "sample"), null);
    assert.match(frame(SLAB, { shape: "photo", label: "sample" }), /data-label="sample"/);
  });

  it("an uncropped photo takes the same 3:5 box, with the grade in the corner and no second case", () => {
    const out = frame(SLAB, { shape: "photo" });
    assert.match(out, /^<div class="relative aspect-\[3\/5\] w-full overflow-hidden rounded-\[10px\][^"]*" data-kind="slab"/);
    assert.match(out, /data-photo="photo"/);
    assert.match(out, /<span data-grade="" aria-hidden="true"[^>]*>PSA 10<\/span>/);
    assert.doesNotMatch(out, /Demo Collector|#12345678|repeating-linear-gradient|mix-blend-screen|bg-gradient-to-b/);
  });

  it("a phone picture of a slab loses the drawn case once it loads, in the grid and on a post, and nothing moves", () => {
    const card = publicCard({ conditionType: "graded", grade: "PSA 8", grader: "PSA", photoDataUrl: TIGHT });
    const grid = () => act(() => root!.render(withImages(createElement(ProfileCardGrid, { cards: [card], username: "demo", values: new Map() }))));
    for (const draw of [grid, () => postTile(card)]) {
      forgetCardShapes();
      act(() => root!.render(null));
      draw();
      const img = host.querySelector("img")!;
      load(img, 3024, 4032);
      const slab = host.querySelector("[data-kind='slab']")!;
      assert.equal(slab.getAttribute("data-photo"), "photo");
      assert.match(slab.className, /aspect-\[3\/5\]/);
      assert.equal(slab.querySelector("[data-grade]")?.textContent, "PSA 8");
      assert.equal(host.querySelector("img"), img, "the same photo element, so it isn't loaded twice");
      // The whole picture, nothing trimmed. The space around it is drawn from the same element.
      assert.match(img.className, /object-contain/);
      assert.equal(slab.querySelector("[data-photo-fill]")?.tagName, "CANVAS");
      assert.equal(host.querySelectorAll("img").length, 1);
    }
  });

  it("a screenshot fills the box, so only its top and bottom bars are lost, with nothing drawn around it", () => {
    postTile(publicCard({ conditionType: "graded", grade: "PSA 9", grader: "PSA", photoDataUrl: TIGHT }));
    load(host.querySelector("img")!, 1179, 2556);
    assert.equal(host.querySelector("[data-kind='slab']")!.getAttribute("data-photo"), "photo");
    assert.match(host.querySelector("img")!.className, /object-cover/);
    assert.equal(host.querySelector("[data-photo-fill]"), null);
  });

  it("a raw card's phone picture has nothing drawn around it", () => {
    postTile(publicCard({ conditionType: "raw", photoDataUrl: TIGHT }));
    load(host.querySelector("img")!, 3024, 4032);
    assert.equal(host.querySelector("[data-photo-fill]"), null);
    assert.match(host.querySelector("img")!.className, /object-cover/);
  });

  it("draws the real slab alone in the same 3:5 box: no drawn case, label or glare over it", () => {
    const out = frame(SLAB, { shape: "slab", fit: "hug" });
    assert.match(out, /^<div class="relative flex aspect-\[3\/5\] w-full flex-col" data-kind="slab"/);
    assert.match(out, /data-photo="whole-slab"/);
    // The drawn label's text and barcode, the acrylic case and its glare are gone.
    assert.doesNotMatch(out, /PSA|Demo Collector|#12345678|repeating-linear-gradient|mix-blend-screen|bg-gradient-to-b|p-1\.5/);
    // The photo's window is the whole box, not a 5:7 window that would clip the label.
    assert.doesNotMatch(out, /aspect-\[5\/7\]|aspect-\[7\/5\]|overflow-hidden/);
    assert.match(out, /<div class="relative h-full w-full"><i><\/i><\/div>/);
  });

  it("never crops it: the photo is contained, not covered", () => {
    assert.match(photoClass({ eager: true, status: "loaded", shape: "slab", whole: true }), /object-contain/);
    assert.doesNotMatch(photoClass({ eager: true, status: "loaded", shape: "slab", whole: true }), /object-cover/);
    // The same tall photo anywhere else still covers its window, as before.
    assert.match(photoClass({ eager: true, status: "loaded", shape: "slab" }), /object-cover/);
  });

  it("an old post whose stored photo holds the real label shows the whole slab once it loads, without moving", () => {
    postTile(publicCard({ conditionType: "graded", grade: "PSA 10", grader: "PSA", photoDataUrl: WHOLE_SLAB }));
    const before = host.querySelector("[data-kind='slab']")!;
    // Until the photo is measured: the drawn slab, in a 3:5 box.
    assert.match(before.className, /aspect-\[3\/5\]/);
    assert.equal(before.getAttribute("data-photo"), null);
    const img = host.querySelector("img")!;
    load(img, 749, 1280);
    const after = host.querySelector("[data-kind='slab']")!;
    assert.equal(after, before, "the same box, so the post doesn't move");
    assert.equal(host.querySelector("img"), img, "the same photo element, so it isn't loaded twice");
    assert.match(after.className, /aspect-\[3\/5\]/);
    assert.equal(after.getAttribute("data-photo"), "whole-slab");
    assert.match(img.className, /object-contain/);
    assert.doesNotMatch(after.textContent ?? "", /PSA/);
    assert.equal(after.querySelector("[data-placeholder]"), null);
  });

  it("draws a slab photo seen before whole from the first paint", () => {
    rememberShape(WHOLE_SLAB, 749, 1280);
    postTile(publicCard({ conditionType: "graded", grade: "PSA 10", grader: "PSA", photoDataUrl: WHOLE_SLAB }));
    assert.equal(host.querySelector("[data-kind='slab']")!.getAttribute("data-photo"), "whole-slab");
  });

  it("a photo cropped tight to the card keeps the drawn slab: the real label is not in it, and none is faked from the photo", () => {
    postTile(publicCard({ conditionType: "graded", grade: "PSA 9", grader: "PSA", photoDataUrl: TIGHT }));
    load(host.querySelector("img")!, 914, 1280);
    const slab = host.querySelector("[data-kind='slab']")!;
    assert.equal(slab.getAttribute("data-photo"), null);
    assert.match(slab.textContent ?? "", /PSA/);
    assert.match(host.querySelector("img")!.className, /object-cover/);
  });

  it("a raw card's tall photo is as before, and the grid shows a whole slab like a post does", () => {
    postTile(publicCard({ conditionType: "raw", photoDataUrl: WHOLE_SLAB }));
    load(host.querySelector("img")!, 749, 1280);
    assert.match(host.querySelector("[data-kind='card']")!.className, /aspect-\[5\/7\]/);
    assert.match(host.querySelector("img")!.className, /object-cover/);

    rememberShape(WHOLE_SLAB, 749, 1280);
    const grid = withImages(
      createElement(ProfileCardGrid, {
        cards: [publicCard({ conditionType: "graded", grade: "PSA 10", grader: "PSA", photoDataUrl: WHOLE_SLAB })],
        username: "demo",
        values: new Map(),
      }),
    );
    act(() => root!.render(grid));
    const slab = host.querySelector("[data-kind='slab']")!;
    assert.equal(slab.getAttribute("data-photo"), "whole-slab");
    assert.doesNotMatch(slab.textContent ?? "", /PSA/);
    assert.match(host.querySelector("img")!.className, /object-contain/);
  });
});

describe("Horizontal cards on posts", () => {
  it("a wide photo gets a wide 7:5 window and is shown whole", () => {
    postTile(publicCard({ conditionType: "raw", photoDataUrl: WIDE }));
    assert.match(host.querySelector("[data-kind='card']")!.className, /aspect-\[5\/7\]/);
    load(host.querySelector("img")!, 1280, 914);
    const box = host.querySelector("[data-kind='card']")!;
    assert.match(box.className, /aspect-\[7\/5\]/);
    assert.equal(box.getAttribute("data-shape"), "landscape");
    assert.match(host.querySelector("img")!.className, /object-contain/);
    assert.equal(host.querySelector("[data-turn]"), null);
  });

  it("knows which saved photos are sideways by card id, and no others", () => {
    const known = { "card-lebron": "right", "card-other": "left" } as const;
    assert.equal(photoTurn("card-lebron", known), "right");
    assert.equal(photoTurn("card-other", known), "left");
    assert.equal(photoTurn("c1", known), null);
    assert.equal(photoTurn("toString", known), null);
    assert.equal(photoTurn(null, known), null);
    assert.equal(photoTurn("c1"), null);
    // Card ids only: never a photo link, a name or a key.
    for (const [id, turn] of Object.entries(SIDEWAYS_CARD_PHOTOS)) {
      assert.match(id, /^[0-9a-f-]{36}$/);
      assert.ok(turn === "left" || turn === "right");
    }
  });

  it("turns a tall photo a quarter turn to fill the wide window: 5/7 of its width, 140% of its height", () => {
    assert.deepEqual(turnedPhotoStyle("right"), {
      position: "absolute",
      top: "50%",
      left: "50%",
      width: `${(5 / 7) * 100}%`,
      height: "140%",
      transform: "translate(-50%, -50%) rotate(90deg)",
    });
    assert.equal(turnedPhotoStyle("left").transform, "translate(-50%, -50%) rotate(-90deg)");
  });

  it("lists the 2026 Topps LeBron James: a quarter turn counter-clockwise, and no other card", () => {
    assert.deepEqual(SIDEWAYS_CARD_PHOTOS, { "e6f1c3e5-c145-49a5-99fa-e8eca21c3f6d": "left" });
    assert.equal(photoTurn("e6f1c3e5-c145-49a5-99fa-e8eca21c3f6d"), "left");
  });

  it("the LeBron's post shows it wide and turned back from the first paint", () => {
    postTile(publicCard({ id: "e6f1c3e5-c145-49a5-99fa-e8eca21c3f6d", conditionType: "raw", photoDataUrl: SIDEWAYS_PLAIN }));
    const box = host.querySelector("[data-kind='card']")!;
    assert.match(box.className, /aspect-\[7\/5\]/);
    assert.equal(host.querySelector<HTMLElement>("[data-turn='left']")!.style.transform, "translate(-50%, -50%) rotate(-90deg)");
  });

  function art(props: Partial<Parameters<typeof CardSlabArt>[0]> = {}) {
    act(() =>
      root!.render(
        withImages(
          createElement(CardSlabArt, {
            card: RAW,
            index: 99,
            source: { kind: "optimized", src: SIDEWAYS },
            status: "loading",
            onStatus: () => {},
            fit: "hug",
            turn: "right",
            ...props,
          }),
        ),
      ),
    );
  }

  it("an old sideways photo shows in a landscape window from the first paint, turned back, the file untouched", () => {
    art();
    const box = host.querySelector("[data-kind='card']")!;
    assert.match(box.className, /aspect-\[7\/5\]/);
    assert.equal(box.getAttribute("data-shape"), "landscape");
    const turned = host.querySelector<HTMLElement>("[data-turn]")!;
    assert.equal(turned.getAttribute("data-turn"), "right");
    assert.equal(turned.parentElement, box);
    assert.equal(turned.style.position, "absolute");
    assert.equal(turned.style.transform, "translate(-50%, -50%) rotate(90deg)");
    assert.match(turned.style.width, /^71\.42857\d*%$/);
    assert.equal(turned.style.height, "140%");
    assert.equal(turned.style.top, "50%");
    assert.equal(turned.style.left, "50%");
    const img = turned.querySelector("img")!;
    assert.match(img.className, /object-contain/);
    // The same stored file is asked for: nothing is re-saved.
    assert.match(decodeURIComponent(img.getAttribute("src") ?? ""), /card-photos\/u1\/sideways\.jpg/);
  });

  it("stays wide and turned once the tall file has loaded", () => {
    art({ source: { kind: "plain", src: SIDEWAYS_PLAIN } });
    load(host.querySelector("img")!, 914, 1280);
    assert.match(host.querySelector("[data-kind='card']")!.className, /aspect-\[7\/5\]/);
    assert.equal(host.querySelector("[data-turn] img")?.getAttribute("src"), SIDEWAYS_PLAIN);
  });

  it("turns the other way for a photo saved on its other side, and a plain (not optimized) photo too", () => {
    art({ turn: "left", source: { kind: "plain", src: "https://example.com/demo/side.jpg" } });
    assert.equal(host.querySelector<HTMLElement>("[data-turn='left']")!.style.transform, "translate(-50%, -50%) rotate(-90deg)");
    assert.match(host.querySelector("[data-kind='card']")!.className, /aspect-\[7\/5\]/);
  });

  it("never turns a photo that is already wide, a slab, or a missing photo", () => {
    art({ source: { kind: "plain", src: SIDEWAYS_PLAIN } });
    load(host.querySelector("img")!, 1280, 914);
    assert.equal(host.querySelector("[data-turn]"), null);
    assert.match(host.querySelector("img")!.className, /object-contain/);
    assert.match(host.querySelector("[data-kind='card']")!.className, /aspect-\[7\/5\]/);

    forgetCardShapes();
    act(() => root!.render(null));
    art({ card: SLAB });
    assert.equal(host.querySelector("[data-turn]"), null);
    assert.equal(host.querySelector("[data-kind='slab']")!.getAttribute("data-shape"), null);

    act(() => root!.render(null));
    art({ source: { kind: "none" } });
    assert.match(host.querySelector("[data-kind='card']")!.className, /aspect-\[5\/7\]/);
    assert.equal(host.querySelector("img"), null);
  });

  it("with no turn, every card draws exactly as before", () => {
    const html = (turn?: null) =>
      renderToStaticMarkup(
        withImages(
          createElement(CardSlabArt, {
            card: RAW,
            index: 0,
            source: { kind: "optimized", src: SIDEWAYS },
            status: "loading",
            onStatus: () => {},
            ...(turn === null ? { turn } : {}),
          }),
        ),
      );
    assert.equal(html(null), html());
    assert.doesNotMatch(html(), /data-turn|rotate\(/);
  });
});
