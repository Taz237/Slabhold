import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { photoClass } from "@/components/card-slab-art";
import { CardThumb } from "@/components/card-thumb";
import { CardPhoto as FacePhoto } from "@/components/face-off/stage";
import { PostPhotoGrid } from "@/components/post-photo-grid";
import { AddedPop } from "@/components/scan/added-pop";
import { RevealSpinCard } from "@/components/scan/scan-reveal";
import { CardPhoto as SheetPhoto, RevealCard } from "@/components/scan/sheet-parts";
import type { FaceCard } from "@/lib/face-off/game";

/**
 * Whatever card a collector photographs or uploads is what shows: never cropped to its box.
 * A new `object-cover` in components/ fails here until it is a face, a cover, a video or a
 * sold listing, and is listed below with how many the file has.
 */
const root = process.cwd();
const PHOTO = "https://example.test/slab.jpg";

const NOT_CARD_PHOTOS: Record<string, [count: number, why: string]> = {
  "avatar.tsx": [2, "avatars"],
  "catalog-feed.tsx": [1, "avatar"],
  "catalog-feed-comments.tsx": [1, "avatar"],
  "face-off/boards.tsx": [1, "avatar"],
  "trending-now-strip.tsx": [1, "avatar"],
  "profile-edit-sheet.tsx": [1, "profile cover"],
  "profile-view.tsx": [1, "profile cover"],
  "post-gif.tsx": [1, "GIF"],
  "post-video.tsx": [2, "video and its poster"],
  "unplayable-tile.tsx": [1, "video poster"],
  "invite/share-collection-card.tsx": [1, "our own link preview, already 1200 x 630"],
  "scan/listing-photo.tsx": [1, "sold listing"],
  "scan/pick-card.tsx": [1, "sold listing (the collector's own photo beside it is whole)"],
  "card-photo-field.tsx": [1, "the add form's preview: the Add flow is changed only on its own"],
  "og-share.tsx": [1, "avatar"],
};

function sources(dir: string, prefix = ""): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((item) =>
    item.isDirectory()
      ? sources(join(dir, item.name), `${prefix}${item.name}/`)
      : /\.tsx?$/.test(item.name) && !/\.test\./.test(item.name)
        ? [`${prefix}${item.name}`]
        : [],
  );
}

describe("a collector's card photo is never cropped on screen", () => {
  it("nothing in components/ crops a photo but faces, covers, videos and sold listings", () => {
    const found: Record<string, number> = {};
    for (const file of sources(join(root, "components"))) {
      const count = readFileSync(join(root, "components", file), "utf8").match(/\bobject-cover\b|objectFit: "cover"/g)?.length ?? 0;
      if (count) found[file] = count;
    }
    assert.deepEqual(found, Object.fromEntries(Object.entries(NOT_CARD_PHOTOS).map(([file, [count]]) => [file, count])));
  });

  const card = { playerName: "Demo Player", photoDataUrl: PHOTO, accent: "#7C3AED" };
  const face = { id: "1", player: "Demo Player", imageUrl: PHOTO } as FaceCard;
  const surfaces: Record<string, () => string> = {
    "small thumbs": () => renderToStaticMarkup(createElement(CardThumb, { card })),
    "a post with one photo": () => renderToStaticMarkup(createElement(PostPhotoGrid, { images: [PHOTO], onOpen: () => {} })),
    "a post with three photos": () => renderToStaticMarkup(createElement(PostPhotoGrid, { images: [PHOTO, `${PHOTO}?2`, `${PHOTO}?3`], onOpen: () => {} })),
    "Face-off": () => renderToStaticMarkup(createElement(FacePhoto, { card: face })),
    "the scan sheet": () => renderToStaticMarkup(createElement(SheetPhoto, { photo: PHOTO, name: "Demo Player" })),
    "the scan reveal": () => renderToStaticMarkup(createElement(RevealCard, { photo: PHOTO })),
    "the scan stage, front and back": () => renderToStaticMarkup(createElement(RevealSpinCard, { photo: PHOTO, backPhoto: `${PHOTO}?back`, motion: "reading" })),
    "the added pop-up": () => renderToStaticMarkup(createElement(AddedPop, { photo: PHOTO })),
  };
  for (const [name, draw] of Object.entries(surfaces)) {
    it(`${name}: every photo is contained`, () => {
      const images = draw().match(/<img [^>]*>/g) ?? [];
      assert.ok(images.length > 0);
      for (const image of images) {
        assert.match(image, /\bobject-contain\b/);
        assert.doesNotMatch(image, /\bobject-cover\b/);
      }
    });
  }

  it("the Collection grid contains it, loading or loaded", () => {
    for (const status of ["loading", "loaded"] as const) assert.match(photoClass({ eager: false, status }), /\bobject-contain\b/);
  });

  it("the big-hit effect draws the whole photo too, as the sheet under it does", () => {
    const engine = readFileSync(join(root, "lib/scan/hit-fx/engine.ts"), "utf8");
    assert.match(engine, /const drawW = sourceAspect < aspect \? sheet\.width :/);
    assert.match(engine, /const drawH = sourceAspect < aspect \? \(/);
  });
});
