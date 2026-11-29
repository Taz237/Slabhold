import "@/lib/test/server-only-stub";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { deflateSync, crc32 } from "node:zlib";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { STORY, STORY_SAFE, shareNode } from "@/components/og-share";
import { cardShareImage, cardStoryImage, isGenericCardImage, latestSold, type StorySale } from "@/lib/social/share-image";
import { cardStoryResponse } from "./card-story";

const CARD_ID = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
const NOW = new Date("2026-11-29T12:00:00Z");

/** A small PNG card photo built in memory: a light border and a purple-gray face. No real player. */
function fixturePng(width: number, height: number): string {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * 3 + 1);
    raw[rowStart] = 0;
    for (let x = 0; x < width; x++) {
      const edge = x < 14 || y < 14 || x >= width - 14 || y >= height - 14;
      const t = y / height;
      const [r, g, b] = edge ? [232, 232, 236] : [Math.round(70 + 60 * t), Math.round(60 + 30 * t), Math.round(120 + 80 * (1 - t))];
      raw[rowStart + 1 + x * 3] = r;
      raw[rowStart + 2 + x * 3] = g;
      raw[rowStart + 3 + x * 3] = b;
    }
  }
  const chunk = (type: string, data: Buffer) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body) >>> 0);
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
  return `data:image/png;base64,${png.toString("base64")}`;
}

const PHOTO = fixturePng(250, 350);

/** A made-up public graded card with a public value. */
function publicCard(overrides: Partial<Parameters<typeof cardShareImage>[0]> = {}) {
  return cardShareImage({
    found: true,
    isPublic: true,
    pricePublic: true,
    player: "Sample Player",
    year: 2023,
    yearLabel: "2023-24",
    setBrand: "Prizm",
    grade: "10",
    grader: "PSA",
    conditionType: "graded",
    parallel: "Silver",
    imageUrl: PHOTO,
    valueAmount: "$118.00",
    salesCount: 6,
    ownerHandle: "ada_cards",
    ...overrides,
  });
}

const SALES: StorySale[] = [
  { price: 110, soldAt: "2026-10-30T00:00:00Z", source: "eBay" },
  { price: 125, soldAt: "2026-11-12T00:00:00Z", source: "eBay" },
  { price: 99, soldAt: "2026-09-02T00:00:00Z", source: "eBay" },
];

function pngSize(bytes: Buffer) {
  assert.equal(bytes.subarray(1, 4).toString("ascii"), "PNG");
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

/** CARD_STORY_OUT=dir writes the fixture images, for the PR screenshots. */
function keep(name: string, bytes: Buffer) {
  const dir = process.env.CARD_STORY_OUT;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, name), bytes);
}

/** The words the Story draws, read off the same tree the PNG is painted from. */
function words(model: ReturnType<typeof publicCard>): string {
  return renderToStaticMarkup(<>{shareNode(model, STORY)}</>).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
}

describe("latestSold: the latest sale in the card's own Recent sales", () => {
  it("picks the newest dated sale and says when", () => {
    assert.deepEqual(latestSold(SALES, NOW), { sold: "$125.00", soldOn: "Sold Nov 12" });
  });

  it("adds the year when the sale was in another year", () => {
    assert.deepEqual(latestSold([{ price: 1250.5, soldAt: "2025-12-30T00:00:00Z" }], NOW), { sold: "$1,250.50", soldOn: "Sold Dec 30, 2025" });
  });

  it("never counts a sale someone typed in themselves, or a bad amount", () => {
    const typed: StorySale[] = [
      { price: 9000, soldAt: "2026-11-28T00:00:00Z", source: "self" },
      { price: 9000, soldAt: "2026-11-28T00:00:00Z", source: "Owner" },
      { price: 9000, soldAt: "2026-11-28T00:00:00Z", source: "reported" },
      { price: Number.NaN, soldAt: "2026-11-28T00:00:00Z" },
      { price: 0, soldAt: "2026-11-28T00:00:00Z" },
    ];
    assert.equal(latestSold(typed, NOW), null);
    assert.deepEqual(latestSold([...typed, ...SALES], NOW), { sold: "$125.00", soldOn: "Sold Nov 12" });
  });

  it("with no dates, takes the first listed and prints no date", () => {
    assert.deepEqual(latestSold([{ price: 40 }, { price: 55 }], NOW), { sold: "$40.00", soldOn: "" });
  });

  it("is null with no sales", () => {
    assert.equal(latestSold([], NOW), null);
    assert.equal(latestSold(null, NOW), null);
  });
});

describe("card Story model", () => {
  it("a public card carries its latest sold price", () => {
    const model = cardStoryImage(publicCard(), SALES, NOW);
    assert.deepEqual(model.cardStory, { sold: "$125.00", soldOn: "Sold Nov 12" });
    assert.equal(model.player, "Sample Player");
  });

  it("a private card never shows a price: no Story extras, no name, no photo", () => {
    const hidden = cardStoryImage(publicCard({ isPublic: false }), SALES, NOW);
    assert.equal(hidden.cardStory, undefined);
    assert.equal(isGenericCardImage(hidden), true);
    assert.equal(hidden.valueLabel, "");
    assert.equal(hidden.showValue, false);
    assert.equal(JSON.stringify(hidden).includes("125"), false);
    assert.equal(JSON.stringify(hidden).includes("118"), false);
    assert.equal(JSON.stringify(hidden).includes("Sample Player"), false);
    assert.equal(hidden.slabs.length, 0);
  });

  it("an unknown or deleted card gets nothing either", () => {
    assert.equal(cardStoryImage(cardShareImage({ found: false }), SALES, NOW).cardStory, undefined);
  });

  it("a public card whose value is hidden gets the Story without a price", () => {
    const model = cardStoryImage(publicCard({ pricePublic: false }), SALES, NOW);
    assert.deepEqual(model.cardStory, { sold: "", soldOn: "" });
    assert.equal(JSON.stringify(model).includes("125"), false);
  });

  it("a public card with no sales gets the Story without a price", () => {
    assert.deepEqual(cardStoryImage(publicCard(), [], NOW).cardStory, { sold: "", soldOn: "" });
  });
});

describe("card Story drawing", () => {
  it("draws the player, the set, the latest sold price and slabhold.app", () => {
    const text = words(cardStoryImage(publicCard(), SALES, NOW));
    assert.match(text, /Sample Player/);
    assert.match(text, /2023-24 PRIZM/);
    assert.match(text, /SILVER/);
    assert.match(text, /LATEST SOLD · RECENT SALES/);
    assert.match(text, /\$125\.00/);
    assert.match(text, /Sold Nov 12/);
    assert.match(text, /@ada_cards/);
    assert.match(text, /slabhold\.app/);
  });

  it("draws no dollar amount at all when there is no price to show", () => {
    for (const model of [cardStoryImage(publicCard({ pricePublic: false }), SALES, NOW), cardStoryImage(publicCard(), [], NOW)]) {
      const text = words(model);
      assert.doesNotMatch(text, /\$/);
      assert.doesNotMatch(text, /LATEST SOLD/);
      assert.match(text, /Sample Player/);
      assert.match(text, /slabhold\.app/);
    }
  });

  it("stays dark and purple, never teal, and keeps out of the Story's top and bottom", () => {
    const html = renderToStaticMarkup(<>{shareNode(cardStoryImage(publicCard(), SALES, NOW), STORY)}</>);
    assert.doesNotMatch(html, /teal|cyan|#14b8a6|#0d9488|#2dd4bf|#06b6d4/i);
    assert.match(html, /background-color:#09090b/i);
    assert.match(html, new RegExp(`top:${STORY_SAFE}px`));
    assert.match(html, new RegExp(`height:${STORY.height - STORY_SAFE * 2}px`));
  });

  it("never uses the words we don't say", () => {
    const source = readFileSync(join(process.cwd(), "components/og-share.tsx"), "utf8");
    const story = source.slice(source.indexOf("function CardStory("), source.indexOf("// Profiles"));
    const copy = [...story.matchAll(/>\s*([A-Z][A-Za-z ·.]+)\s*</g)].map((m) => m[1]).join(" ");
    assert.match(copy, /LATEST SOLD · RECENT SALES/);
    assert.doesNotMatch(copy, /\b(best|free|AI|number one|flip|mail)\b/i);
  });
});

describe("card Story image route", () => {
  it("returns a saved 1080×1920 PNG for a public card", { timeout: 60_000 }, async () => {
    const response = await cardStoryResponse(CARD_ID, async () => cardStoryImage(publicCard(), SALES, NOW));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("Content-Type"), "image/png");
    assert.match(response.headers.get("Content-Disposition") ?? "", /attachment; filename="slabhold-card-story\.png"/);
    const bytes = Buffer.from(await response.arrayBuffer());
    assert.deepEqual(pngSize(bytes), { width: 1080, height: 1920 });
    keep("card-story.png", bytes);
  });

  it("returns a 1080×1920 PNG for a raw card with no sales", { timeout: 60_000 }, async () => {
    const raw = publicCard({ grade: "", grader: "", conditionType: "raw", valueAmount: "", pricePublic: false });
    const response = await cardStoryResponse(CARD_ID, async () => cardStoryImage(raw, [], NOW));
    assert.equal(response.status, 200);
    const bytes = Buffer.from(await response.arrayBuffer());
    assert.deepEqual(pngSize(bytes), { width: 1080, height: 1920 });
    keep("card-story-no-price.png", bytes);
  });

  it("is a 404, never a picture, for a private, deleted or unknown card", async () => {
    for (const model of [
      cardStoryImage(publicCard({ isPublic: false }), SALES, NOW),
      cardStoryImage(cardShareImage({ found: false }), SALES, NOW),
      // Even if a loader forgot the Story step, the plain card model is refused.
      publicCard(),
    ]) {
      const response = await cardStoryResponse(CARD_ID, async () => model);
      assert.equal(response.status, 404);
      assert.equal(response.headers.get("Cache-Control"), "private, no-store");
      assert.equal(await response.text(), "Not found");
    }
  });

  it("the route reads the card through the public loader and nothing else", () => {
    const route = readFileSync(join(process.cwd(), "app/api/share-image/card/[id]/story/route.tsx"), "utf8");
    assert.match(route, /cardStoryResponse\(id, loadCardStoryImage\)/);
    const loader = readFileSync(join(process.cwd(), "lib/social/link-preview-load.ts"), "utf8");
    const story = loader.slice(loader.indexOf("export const loadCardStoryImage"), loader.indexOf("const loadCardShare = cache("));
    assert.match(story, /cardStoryImage\(model, recent\)/);
    // The private-card fallback never loads a price for a card that isn't public.
    const share = loader.slice(loader.indexOf("const loadCardShare = cache("));
    assert.ok(share.indexOf("if (!row.is_public) return none;") < share.indexOf("await publicPrice(id, { ...row, id })"));
  });
});
