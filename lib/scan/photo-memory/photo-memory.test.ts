import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { grayOf, HASH_MATCH_MAX_DISTANCE } from "../photo-hash";
import { scanFeedbackFrom } from "../picture";
import { respondFeedback, respondIdentify, type IdentifyRouteDeps } from "../picture-respond";
import { feedbackFor } from "../picture-step";
import { COLOR_VETO, MATCH_MIN_INLIERS, THUMB_LONG_SIDE } from "./constants";
import { evaluatePhotoMemory, formatPhotoMemoryReport } from "./eval";
import { extractCard, type CardCrop } from "./card";
import { buildPhotoRecord, fastCorners, packPhotoRecord, unpackPhotoRecord, type PhotoRecord } from "./features";
import { comparePhotos, ratioMatches, recoverSimilarity } from "./align";
import { clearPhotoMemoryCache, notePhotoMemory } from "./session";
import { feedbackRow, insertScanFeedback, matchPhotoMemoryRows, shouldRetryWithoutPhotoMemory } from "./store";
import { embedPhotoMemory, jpegPayload, jpegWithoutPhotoMemory, photoMemoryWireFrom, readPhotoMemory, wireFromRecord } from "./wire";

/**
 * Aligned photo memory, on drawings made here. No real photos, no network, no database.
 * A rotated, scaled, shifted copy of one drawing must match. A different drawing must not.
 * A recolored copy lines up and is then refused: color only vetoes.
 */

const WIDTH = 160;
const HEIGHT = 200;

function paint(width: number, height: number, fill: (x: number, y: number) => [number, number, number]): Uint8Array {
  const rgb = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const [r, g, b] = fill(x, y);
      const at = (y * width + x) * 3;
      rgb[at] = r;
      rgb[at + 1] = g;
      rgb[at + 2] = b;
    }
  }
  return rgb;
}

function rect(rgb: Uint8Array, width: number, x: number, y: number, w: number, h: number, color: [number, number, number]): void {
  const x1 = Math.min(width, x + w);
  const height = rgb.length / 3 / width;
  const y1 = Math.min(height, y + h);
  for (let yy = Math.max(0, y); yy < y1; yy += 1) {
    for (let xx = Math.max(0, x); xx < x1; xx += 1) {
      const at = (yy * width + xx) * 3;
      rgb[at] = color[0];
      rgb[at + 1] = color[1];
      rgb[at + 2] = color[2];
    }
  }
}

/** A card-like face: a border and blocks that are not a repeated grid, so corners stay distinct. */
function drawCard(): Uint8Array {
  const rgb = paint(WIDTH, HEIGHT, () => [16, 16, 16]);
  rect(rgb, WIDTH, 12, 14, WIDTH - 24, HEIGHT - 28, [214, 214, 214]);
  const blocks: [number, number, number, number, number][] = [
    [22, 26, 46, 22, 28],
    [78, 24, 18, 54, 36],
    [110, 30, 34, 16, 48],
    [24, 62, 28, 40, 22],
    [60, 70, 52, 14, 58],
    [124, 64, 20, 36, 32],
    [20, 112, 36, 18, 44],
    [68, 100, 22, 48, 26],
    [100, 108, 44, 20, 40],
    [28, 148, 70, 12, 34],
    [112, 146, 16, 32, 52],
    [36, 170, 24, 16, 30],
    [80, 166, 48, 18, 46],
  ];
  for (const [x, y, w, h, value] of blocks) rect(rgb, WIDTH, x, y, w, h, [value, value, value]);
  for (let i = 0; i < 36; i += 1) rect(rgb, WIDTH, 40 + i, 78 + Math.floor(i / 2), 2, 2, [12, 12, 12]);
  return rgb;
}

/** Another face. Same canvas, none of the same blocks. */
function drawOther(): Uint8Array {
  const rgb = paint(WIDTH, HEIGHT, () => [40, 40, 40]);
  rect(rgb, WIDTH, 18, 18, WIDTH - 36, HEIGHT - 36, [180, 180, 180]);
  rect(rgb, WIDTH, 30, 40, 100, 8, [20, 20, 20]);
  rect(rgb, WIDTH, 30, 60, 8, 90, [20, 20, 20]);
  rect(rgb, WIDTH, 50, 120, 80, 8, [20, 20, 20]);
  rect(rgb, WIDTH, 90, 70, 40, 40, [70, 70, 70]);
  rect(rgb, WIDTH, 40, 150, 20, 20, [90, 90, 90]);
  return rgb;
}

/**
 * The same gray (so the corners stay put) with a different chroma. A luminance-preserving
 * recolor is what a parallel looks like to the veto: the drawing lines up, the color does not.
 */
function colorize(rgb: Uint8Array): Uint8Array {
  const out = new Uint8Array(rgb.length);
  const dr = 40;
  const dg = -20;
  const db = -2;
  for (let i = 0; i < rgb.length; i += 3) {
    const gray = Math.round(0.299 * rgb[i] + 0.587 * rgb[i + 1] + 0.114 * rgb[i + 2]);
    out[i] = Math.max(0, Math.min(255, gray + dr));
    out[i + 1] = Math.max(0, Math.min(255, gray + dg));
    out[i + 2] = Math.max(0, Math.min(255, gray + db));
  }
  return out;
}

/** Rotate, scale, and shift around the center. Out-of-frame pixels stay the background. */
function warp(rgb: Uint8Array, angle: number, scale: number, tx: number, ty: number): Uint8Array {
  const out = new Uint8Array(rgb.length);
  const background = [rgb[0], rgb[1], rgb[2]];
  for (let i = 0; i < out.length; i += 3) {
    out[i] = background[0];
    out[i + 1] = background[1];
    out[i + 2] = background[2];
  }
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const inv = 1 / scale;
  const cx = WIDTH / 2;
  const cy = HEIGHT / 2;
  for (let y = 0; y < HEIGHT; y += 1) {
    for (let x = 0; x < WIDTH; x += 1) {
      const dx = x - cx - tx;
      const dy = y - cy - ty;
      const sx = cx + (cos * dx + sin * dy) * inv;
      const sy = cy + (-sin * dx + cos * dy) * inv;
      if (sx < 0 || sy < 0 || sx > WIDTH - 1 || sy > HEIGHT - 1) continue;
      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      const x1 = Math.min(x0 + 1, WIDTH - 1);
      const y1 = Math.min(y0 + 1, HEIGHT - 1);
      const fx = sx - x0;
      const fy = sy - y0;
      const at = (y * WIDTH + x) * 3;
      for (let channel = 0; channel < 3; channel += 1) {
        const i00 = rgb[(y0 * WIDTH + x0) * 3 + channel];
        const i10 = rgb[(y0 * WIDTH + x1) * 3 + channel];
        const i01 = rgb[(y1 * WIDTH + x0) * 3 + channel];
        const i11 = rgb[(y1 * WIDTH + x1) * 3 + channel];
        const value = (i00 * (1 - fx) + i10 * fx) * (1 - fy) + (i01 * (1 - fx) + i11 * fx) * fy;
        out[at + channel] = Math.round(value);
      }
    }
  }
  return out;
}

/** The FAST-9 rule, written out again so a quicker reject cannot drop a real corner. */
function fullFast9(rgb: Uint8Array, width: number, height: number): string[] {
  const circleX = [0, 1, 2, 3, 3, 3, 2, 1, 0, -1, -2, -3, -3, -3, -2, -1];
  const circleY = [-3, -3, -2, -1, 0, 1, 2, 3, 3, 3, 2, 1, 0, -1, -2, -3];
  const gray = new Uint8Array(width * height);
  for (let i = 0; i < gray.length; i += 1) {
    const at = i * 3;
    gray[i] = Math.max(0, Math.min(255, Math.round(grayOf(rgb[at], rgb[at + 1], rgb[at + 2]))));
  }
  const hasRun = (ring: number[], center: number, threshold: number) => {
    for (const sign of [1, -1]) {
      let run = 0;
      for (let i = 0; i < 16 + 9 - 1; i += 1) {
        if ((ring[i & 15] - center) * sign > threshold) {
          run += 1;
          if (run >= 9) return true;
        } else {
          run = 0;
          if (i >= 15) break;
        }
      }
    }
    return false;
  };
  const scores = new Uint16Array(width * height);
  const ring = new Array<number>(16);
  for (let y = 3; y < height - 3; y += 1) {
    for (let x = 3; x < width - 3; x += 1) {
      const center = gray[y * width + x];
      for (let i = 0; i < 16; i += 1) ring[i] = gray[(y + circleY[i]) * width + (x + circleX[i])];
      if (!hasRun(ring, center, 20)) continue;
      let low = 20;
      let high = 255;
      let best = 20;
      while (low <= high) {
        const mid = (low + high) >> 1;
        if (hasRun(ring, center, mid)) {
          best = mid;
          low = mid + 1;
        } else high = mid - 1;
      }
      scores[y * width + x] = best;
    }
  }
  const kept: { x: number; y: number; score: number }[] = [];
  for (let y = 3; y < height - 3; y += 1) {
    for (let x = 3; x < width - 3; x += 1) {
      const score = scores[y * width + x];
      if (score === 0) continue;
      let best = true;
      for (let dy = -1; dy <= 1 && best; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          if (dx === 0 && dy === 0) continue;
          const other = scores[(y + dy) * width + (x + dx)];
          if (other > score || (other === score && (dy < 0 || (dy === 0 && dx < 0)))) best = false;
        }
      }
      if (best) kept.push({ x, y, score });
    }
  }
  const cells = 4;
  const buckets: { x: number; y: number; score: number }[][] = Array.from({ length: cells * cells }, () => []);
  for (const corner of kept) {
    const cx = Math.min(cells - 1, Math.floor((corner.x * cells) / width));
    const cy = Math.min(cells - 1, Math.floor((corner.y * cells) / height));
    buckets[cy * cells + cx].push(corner);
  }
  const byScore = (left: { x: number; y: number; score: number }, right: { x: number; y: number; score: number }) =>
    right.score - left.score || left.y - right.y || left.x - right.x;
  for (const bucket of buckets) bucket.sort(byScore);
  const picked: { x: number; y: number; score: number }[] = [];
  for (const bucket of buckets) picked.push(...bucket.slice(0, Math.ceil(200 / (cells * cells))));
  picked.sort(byScore);
  return picked.slice(0, 200).map((corner) => `${corner.x},${corner.y},${corner.score}`).sort();
}

function mustRecord(rgb: Uint8Array): PhotoRecord {
  const record = buildPhotoRecord(WIDTH, HEIGHT, rgb);
  assert.ok(record, "the drawing produced no photo record");
  return record;
}

const CARD = drawCard();
const CARD_RECORD = () => mustRecord(CARD);

describe("FAST corners", () => {
  it("finds the four corners of a bright square and nothing on a blank image", () => {
    const blank = paint(WIDTH, HEIGHT, () => [0, 0, 0]);
    assert.deepEqual(fastCorners(blank, WIDTH, HEIGHT), []);
    const square = paint(WIDTH, HEIGHT, () => [0, 0, 0]);
    rect(square, WIDTH, 40, 50, 70, 80, [255, 255, 255]);
    const corners = fastCorners(square, WIDTH, HEIGHT);
    const near = (x: number, y: number) => corners.some((corner) => Math.abs(corner.x - x) <= 4 && Math.abs(corner.y - y) <= 4);
    assert.equal(near(40, 50), true, "top left");
    assert.equal(near(109, 50), true, "top right");
    assert.equal(near(40, 129), true, "bottom left");
    assert.equal(near(109, 129), true, "bottom right");
  });

  it("matches a full FAST-9 scan on a drawn card", () => {
    const rgb = paint(WIDTH, HEIGHT, () => [24, 26, 30]);
    rect(rgb, WIDTH, 28, 24, 104, 150, [236, 236, 236]);
    rect(rgb, WIDTH, 40, 40, 36, 48, [40, 70, 160]);
    rect(rgb, WIDTH, 84, 96, 28, 40, [180, 40, 40]);
    const found = fastCorners(rgb, WIDTH, HEIGHT).map((corner) => `${corner.x},${corner.y},${corner.score}`);
    assert.deepEqual(found.slice().sort(), fullFast9(rgb, WIDTH, HEIGHT));
  });
});

describe("descriptor packing", () => {
  it("packs and unpacks to the same bytes", () => {
    const record = CARD_RECORD();
    const packed = packPhotoRecord(record);
    const again = unpackPhotoRecord(packed, record.color);
    assert.ok(again);
    assert.deepEqual(packPhotoRecord(again), packed);
    assert.deepEqual(again.color, record.color);
    assert.deepEqual(again.xs, record.xs);
    assert.deepEqual(again.ys, record.ys);
    assert.equal(again.descriptors.length, record.descriptors.length);
    assert.deepEqual(again.descriptors, record.descriptors);
  });
});

describe("the ratio test", () => {
  it("keeps a clear nearest corner and drops an ambiguous one", () => {
    const base = CARD_RECORD();
    const train = unpackPhotoRecord(packPhotoRecord(base), base.color);
    assert.ok(train);
    const clear = ratioMatches(base, train);
    assert.ok(clear.length >= MATCH_MIN_INLIERS, `identical drawings matched ${clear.length} corners`);

    const ambiguous = unpackPhotoRecord(packPhotoRecord(base), base.color);
    assert.ok(ambiguous);
    // A second copy of every descriptor, one bit flipped and one far, is not what we test here.
    // Two equally good train corners: copy the descriptors so each query has two distance-0 hits.
    const doubled = unpackPhotoRecord(packPhotoRecord(base), base.color);
    assert.ok(doubled);
    const count = doubled.xs.length;
    const descriptors = new Uint8Array(count * 2 * 32);
    descriptors.set(doubled.descriptors, 0);
    descriptors.set(doubled.descriptors, count * 32);
    doubled.xs = [...doubled.xs, ...doubled.xs];
    doubled.ys = [...doubled.ys, ...doubled.ys];
    doubled.angles = [...doubled.angles, ...doubled.angles];
    doubled.descriptors = descriptors;
    assert.equal(ratioMatches(base, doubled).length, 0);
  });
});

describe("RANSAC", () => {
  it("recovers a known rotation, scale, and shift and ignores outliers", () => {
    const angle = (15 * Math.PI) / 180;
    const scale = 1.2;
    const tx = 8;
    const ty = -5;
    const scos = scale * Math.cos(angle);
    const ssin = scale * Math.sin(angle);
    const pairs = [];
    for (let i = 0; i < 36; i += 1) {
      const qx = 20 + (i % 6) * 22;
      const qy = 18 + Math.floor(i / 6) * 24;
      pairs.push({ qx, qy, cx: scos * qx - ssin * qy + tx, cy: ssin * qx + scos * qy + ty });
    }
    for (let i = 0; i < 14; i += 1) pairs.push({ qx: 30 + i * 9, qy: 40 + (i % 5) * 17, cx: 10 + i * 3, cy: 180 - i * 4 });
    const fit = recoverSimilarity(pairs);
    assert.ok(fit);
    assert.ok(Math.abs(fit.scale - scale) < 0.02, `scale ${fit.scale}`);
    assert.ok(Math.abs(fit.angle - angle) < 0.02, `angle ${fit.angle}`);
    assert.ok(Math.abs(fit.tx - tx) < 0.5, `tx ${fit.tx}`);
    assert.ok(Math.abs(fit.ty - ty) < 0.5, `ty ${fit.ty}`);
    assert.ok(fit.inliers >= 36);
  });
});

function keyboard(): Uint8Array {
  const rgb = paint(WIDTH, HEIGHT, () => [168, 168, 168]);
  for (let row = 0; row < 12; row += 1) {
    for (let col = 0; col < 8; col += 1) rect(rgb, WIDTH, 6 + col * 19 + (row % 2) * 4, 8 + row * 16, 14, 10, [90, 92, 96]);
  }
  return rgb;
}

/** A small card face pasted onto the shared keyboard. Two faces, one background. */
function cardOnDesk(kind: "gold" | "green", x: number, y: number): Uint8Array {
  const rgb = keyboard();
  const face: [number, number, number] = kind === "gold" ? [210, 170, 40] : [40, 90, 70];
  const blocks: [number, number, number, number][] =
    kind === "gold"
      ? [
          [8, 12, 28, 16],
          [44, 18, 18, 36],
          [14, 48, 52, 12],
          [22, 78, 26, 28],
        ]
      : [
          [10, 14, 18, 48],
          [40, 10, 34, 16],
          [16, 70, 58, 12],
          [50, 90, 22, 22],
        ];
  for (let yy = 0; yy < 120; yy += 1) {
    for (let xx = 0; xx < 84; xx += 1) {
      const at = ((y + yy) * WIDTH + (x + xx)) * 3;
      if (at < 0 || at + 2 >= rgb.length) continue;
      rgb[at] = face[0];
      rgb[at + 1] = face[1];
      rgb[at + 2] = face[2];
    }
  }
  for (const [bx, by, bw, bh] of blocks) rect(rgb, WIDTH, x + bx, y + by, bw, bh, [24, 24, 24]);
  return rgb;
}

describe("a shared background", () => {
  it("does not match two different cards sitting on the same keyboard", () => {
    const gold = buildPhotoRecord(WIDTH, HEIGHT, cardOnDesk("gold", 36, 32));
    const green = buildPhotoRecord(WIDTH, HEIGHT, cardOnDesk("green", 40, 36));
    assert.ok(gold, "the gold card was not found");
    assert.ok(green, "the green card was not found");
    const score = comparePhotos(gold, green);
    assert.equal(score.match, false, `inliers ${score.inliers} color ${score.color}`);
  });
});

/** The drawn card, shrunk into a slab case on the keyboard. */
function cardInSlab(source: Uint8Array, tilt: number): Uint8Array {
  const rgb = keyboard();
  rect(rgb, WIDTH, 36, 18, 90, 160, [228, 230, 234]);
  rect(rgb, WIDTH, 36, 18, 90, 16, [250, 250, 252]);
  const faceW = 72;
  const faceH = 100;
  for (let y = 0; y < faceH; y += 1) {
    for (let x = 0; x < faceW; x += 1) {
      const from = ((y + 20) * WIDTH + (x + 18)) * 3;
      const to = ((y + 42) * WIDTH + (x + 46)) * 3;
      rgb[to] = source[from];
      rgb[to + 1] = source[from + 1];
      rgb[to + 2] = source[from + 2];
    }
  }
  return tilt === 0 ? rgb : warp(rgb, tilt, 1, 0, 0);
}

function dimPhoto(rgb: Uint8Array): Uint8Array {
  const out = new Uint8Array(rgb.length);
  for (let i = 0; i < rgb.length; i += 1) out[i] = Math.round(rgb[i] * 0.4 + 5);
  return out;
}

/** The drawn card on the keyboard, with a hand over its top-left corner. */
function cardOnKeyboard(source: Uint8Array, hand: boolean): Uint8Array {
  const rgb = keyboard();
  const faceW = 84;
  const faceH = 118;
  for (let y = 0; y < faceH; y += 1) {
    for (let x = 0; x < faceW; x += 1) {
      const from = ((y + 16) * WIDTH + (x + 16)) * 3;
      const to = ((y + 40) * WIDTH + (x + 38)) * 3;
      rgb[to] = source[from];
      rgb[to + 1] = source[from + 1];
      rgb[to + 2] = source[from + 2];
    }
  }
  if (hand) rect(rgb, WIDTH, 20, 22, 36, 40, [214, 156, 122]);
  return rgb;
}

describe("a card in a real photo", () => {
  it("matches the same card in a slab on a keyboard, and not a different card in one", () => {
    const straight = mustRecord(cardInSlab(CARD, 0));
    const tilted = mustRecord(cardInSlab(CARD, (6 * Math.PI) / 180));
    const same = comparePhotos(straight, tilted);
    assert.equal(same.match, true, `slab inliers ${same.inliers} color ${same.color}`);
    assert.ok(same.inliers >= MATCH_MIN_INLIERS);
    assert.ok(same.color !== null && same.color <= COLOR_VETO);

    const other = mustRecord(cardInSlab(colorize(drawOther()), 0));
    const different = comparePhotos(straight, other);
    assert.equal(different.match, false, `different slab inliers ${different.inliers} color ${different.color}`);
  });

  it("matches a dim photo of the same card", () => {
    const score = comparePhotos(mustRecord(CARD), mustRecord(dimPhoto(CARD)));
    assert.equal(score.match, true, `dim inliers ${score.inliers} color ${score.color}`);
    assert.ok(score.color !== null && score.color <= COLOR_VETO);
  });

  it("matches when a hand covers one corner", () => {
    const bare = mustRecord(cardOnKeyboard(CARD, false));
    const held = mustRecord(cardOnKeyboard(CARD, true));
    const score = comparePhotos(bare, held);
    assert.equal(score.match, true, `hand inliers ${score.inliers} color ${score.color}`);
    assert.ok(score.color !== null && score.color <= COLOR_VETO);
  });
});

const CARD_ASPECT = 3.5 / 2.5;
const SLAB_ASPECT = 5.3 / 3;

/** A card-shaped face: white border, blue field, red center. 2.5 by 3.5. */
function placeCard(rgb: Uint8Array, x: number, y: number, w: number, h: number): void {
  rect(rgb, WIDTH, x, y, w, h, [244, 244, 244]);
  rect(rgb, WIDTH, x + 6, y + 6, w - 12, h - 12, [36, 78, 168]);
  rect(rgb, WIDTH, x + Math.round(w / 2) - 6, y + Math.round(h / 2) - 6, 12, 12, [220, 24, 28]);
}

function stripes(): Uint8Array {
  return paint(WIDTH, HEIGHT, (_x, y) => (Math.floor(y / 7) % 2 === 0 ? [48, 50, 54] : [168, 170, 174]));
}

function multiplyTint(rgb: Uint8Array, red: number, green: number, blue: number): Uint8Array {
  const out = new Uint8Array(rgb.length);
  for (let i = 0; i < rgb.length; i += 3) {
    out[i] = Math.min(255, Math.round(rgb[i] * red));
    out[i + 1] = Math.min(255, Math.round(rgb[i + 1] * green));
    out[i + 2] = Math.min(255, Math.round(rgb[i + 2] * blue));
  }
  return out;
}

/** A white hot spot on the card's edge, the way slab plastic glares. */
function glarePatch(rgb: Uint8Array, cx: number, cy: number, radius: number): Uint8Array {
  const out = new Uint8Array(rgb);
  for (let y = cy - radius; y <= cy + radius; y += 1) {
    for (let x = cx - radius; x <= cx + radius; x += 1) {
      if (x < 0 || y < 0 || x >= WIDTH || y >= HEIGHT) continue;
      const dist = (x - cx) ** 2 + (y - cy) ** 2;
      if (dist > radius * radius) continue;
      const mix = 1 - dist / (radius * radius);
      const at = (y * WIDTH + x) * 3;
      out[at] = Math.round(out[at] * (1 - mix) + 255 * mix);
      out[at + 1] = Math.round(out[at + 1] * (1 - mix) + 255 * mix);
      out[at + 2] = Math.round(out[at + 2] * (1 - mix) + 255 * mix);
    }
  }
  return out;
}

function cropCheck(name: string, rgb: Uint8Array, aspects: number[]): CardCrop {
  const crop = extractCard(rgb, WIDTH, HEIGHT);
  assert.ok(crop, `${name} found no card`);
  assert.ok(crop.height >= crop.width, `${name} came out ${crop.width}x${crop.height}, sideways`);
  const ratio = crop.height / crop.width;
  assert.ok(
    aspects.some((aspect) => Math.abs(ratio - aspect) < 0.2),
    `${name} aspect ${ratio.toFixed(2)} is not a card or a slab`,
  );
  // Thinner than about half a card (2.5:3.5 doubled on the short side).
  assert.ok(ratio < 2.8, `${name} is a thin strip, aspect ${ratio.toFixed(2)}`);
  let marker = 0;
  let markerX = 0;
  let markerY = 0;
  let stray = 0;
  for (let y = 0; y < crop.height; y += 1) {
    for (let x = 0; x < crop.width; x += 1) {
      const at = (y * crop.width + x) * 3;
      const red = crop.rgb[at];
      const green = crop.rgb[at + 1];
      const blue = crop.rgb[at + 2];
      const isMarker = red > 170 && green < 90 && blue < 90;
      const isCard = blue > red + 30 && blue > green + 20;
      const isBorder = red > 190 && green > 190 && blue > 190;
      const isPlastic = red > 180 && green > 190 && blue > 200 && blue >= red;
      if (isMarker) {
        marker += 1;
        markerX += x;
        markerY += y;
      } else if (!isCard && !isBorder && !isPlastic) stray += 1;
    }
  }
  const pixels = crop.width * crop.height;
  assert.ok(marker > 20, `${name} crop missed the card center`);
  const dx = Math.abs(markerX / marker - crop.width / 2) / crop.width;
  const dy = Math.abs(markerY / marker - crop.height / 2) / crop.height;
  assert.ok(dx < 0.08 && dy < 0.08, `${name} center is off by ${(dx * 100).toFixed(0)}% ${(dy * 100).toFixed(0)}%`);
  assert.ok(stray / pixels < 0.06, `${name} keeps ${(100 * stray / pixels).toFixed(0)}% background`);
  return crop;
}

describe("the card crop", () => {
  it("keeps the outer edge of a card, not an inner printed border", () => {
    const rgb = paint(WIDTH, HEIGHT, () => [210, 118, 46]);
    rect(rgb, WIDTH, 36, 24, 86, 132, [226, 124, 50]);
    rect(rgb, WIDTH, 48, 44, 62, 96, [250, 250, 250]);
    rect(rgb, WIDTH, 54, 52, 50, 80, [30, 70, 160]);
    rect(rgb, WIDTH, 72, 86, 14, 14, [220, 24, 28]);
    const crop = extractCard(rgb, WIDTH, HEIGHT);
    assert.ok(crop, "outer found no card");
    const ratio = crop.height / crop.width;
    assert.ok(Math.abs(ratio - CARD_ASPECT) < 0.2, `outer aspect ${ratio.toFixed(2)}`);
    let marker = 0;
    let markerY = 0;
    let edge = 0;
    let orange = 0;
    const band = Math.max(2, Math.round(Math.min(crop.width, crop.height) * 0.05));
    for (let y = 0; y < crop.height; y += 1) {
      for (let x = 0; x < crop.width; x += 1) {
        const at = (y * crop.width + x) * 3;
        const red = crop.rgb[at];
        const green = crop.rgb[at + 1];
        const blue = crop.rgb[at + 2];
        if (red > 170 && green < 90 && blue < 90) {
          marker += 1;
          markerY += y;
        }
        if (x < band || y < band || x >= crop.width - band || y >= crop.height - band) {
          edge += 1;
          if (red > 180 && green < 170 && blue < 110) orange += 1;
        }
      }
    }
    assert.ok(marker > 10, "outer crop missed the card");
    const dy = Math.abs(markerY / marker - crop.height / 2) / crop.height;
    assert.ok(dy < 0.1, `outer center is off by ${(dy * 100).toFixed(0)}%`);
    assert.ok(orange / edge > 0.4, `outer edge is ${(100 * orange / edge).toFixed(0)}% of the border`);
  });

  it("crops a card on a striped keyboard to the card", () => {
    const rgb = stripes();
    placeCard(rgb, 46, 48, 70, 98);
    cropCheck("stripes", rgb, [CARD_ASPECT]);
  });

  it("crops a card when a hand covers part of one side", () => {
    const rgb = paint(WIDTH, HEIGHT, () => [150, 152, 156]);
    placeCard(rgb, 40, 46, 70, 98);
    // The hand sits mostly off the card and covers the right border.
    rect(rgb, WIDTH, 104, 70, 44, 50, [214, 156, 122]);
    cropCheck("hand", rgb, [CARD_ASPECT]);
  });

  it("crops the card inside a slab, not the label", () => {
    // A blank label is about the shape of a card and has harder edges than the case.
    const rgb = paint(WIDTH, HEIGHT, () => [120, 122, 126]);
    rect(rgb, WIDTH, 40, 16, 74, 168, [198, 202, 208]);
    rect(rgb, WIDTH, 42, 18, 70, 98, [248, 228, 176]);
    placeCard(rgb, 52, 120, 50, 70);
    const crop = cropCheck("label", rgb, [CARD_ASPECT]);
    let label = 0;
    for (let i = 0; i < crop.rgb.length; i += 3) {
      const red = crop.rgb[i];
      const green = crop.rgb[i + 1];
      const blue = crop.rgb[i + 2];
      if (red > 220 && green > 200 && blue < 210 && red > blue + 25) label += 1;
    }
    assert.ok(label / (crop.width * crop.height) < 0.12, `label fills ${((100 * label) / (crop.width * crop.height)).toFixed(0)}% of the crop`);
  });

  it("straightens a card that is tilted 33 degrees", () => {
    const rgb = paint(WIDTH, HEIGHT, () => [96, 98, 102]);
    for (let row = 0; row < 12; row += 1) {
      for (let col = 0; col < 9; col += 1) rect(rgb, WIDTH, 2 + col * 18, 4 + row * 16, 12, 9, [42, 44, 48]);
    }
    placeCard(rgb, 50, 48, 58, 82);
    const tilt = (33 * Math.PI) / 180;
    const crop = cropCheck("tilt", warp(rgb, tilt, 1, 0, 0), [CARD_ASPECT]);
    const found = (((crop.angle * 180) / Math.PI) % 90 + 90) % 90;
    const error = Math.min(Math.abs(found - 33), 90 - Math.abs(found - 33));
    assert.ok(error < 4, `tilt is off by ${error.toFixed(1)} degrees`);
  });

  it("crops a slab tilted 12 degrees to the card or the case", () => {
    const rgb = paint(WIDTH, HEIGHT, (_x, y) => (Math.floor(y / 7) % 2 === 0 ? [70, 72, 76] : [150, 152, 156]));
    rect(rgb, WIDTH, 50, 36, 60, 106, [206, 214, 222]);
    rect(rgb, WIDTH, 50, 36, 60, 18, [250, 246, 232]);
    placeCard(rgb, 56, 58, 48, 72);
    cropCheck("slab", warp(rgb, (12 * Math.PI) / 180, 1, 0, 0), [CARD_ASPECT, SLAB_ASPECT]);
  });

  it("turns a sideways card upright and still matches the upright photo", () => {
    const desk = paint(WIDTH, HEIGHT, () => [130, 132, 136]);
    placeCard(desk, 30, 64, 98, 70);
    const crop = cropCheck("sideways", desk, [CARD_ASPECT]);
    assert.equal(crop.height, THUMB_LONG_SIDE);

    const upright = paint(WIDTH, HEIGHT, () => [130, 132, 136]);
    const turned = paint(WIDTH, HEIGHT, () => [130, 132, 136]);
    const faceW = 88;
    const faceH = 122;
    for (let y = 0; y < faceH; y += 1) {
      for (let x = 0; x < faceW; x += 1) {
        const from = ((y + 18) * WIDTH + (x + 16)) * 3;
        const up = ((y + 40) * WIDTH + (x + 36)) * 3;
        upright[up] = CARD[from];
        upright[up + 1] = CARD[from + 1];
        upright[up + 2] = CARD[from + 2];
        const side = ((x + 40) * WIDTH + (30 + (faceH - 1 - y))) * 3;
        turned[side] = CARD[from];
        turned[side + 1] = CARD[from + 1];
        turned[side + 2] = CARD[from + 2];
      }
    }
    const score = comparePhotos(mustRecord(upright), mustRecord(turned));
    assert.equal(score.match, true, `sideways inliers ${score.inliers} color ${score.color}`);
  });
});

describe("cards that look alike", () => {
  it("does not line a different card up past the match line when the colors are close", () => {
    const paintFace = (kind: "one" | "other", x: number, y: number) => {
      const rgb = keyboard();
      const face: [number, number, number] = kind === "one" ? [196, 150, 72] : [188, 142, 78];
      for (let yy = 0; yy < 110; yy += 1) {
        for (let xx = 0; xx < 78; xx += 1) {
          const at = ((y + yy) * WIDTH + (x + xx)) * 3;
          rgb[at] = face[0];
          rgb[at + 1] = face[1];
          rgb[at + 2] = face[2];
        }
      }
      const blocks: [number, number, number, number][] =
        kind === "one"
          ? [
              [8, 10, 24, 18],
              [40, 16, 20, 36],
              [12, 48, 50, 14],
              [18, 74, 28, 24],
            ]
          : [
              [10, 8, 16, 40],
              [36, 12, 30, 16],
              [14, 60, 48, 12],
              [44, 78, 22, 20],
            ];
      for (const [bx, by, bw, bh] of blocks) rect(rgb, WIDTH, x + bx, y + by, bw, bh, [28, 24, 20]);
      return rgb;
    };
    const left = mustRecord(paintFace("one", 40, 36));
    const right = mustRecord(paintFace("one", 48, 44));
    const same = comparePhotos(left, right);
    assert.equal(same.match, true, `same look-alike inliers ${same.inliers} color ${same.color}`);
    const different = comparePhotos(left, mustRecord(paintFace("other", 42, 40)));
    assert.ok(different.inliers < MATCH_MIN_INLIERS, `different card lined up with ${different.inliers} points`);
    assert.equal(different.match, false, `different card matched on color ${different.color}`);
  });
});

describe("color under a different light", () => {
  it("matches a warm or cool photo with glare, and not a different card in a similar tint", () => {
    const original = mustRecord(CARD);
    const warm = comparePhotos(original, mustRecord(glarePatch(multiplyTint(CARD, 1.28, 1, 0.72), 28, 36, 14)));
    assert.equal(warm.match, true, `warm inliers ${warm.inliers} color ${warm.color}`);
    assert.ok(warm.color !== null && warm.color <= COLOR_VETO, `warm color ${warm.color}`);

    const cool = comparePhotos(original, mustRecord(multiplyTint(CARD, 0.78, 1, 1.25)));
    assert.equal(cool.match, true, `cool inliers ${cool.inliers} color ${cool.color}`);
    assert.ok(cool.color !== null && cool.color <= COLOR_VETO, `cool color ${cool.color}`);

    const other = comparePhotos(original, mustRecord(multiplyTint(drawOther(), 1.28, 1, 0.72)));
    assert.equal(other.match, false, `different card inliers ${other.inliers} color ${other.color}`);
  });
});

describe("the decision", () => {
  it("matches a rotated, scaled, shifted copy, and not a different drawing or a recolor", () => {
    const original = mustRecord(CARD);
    const moved = mustRecord(warp(CARD, (10 * Math.PI) / 180, 1.12, 6, -4));
    const same = comparePhotos(original, moved);
    assert.equal(same.match, true, `inliers ${same.inliers} color ${same.color}`);
    assert.ok(same.inliers >= MATCH_MIN_INLIERS);
    assert.ok(same.color !== null && same.color <= COLOR_VETO);

    const other = comparePhotos(original, mustRecord(drawOther()));
    assert.equal(other.match, false, `different drawing inliers ${other.inliers}`);
    assert.ok(other.inliers < MATCH_MIN_INLIERS);

    const recolored = mustRecord(colorize(CARD));
    const veto = comparePhotos(original, recolored);
    assert.ok(veto.inliers >= MATCH_MIN_INLIERS, `recolor should still line up, inliers ${veto.inliers}`);
    assert.ok(veto.color !== null && veto.color > COLOR_VETO, `color ${veto.color}`);
    assert.equal(veto.match, false);
  });

  it("says nothing when two different cards both line up", () => {
    const record = mustRecord(CARD);
    const wire = wireFromRecord(record);
    const row = (player: string, parallel: string) => ({
      player_name: player,
      sport: "Basketball",
      year_label: "2019-20",
      set_brand: "Panini Prizm",
      card_number: "15",
      parallel,
      feature_version: 1,
      photo_features: wire.features,
      photo_color: wire.color,
    });
    assert.equal(matchPhotoMemoryRows(record, [row("Joel Embiid", "Silver"), row("Tyrese Maxey", "")]), null);
    const one = matchPhotoMemoryRows(record, [row("Joel Embiid", "Silver"), row("Joel Embiid", "Silver")]);
    assert.deepEqual(one, { playerName: "Joel Embiid", year: "2019-20", setBrand: "Panini Prizm", cardNumber: "15", sport: "Basketball" });
  });
});

describe("saving a confirmation", () => {
  const hash = "c0ffee00c0ffee01";
  const match = { playerName: "Joel Embiid", sport: "Basketball", yearLabel: "2019-20", setBrand: "Panini Prizm", cardNumber: "15", parallel: "Silver", grade: null };

  it("attaches the record for that photo and ignores a record that is not one", () => {
    clearPhotoMemoryCache();
    try {
      const wire = wireFromRecord(CARD_RECORD());
      notePhotoMemory(hash, wire);
      const saved = feedbackFor({ hash, match, source: "ocr", proposed: null, rejected: false, found: false, confidence: null });
      assert.deepEqual(saved?.memory, wire);
      assert.equal(feedbackFor({ ...{ hash: "0123456789abcdef", match, source: "ocr" as const, proposed: null, rejected: false, found: false, confidence: null } })?.memory, undefined);
      const parsed = scanFeedbackFrom({ ...saved, memory: { version: 1, features: "@@@", color: "nope" } });
      assert.equal(parsed?.memory, undefined);
      assert.equal(parsed?.playerName, "Joel Embiid");
      assert.equal(photoMemoryWireFrom({ version: 2, features: wire.features, color: wire.color }), null);
    } finally {
      clearPhotoMemoryCache();
    }
  });

  it("retries the save without the record when the new columns are not there yet", async () => {
    const wire = wireFromRecord(CARD_RECORD());
    const feedback = scanFeedbackFrom({
      hash,
      playerName: "Joel Embiid",
      sport: "Basketball",
      yearLabel: "2019-20",
      setBrand: "Panini Prizm",
      cardNumber: "15",
      parallel: "Silver",
      gradeCompany: "",
      grade: "",
      source: "ocr",
      wasCorrected: false,
      confidence: null,
      memory: wire,
    });
    assert.ok(feedback?.memory);
    const row = feedbackRow("user-1", feedback);
    assert.ok(row);
    assert.equal(typeof row.photo_features, "string");
    const seen: Record<string, unknown>[] = [];
    await insertScanFeedback(async (body) => {
      seen.push(body);
      if (seen.length === 1) return { error: { code: "PGRST204", message: "Could not find the 'photo_features' column of 'scan_feedback' in the schema cache" } };
      return { error: null };
    }, row);
    assert.equal(seen.length, 2);
    assert.equal("photo_features" in seen[1], false);
    assert.equal(seen[1].image_hash !== undefined, true);
    assert.equal(shouldRetryWithoutPhotoMemory({ code: "23514", message: 'violates check constraint "scan_feedback_text_clean"' }), false);
    await assert.rejects(
      insertScanFeedback(async () => ({ error: { code: "23514", message: 'violates check constraint "scan_feedback_text_clean"' } }), row),
    );
  });
});

describe("the identify route", () => {
  it("uses an aligned record from the photo comment and still asks with the old fingerprint distance", async () => {
    const record = CARD_RECORD();
    const wire = wireFromRecord(record);
    const jpeg = embedPhotoMemory(new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0x00, 0x02, 0xff, 0xd9]), jpegPayload(record));
    assert.deepEqual(readPhotoMemory(jpeg), wire);
    const jpegBytes = new ArrayBuffer(jpeg.byteLength);
    new Uint8Array(jpegBytes).set(jpeg);
    const form = new FormData();
    form.set("image", new Blob([jpegBytes], { type: "image/jpeg" }), "front.jpg");
    form.set("hash", "a1b2c3d4e5f60718");
    const request = new Request("http://localhost/api/scan/identify", { method: "POST", body: form });
    let aligned = 0;
    let asked = 0;
    const deps: IdentifyRouteDeps = {
      enabled: () => true,
      userId: async () => "user-1",
      allow: async () => true,
      isAdmin: () => false,
      apiKey: () => "test-key",
      remember: async (_hash, distance) => {
        assert.equal(distance, HASH_MATCH_MAX_DISTANCE);
        return null;
      },
      rememberAligned: async (memory) => {
        aligned += 1;
        assert.equal(memory.features, wire.features);
        return { playerName: "Joel Embiid", year: "2019-20", setBrand: "Panini Prizm", cardNumber: "15", sport: "Basketball" };
      },
      count: async () => 1,
      ask: async () => {
        asked += 1;
        return {};
      },
      now: () => Date.UTC(2026, 11, 16),
    };
    const response = await respondIdentify(request, deps);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      source: "memory",
      card: { playerName: "Joel Embiid", year: "2019-20", setBrand: "Panini Prizm", cardNumber: "15", sport: "Basketball" },
    });
    assert.equal(aligned, 1);
    assert.equal(asked, 0);
  });

  it("sends the picture match the photo without the record", async () => {
    const original = new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0x00, 0x02, 0xff, 0xd9]);
    const jpeg = embedPhotoMemory(original, jpegPayload(CARD_RECORD()));
    const stripped = jpegWithoutPhotoMemory(jpeg);
    assert.ok(stripped);
    assert.deepEqual(stripped, original);
    const bytes = new ArrayBuffer(jpeg.byteLength);
    new Uint8Array(bytes).set(jpeg);
    const form = new FormData();
    form.set("image", new Blob([bytes], { type: "image/jpeg" }), "front.jpg");
    form.set("hash", "a1b2c3d4e5f60718");
    let sent: Uint8Array | null = null;
    const response = await respondIdentify(new Request("http://localhost/api/scan/identify", { method: "POST", body: form }), {
      enabled: () => true,
      userId: async () => "user-1",
      allow: async () => true,
      isAdmin: () => false,
      apiKey: () => "test-key",
      remember: async () => null,
      rememberAligned: async () => null,
      count: async () => 1,
      ask: async (image) => {
        sent = new Uint8Array(await image.arrayBuffer());
        return {};
      },
      now: () => Date.UTC(2026, 11, 16),
    });
    assert.equal(response.status, 200);
    assert.ok(sent);
    assert.deepEqual(sent, original);
  });

  it("keeps the confirmation when the record is garbage", async () => {
    const body = {
      hash: "a1b2c3d4e5f60718",
      playerName: "Joel Embiid",
      yearLabel: "2019-20",
      setBrand: "Panini Prizm",
      memory: { version: 1, features: "zzzz", color: "zzzz" },
    };
    let stored: unknown = null;
    const response = await respondFeedback(new Request("http://localhost/api/scan/feedback", { method: "POST", body: JSON.stringify(body) }), {
      enabled: () => true,
      userId: async () => "user-1",
      allow: async () => true,
      save: async (_userId, feedback) => {
        stored = feedback;
      },
    });
    assert.equal(response.status, 200);
    assert.equal((stored as { memory?: unknown }).memory, undefined);
    assert.equal((stored as { playerName: string }).playerName, "Joel Embiid");
  });
});

describe("the eval core", () => {
  it("matches the shifted copy, matches no different drawing, and prints the thumbnail size", () => {
    assert.equal(THUMB_LONG_SIDE, 200);
    const moved = warp(CARD, (8 * Math.PI) / 180, 1.08, 4, -3);
    const red = colorize(CARD);
    const other = drawOther();
    const report = evaluatePhotoMemory({
      photos: [
        { id: "a", w: WIDTH, h: HEIGHT, rgb: CARD },
        { id: "a2", w: WIDTH, h: HEIGHT, rgb: moved },
        { id: "red", w: WIDTH, h: HEIGHT, rgb: red },
        { id: "b", w: WIDTH, h: HEIGHT, rgb: other },
      ],
      sameGroups: { card: ["a", "a2"] },
      lookalikes: [["a", "red"]],
    });
    assert.equal(report.sameMatched, 1);
    assert.equal(report.samePairs, 1);
    assert.equal(report.differentMatched, 0);
    assert.equal(report.lookalikes[0]?.match, false);
    const text = formatPhotoMemoryReport(report);
    assert.equal(text.startsWith("THUMB_LONG_SIDE=200\n"), true);
    assert.match(text, /SAME card a a2 inliers=\d+ color=\d/);
    assert.match(text, /SAME_MATCHED=1/);
    assert.match(text, /DIFFERENT_MATCHED=0/);
    assert.equal(report.margin, report.sameLow !== null && report.differentHigh !== null ? report.sameLow - report.differentHigh : null);
    assert.match(text, /SAME_LOW=\d+/);
    assert.match(text, /DIFFERENT_HIGH=\d+/);
    assert.match(text, new RegExp(`MARGIN=${report.margin}`));
  });
});
