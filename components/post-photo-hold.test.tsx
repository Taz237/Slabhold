import "@/lib/test/dom-installed";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, describe, it } from "node:test";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { PostPhotoGrid } from "@/components/post-photo-grid";
import { ProfileCardGrid } from "@/components/profile-card-grid";
import { forgetPhotoSizes, rememberPhotoSize } from "@/lib/social/photo-sizes";

let root: Root | null = null;
let host: HTMLElement;
const draw = (images: string[], fit: "feed" | "full" = "full") =>
  act(() => root!.render(createElement(PostPhotoGrid, { images, fit, onOpen: () => {} })));
const photo = () => host.querySelector("img")!;
function mount() {
  forgetPhotoSizes();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
}
afterEach(() => {
  act(() => root?.unmount());
  host.remove();
});

describe("a post's photo on its own page", () => {
  it("keeps the box it was drawn with when the post redraws after it loads", () => {
    mount();
    draw(["https://example.com/slab.jpg"]);
    assert.match(photo().className, /aspect-\[4\/5\]/);
    assert.match(photo().className, /object-contain/, "the whole photo, never cropped");
    // It loads, its size is remembered, then a like redraws the post.
    rememberPhotoSize("https://example.com/slab.jpg", 749, 1280);
    draw(["https://example.com/slab.jpg"]);
    assert.match(photo().className, /aspect-\[4\/5\]/);
    assert.equal(photo().style.aspectRatio, "");
  });

  it("opened from the feed, it takes the photo's own shape from the first frame, and a new photo starts over", () => {
    mount();
    rememberPhotoSize("https://example.com/slab.jpg", 749, 1280);
    draw(["https://example.com/slab.jpg"]);
    assert.equal(photo().style.aspectRatio.replace(/\s/g, ""), "749/1280");
    draw(["https://example.com/other.jpg"]);
    assert.equal(photo().style.aspectRatio, "");
    assert.match(photo().className, /aspect-\[4\/5\]/);
    draw(["https://example.com/other.jpg", "https://example.com/slab.jpg"]);
    assert.equal(host.querySelectorAll("img").length, 2);
  });
});

describe("a collector's full card page", () => {
  it("skips the tiles that are off screen, like Collection, and holds their room", () => {
    mount();
    const card = { id: "c1", playerName: "Demo Collector", year: 2023, setBrand: "Prizm", cardNumber: "1", sport: "Basketball", photoDataUrl: null, accent: "#7C3AED", estimatedSellPrice: 0, createdAt: "2024-01-01T00:00:00.000Z" };
    act(() => root!.render(createElement(ProfileCardGrid, { cards: [card] as never, username: "demo", values: new Map() })));
    assert.ok(host.querySelector("ul.profile-cards > [data-tile='c1']"));
    const css = readFileSync("app/globals.css", "utf8");
    const rule = css.slice(css.indexOf(".profile-cards > [data-tile],"));
    assert.match(rule.slice(0, rule.indexOf("}")), /content-visibility: auto;\s*contain-intrinsic-block-size: auto /);
    // The tile under a finger draws whole, so its press and focus ring are never cut off.
    assert.match(css, /\.profile-cards > \[data-tile\]:is\(:hover, :active, :focus-within\),\s*\.profile-cards > \[data-tile\]:has\(\[data-pressed\]\),[^{]*\{\s*content-visibility: visible;/);
  });
});
