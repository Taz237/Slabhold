import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MorePhotosView } from "@/components/edit-card/more-photos";
import { CARD_PHOTO_LIMIT_ERROR, type CardPhoto } from "@/lib/cards/card-photos";

/** Made-up photos. Test data only. */
const photo = (n: number, label: CardPhoto["label"] = null): CardPhoto => ({
  id: `photo-${n}`,
  cardId: "card-fixture",
  url: `https://example.test/extra-${n}.jpg`,
  label,
  position: n,
});
const noop = () => {};
const view = (props: Record<string, unknown>) =>
  renderToStaticMarkup(
    createElement(MorePhotosView, {
      available: true,
      photos: [],
      adding: false,
      error: null,
      selectedId: null,
      onSelect: noop,
      onLabel: noop,
      onRemove: noop,
      onLibrary: noop,
      onCamera: noop,
      ...props,
    } as never),
  );
const count = (html: string, needle: string) => html.split(needle).length - 1;

describe("Edit card: More photos", () => {
  it("is hidden, and draws nothing, until the table exists", () => {
    assert.equal(view({ available: false, photos: [photo(1)] }), "");
  });

  it("starts with an Add photo tile and a camera button, both 44px or more", () => {
    const html = view({});
    assert.match(html, /<h2[^>]*>More photos<\/h2>/);
    assert.match(html, /Back, corners, close-ups\. Up to 4/);
    assert.match(html, /<button[^>]*aria-label="Add photo from library"[^>]*>/);
    assert.match(html, /<button[^>]*class="[^"]*min-h-11[^"]*"[^>]*>.*Take photo/);
    assert.doesNotMatch(html, new RegExp(CARD_PHOTO_LIMIT_ERROR.replace(".", "\\.")));
  });

  it("shows each extra as a tile with a named remove button", () => {
    const html = view({ photos: [photo(1, "back"), photo(2)] });
    assert.equal(count(html, "<img"), 2);
    assert.match(html, /alt="Back"/);
    assert.match(html, /alt="Photo 2"/);
    assert.match(html, /aria-label="Remove Back photo"/);
    assert.match(html, /aria-label="Remove photo 2"/);
    assert.match(html, /aria-label="Back photo, change label"/);
    assert.match(html, /aria-label="Photo 2, add a label"/);
    // Plain sized images: no next\/image, nothing to shift.
    assert.match(html, /loading="lazy"/);
  });

  it("offers Back, Corners, Other or none for the tapped tile", () => {
    const html = view({ photos: [photo(1, "corners")], selectedId: "photo-1" });
    assert.match(html, /role="radiogroup"[^>]*aria-label="Label for photo 1"/);
    for (const name of ["Back", "Corners", "Other", "No label"]) {
      assert.match(html, new RegExp(`role="radio"[^>]*>${name}<`), name);
    }
    assert.match(html, /aria-checked="true"[^>]*>Corners</);
    assert.equal(count(html, 'role="radio"'), 4);
    // Every choice is a 44px target.
    assert.equal(count(html, 'role="radio"'), (html.match(/role="radio"[^>]*class="[^"]*min-h-11/g) ?? []).length);
  });

  it("stops at 4 and says why", () => {
    const html = view({ photos: [photo(1), photo(2), photo(3), photo(4)] });
    assert.match(html, /You can add up to 4 more photos\./);
    assert.doesNotMatch(html, /Add photo from library|Take photo/);
    assert.equal(count(html, "<img"), 4);
  });

  it("holds a skeleton tile while a photo uploads, and shows errors as an alert", () => {
    const html = view({ photos: [photo(1)], adding: true, error: "Couldn't read that photo. Try again." });
    assert.match(html, /data-photo-skeleton=""/);
    assert.match(html, /skeleton-shimmer/);
    assert.match(html, /role="alert"[^>]*>Couldn(&#x27;|')t read that photo\. Try again\./);
    assert.doesNotMatch(html, /animate-spin/);
  });

  it("is part of the edit screen only, not the Add flow", () => {
    const form = readFileSync(join(process.cwd(), "components/card-form.tsx"), "utf8");
    assert.equal(count(form, "<MorePhotos "), 1);
    assert.match(form, /<MorePhotos cardId=\{existing\.id\} \/>/);
  });

  it("uses no banned words, teal or bold", () => {
    const src = readFileSync(join(process.cwd(), "components/edit-card/more-photos.tsx"), "utf8");
    assert.doesNotMatch(src, /\b(best|AI|free|number one)\b|teal|font-bold|mail day/i);
  });
});
