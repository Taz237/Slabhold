import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, it } from "node:test";
import { act, createElement, type ReactElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { CardSlabArt } from "@/components/card-slab-art";
import type { ArtCard } from "@/components/card-slab-frame";
import { FirstScanDemo } from "@/components/onboarding/first-scan-demo";
import { PostCardTile } from "@/components/post-card-tile";
import { ProfileCardGrid } from "@/components/profile-card-grid";
import { shareNode } from "@/components/og-share";
import { cardShareImage, cardStoryImage, collectionShareImage } from "@/lib/social/share-image";
import type { PublicCard } from "@/lib/social/types";
import { installDom } from "@/lib/test/dom";
import { forgetCardShapes } from "@/lib/ui/card-shape";

installDom();

/**
 * The card's photo is never dressed as a slab: no grader label, grade badge or plastic case is
 * drawn on or around it. The grade is plain text beside the card's name.
 */
const root = process.cwd();
const read = (path: string) => readFileSync(join(root, path), "utf8");

const PHOTO = "https://example.test/graded.jpg";
const GRADED: ArtCard = {
  playerName: "Demo Player",
  year: 2023,
  yearLabel: "",
  setBrand: "Demo Set",
  grade: "PSA 10",
  grader: "PSA",
  gradeQualifier: "",
  accent: "#7C3AED",
  conditionType: "graded",
};

function publicCard(more: Partial<PublicCard> = {}): PublicCard {
  return {
    id: "c1",
    playerName: "Demo Player",
    year: 2023,
    setBrand: "Demo Set",
    cardNumber: "12",
    sport: "Football",
    photoDataUrl: PHOTO,
    accent: "#7C3AED",
    estimatedSellPrice: 0,
    createdAt: "2026-01-01T00:00:00.000Z",
    conditionType: "graded",
    grade: "PSA 10",
    grader: "PSA",
    ...more,
  };
}

let mounted: Root | null = null;
let host: HTMLElement;

beforeEach(() => {
  forgetCardShapes();
  if (mounted) act(() => mounted!.unmount());
  document.body.innerHTML = "";
  host = document.createElement("div");
  document.body.append(host);
  mounted = createRoot(host);
});

const show = (element: ReactElement) => act(() => mounted!.render(element));

function load(width: number, height: number) {
  const img = host.querySelector("img")!;
  Object.defineProperty(img, "naturalWidth", { configurable: true, value: width });
  Object.defineProperty(img, "naturalHeight", { configurable: true, value: height });
  act(() => {
    img.dispatchEvent(new window.Event("load"));
  });
}

/** Every kind of photo a graded card can have, by its natural size. */
const PHOTOS: [name: string, width: number, height: number][] = [
  ["the card alone", 1000, 1400],
  ["the whole slab", 749, 1280],
  ["a phone picture", 3024, 4032],
  ["a screenshot", 1179, 2556],
  ["a sideways card", 1400, 1000],
];

describe("nothing is drawn on or around a graded card's photo", () => {
  for (const [name, width, height] of PHOTOS) {
    it(`${name}: just the photo, whole, in the same 3:5 box before and after it loads`, () => {
      show(createElement(CardSlabArt, { card: GRADED, index: 99, source: { kind: "plain", src: PHOTO }, status: "loaded", onStatus: () => {} }));
      const box = host.firstElementChild!;
      const img = host.querySelector("img")!;
      assert.match(box.className, /aspect-\[3\/5\] w-full/);
      load(width, height);
      assert.equal(host.firstElementChild, box, "the same box, so nothing moves");
      assert.equal(host.querySelector("img"), img, "the same photo element, so it isn't loaded twice");
      assert.match(box.className, /aspect-\[3\/5\] w-full/);
      assert.match(img.className, /object-contain/);
      assert.equal(host.textContent, "", "no label, grade or name on the photo");
      assert.doesNotMatch(host.innerHTML, /bg-gradient-to|linear-gradient|mix-blend-screen/, "no plastic case or glare");
    });
  }

  it("with no photo it is the designed stand-in, with no grader on it", () => {
    show(createElement(CardSlabArt, { card: GRADED, index: 0, source: { kind: "none" }, status: "loading", onStatus: () => {} }));
    assert.ok(host.querySelector("[data-placeholder]"));
    assert.doesNotMatch(host.textContent ?? "", /PSA|10/);
  });

  it("no grader's label colors are left in the app's components", () => {
    const files = (dir: string): string[] =>
      readdirSync(join(root, dir), { withFileTypes: true }).flatMap((item) =>
        item.isDirectory() ? files(`${dir}/${item.name}`) : /\.tsx?$/.test(item.name) && !/\.test\./.test(item.name) ? [`${dir}/${item.name}`] : [],
      );
    for (const file of files("components")) assert.doesNotMatch(read(file), /#C8102E|#B9BEC6|#1F5FBF|data-tone=\{tone\} data-kind|SampleSlab/, file);
  });
});

describe("the window fits the photo, so no dark bands frame a card", () => {
  const windowOf = (width: number, height: number) => {
    show(createElement(CardSlabArt, { card: GRADED, index: 99, source: { kind: "plain", src: PHOTO }, status: "loaded", onStatus: () => {} }));
    load(width, height);
    return host.querySelector("img")!.parentElement!.className;
  };
  it("card-shaped for a card, wide for a sideways one, 3:5 for a slab or a bigger picture", () => {
    assert.match(windowOf(1000, 1400), /aspect-\[5\/7\]/);
    forgetCardShapes();
    assert.match(windowOf(1400, 1000), /aspect-\[7\/5\]/);
    forgetCardShapes();
    assert.match(windowOf(3024, 4032), /aspect-\[3\/5\]/);
    forgetCardShapes();
    assert.equal(windowOf(749, 1280), "relative aspect-[3/5] w-full", "the real slab brings its own edge");
  });
});

describe("the grade is plain text by the card's name", () => {
  const plain = (html: string) => {
    const tag = html.match(/<span[^>]*>PSA 10<\/span>/)?.[0] ?? "";
    assert.ok(tag, "the grade is there");
    assert.doesNotMatch(tag, /rounded|\bbg-|\bring|border/, "text, not a pill");
  };

  it("on Collection and profile tiles, next to the year and set", () => {
    const html = renderToStaticMarkup(createElement(ProfileCardGrid, { cards: [publicCard()], username: "demo", values: new Map() }));
    assert.match(html.replace(/<[^>]+>/g, ""), /2023 · Demo Set · PSA 10/);
    plain(html);
  });

  it("on a post, with or without a price, and only once", () => {
    for (const priceText of ["$42.00", "No sales yet"]) {
      const html = renderToStaticMarkup(createElement(PostCardTile, { card: publicCard(), href: "/cards/c1", priceText }));
      const text = html.replace(/<[^>]+>/g, "|");
      assert.equal(text.match(/PSA 10/g)?.length, 1, priceText);
      plain(html);
    }
  });

  it("never on a raw card", () => {
    const html = renderToStaticMarkup(
      createElement(ProfileCardGrid, { cards: [publicCard({ conditionType: "raw", grade: "Raw", grader: "" })], username: "demo", values: new Map() }),
    );
    assert.doesNotMatch(html.replace(/<[^>]+>/g, "|"), /Raw|Graded/);
  });

  it("is kept in view where the line is cut to one row", () => {
    for (const file of ["components/profile/spotlight-carousel.tsx", "components/card-added-panel.tsx"]) {
      assert.match(read(file), /shrink-0 whitespace-pre[^>]*>\{` · \$\{(?:label\.)?grade\}`\}/, file);
    }
  });

  it("in the week strip, on a line that wraps so the set isn't cut either", () => {
    assert.match(read("components/week-strip.tsx"), /line-clamp-3 break-words[^]*?<SetAndGrade line=\{yearSetLine\(card\)\} grade=\{grade\} \/>/);
  });

  it("on the post-it sheet and the add preview, where the drawn label was the only place it showed", () => {
    for (const file of ["components/post-it-sheet.tsx", "components/add-card/add-card-flow.tsx"]) assert.match(read(file), /gradeText\(/, file);
  });
});

describe("onboarding's sample card", () => {
  it("wears no slab label", () => {
    const html = renderToStaticMarkup(createElement(FirstScanDemo, { sport: "Football" }));
    assert.doesNotMatch(html, /data-slab-label|Slabhold collector|Since/);
    assert.match(html, />Sample</, "still says it is a sample");
  });
});

describe("share images", () => {
  const STORED = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M8AAAMBAQAY3Y2wAAAAAElFTkSuQmCC";
  const fields = { player: "Demo Player", year: 2023, setBrand: "Demo Set", grade: "PSA 10", grader: "PSA", conditionType: "graded" as const, imageUrl: STORED };
  const words = (node: ReactNode) =>
    renderToStaticMarkup(node as ReactElement)
      .replace(/<[^>]+>/g, "|")
      .split("|")
      .filter(Boolean);
  const model = cardShareImage({ found: true, isPublic: true, ownerHandle: "demo", ...fields });

  for (const [name, image, width, height] of [
    ["a card's link preview", model, 1200, 630],
    ["a card's tall image", model, 1080, 1350],
    ["a card's Story", cardStoryImage(model, []), 1080, 1920],
  ] as const) {
    it(`${name} says the name and grade once, in its text, and nothing over the photo`, () => {
      const said = words(shareNode(image, { width, height }));
      assert.equal(said.filter((word) => /^demo player$/i.test(word)).length, 1);
      assert.deepEqual(said.filter((word) => /PSA|^10$/.test(word)), ["PSA 10"]);
    });
  }

  it("a collection's cards each keep their grade as a small line under the photo", () => {
    const image = collectionShareImage({
      username: "demo",
      displayName: "Demo",
      avatarUrl: null,
      cards: [fields, { ...fields, imageUrl: STORED.replace("AAAABCAQ", "AAAACCAQ"), conditionType: "raw", grade: "", grader: "" }],
      publicCardCount: 2,
    });
    const said = words(shareNode(image, { width: 1200, height: 630 }));
    assert.deepEqual(said.filter((word) => /PSA|^10$/.test(word)), ["PSA 10"]);
    assert.equal(said.filter((word) => /^demo player$/i.test(word)).length, 0);
  });

  const wide = { src: STORED, grade: "", shape: "landscape" as const, aspect: 1.4 };
  const boxOf = (html: string) => html.match(/<div style="([^"]*)"[^>]*><img src="data:image\/png[^>]*>/)?.[1] ?? "";
  const px = (style: string, key: string) => Number(style.match(new RegExp(`(?:^|;)${key}:([\\d.]+)px`))?.[1]);

  it("every card is just its photo: no clear case, edge or backing, in the photo's own shape", () => {
    for (const [slab, aspect] of [
      [{ src: STORED, grade: "", shape: "portrait" as const, aspect: 1000 / 1400 }, 1000 / 1400],
      [{ src: STORED, grade: "", shape: "slab" as const, aspect: 749 / 1280 }, 749 / 1280],
      [{ src: STORED, grade: "PSA 10", shape: "photo" as const, aspect: 0.75 }, 0.75],
      [wide, 1.4],
    ] as const) {
      const html = renderToStaticMarkup(shareNode({ ...model, slabs: [slab] }, { width: 1200, height: 630 }) as ReactElement);
      const box = boxOf(html);
      assert.ok(box, "the photo is drawn");
      assert.doesNotMatch(html, /rgba\(255,255,255,0\.24\)/, "no clear case");
      assert.doesNotMatch(box, /border:|background|padding/, "no edge or backing");
      assert.ok(Math.abs(px(box, "width") / px(box, "height") - aspect) < 0.01, `${box} is ${aspect}`);
    }
  });

  it("a posted photo has no edge drawn around it either", () => {
    const source = read("components/og-share.tsx");
    const photo = source.slice(source.indexOf("function Photo("), source.indexOf("/** Up to three items"));
    assert.doesNotMatch(photo, /border:|backgroundColor/);
  });

  it("tilted cards keep their corners: nothing around them hides overflow, which the renderer turns into a cut", () => {
    const three = [1, 0.7143, 0.7142].map((aspect, at) => ({ src: STORED + "=".repeat(at), grade: "", shape: "portrait" as const, aspect }));
    const image = { ...collectionShareImage({ username: "demo", displayName: "Demo", avatarUrl: null, cards: [], publicCardCount: 3 }), slabs: three };
    const html = renderToStaticMarkup(shareNode(image, { width: 1200, height: 630 }) as ReactElement);
    assert.equal(html.match(/rotate\(/g)?.length, 3);
    const open: string[] = [];
    for (const [tag] of html.matchAll(/<\/?(?:div|img)[^>]*>/g)) {
      if (tag.startsWith("</")) open.pop();
      else if (tag.startsWith("<div")) {
        open.push(tag);
        if (tag.includes("rotate(")) assert.equal(open.some((parent) => /overflow:hidden/.test(parent)), false);
      }
    }
  });
});

describe("the pages a shared link opens, and cards in messages", () => {
  it("draw no clear case around the photo", () => {
    for (const file of ["components/invite/slab-fan.tsx", "components/open-to-offers.tsx"]) {
      assert.doesNotMatch(read(file), /acrylic|slab edge|from-white\/2|from-zinc-100 to-zinc-300/, file);
    }
  });
});
