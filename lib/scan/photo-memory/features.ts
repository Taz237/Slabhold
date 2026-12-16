import { grayOf } from "../photo-hash";
import { extractCard } from "./card";
import {
  BRIEF_BITS,
  COLOR_BYTES,
  COLOR_GRID,
  FAST_CONTIGUOUS,
  FAST_THRESHOLD,
  FEATURE_HEADER_BYTES,
  FEATURE_VERSION,
  MAX_FEATURE_BYTES,
  MAX_KEYPOINTS,
  MIN_FEATURE_BYTES,
  MIN_KEYPOINTS,
  PATCH_RADIUS,
  PATTERN_SEED,
  POINT_BYTES,
} from "./constants";

/**
 * The thumbnail record: corners and a color grid. Built on the phone, stored as bytes,
 * compared on the server. No image library.
 */

export type PhotoRecord = {
  width: number;
  height: number;
  xs: number[];
  ys: number[];
  /** Radians, from the stored 16-bit angle, so pack and unpack agree. */
  angles: number[];
  descriptors: Uint8Array;
  color: Uint8Array;
};

export type FastCorner = { x: number; y: number; score: number };

const CIRCLE_X = [0, 1, 2, 3, 3, 3, 2, 1, 0, -1, -2, -3, -3, -3, -2, -1];
const CIRCLE_Y = [-3, -3, -2, -1, 0, 1, 2, 3, 3, 3, 2, 1, 0, -1, -2, -3];

/** 256 pairs of sample offsets, fixed for every photo. */
const PATTERN = new Int8Array(BRIEF_BITS * 4);

function buildPattern(): void {
  let seed = PATTERN_SEED;
  const next = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const gauss = () => {
    const u = Math.max(next(), 1e-12);
    const v = next();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };
  let count = 0;
  while (count < BRIEF_BITS) {
    const coords = [gauss(), gauss(), gauss(), gauss()].map((value) => Math.max(-PATCH_RADIUS, Math.min(PATCH_RADIUS, Math.round(value * 7))));
    if (coords[0] === coords[2] && coords[1] === coords[3]) continue;
    PATTERN.set(coords, count * 4);
    count += 1;
  }
}

buildPattern();

function grayImage(rgb: Uint8Array, width: number, height: number): Uint8Array {
  const gray = new Uint8Array(width * height);
  const pixels = width * height;
  for (let i = 0; i < pixels; i += 1) {
    const at = i * 3;
    gray[i] = Math.max(0, Math.min(255, Math.round(grayOf(rgb[at], rgb[at + 1], rgb[at + 2]))));
  }
  return gray;
}

function hasRun(ring: number[], center: number, threshold: number): boolean {
  for (const sign of [1, -1]) {
    let run = 0;
    for (let i = 0; i < 16 + FAST_CONTIGUOUS - 1; i += 1) {
      const delta = (ring[i & 15] - center) * sign;
      if (delta > threshold) {
        run += 1;
        if (run >= FAST_CONTIGUOUS) return true;
      } else {
        run = 0;
        if (i >= 15) break;
      }
    }
  }
  return false;
}

function cornerScore(ring: number[], center: number): number {
  if (!hasRun(ring, center, FAST_THRESHOLD)) return 0;
  let low = FAST_THRESHOLD;
  let high = 255;
  let best = FAST_THRESHOLD;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (hasRun(ring, center, mid)) {
      best = mid;
      low = mid + 1;
    } else high = mid - 1;
  }
  return best;
}

function detect(gray: Uint8Array, width: number, height: number): FastCorner[] {
  if (width < 8 || height < 8) return [];
  const scores = new Uint16Array(width * height);
  const ring = new Array<number>(16);
  for (let y = 3; y < height - 3; y += 1) {
    const row = y * width;
    for (let x = 3; x < width - 3; x += 1) {
      const center = gray[row + x];
      const brighter = center + FAST_THRESHOLD;
      const darker = center - FAST_THRESHOLD;
      // Nine pixels in a row always include two of the top, right, bottom, and left. One does not.
      let bright = 0;
      let dark = 0;
      const up = gray[row - 3 * width + x];
      const right = gray[row + x + 3];
      const down = gray[row + 3 * width + x];
      const left = gray[row + x - 3];
      if (up > brighter) bright += 1;
      else if (up < darker) dark += 1;
      if (right > brighter) bright += 1;
      else if (right < darker) dark += 1;
      if (down > brighter) bright += 1;
      else if (down < darker) dark += 1;
      if (left > brighter) bright += 1;
      else if (left < darker) dark += 1;
      if (bright < 2 && dark < 2) continue;
      for (let i = 0; i < 16; i += 1) ring[i] = gray[(y + CIRCLE_Y[i]) * width + (x + CIRCLE_X[i])];
      const score = cornerScore(ring, center);
      if (score > 0) scores[row + x] = score;
    }
  }
  const kept: FastCorner[] = [];
  for (let y = 3; y < height - 3; y += 1) {
    for (let x = 3; x < width - 3; x += 1) {
      const score = scores[y * width + x];
      if (score === 0) continue;
      let best = true;
      for (let dy = -1; dy <= 1 && best; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          if (dx === 0 && dy === 0) continue;
          const other = scores[(y + dy) * width + (x + dx)];
          if (other > score || (other === score && (dy < 0 || (dy === 0 && dx < 0)))) {
            best = false;
            break;
          }
        }
      }
      if (best) kept.push({ x, y, score });
    }
  }
  return spread(kept, width, height);
}

/** Top corners per cell, then the strongest overall, so one bright edge cannot fill the record. */
function spread(corners: FastCorner[], width: number, height: number): FastCorner[] {
  const cells = 4;
  const buckets: FastCorner[][] = Array.from({ length: cells * cells }, () => []);
  for (const corner of corners) {
    const cx = Math.min(cells - 1, Math.floor((corner.x * cells) / width));
    const cy = Math.min(cells - 1, Math.floor((corner.y * cells) / height));
    buckets[cy * cells + cx].push(corner);
  }
  const byScore = (left: FastCorner, right: FastCorner) => right.score - left.score || left.y - right.y || left.x - right.x;
  for (const bucket of buckets) bucket.sort(byScore);
  const perCell = Math.ceil(MAX_KEYPOINTS / (cells * cells));
  const picked: FastCorner[] = [];
  for (const bucket of buckets) picked.push(...bucket.slice(0, perCell));
  picked.sort(byScore);
  return picked.slice(0, MAX_KEYPOINTS);
}

/** A small blur, so a turned photo does not flip descriptor bits on single-pixel noise. */
function blurGray(gray: Uint8Array, width: number, height: number): Uint8Array {
  const kernel = [1, 4, 6, 4, 1];
  const pass = (source: Uint8Array, horizontal: boolean) => {
    const out = new Uint8Array(source.length);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        let sum = 0;
        for (let k = -2; k <= 2; k += 1) {
          const xx = horizontal ? Math.min(width - 1, Math.max(0, x + k)) : x;
          const yy = horizontal ? y : Math.min(height - 1, Math.max(0, y + k));
          sum += source[yy * width + xx] * kernel[k + 2];
        }
        out[y * width + x] = Math.round(sum / 16);
      }
    }
    return out;
  };
  const once = pass(pass(gray, true), false);
  return pass(pass(once, true), false);
}

function orientation(gray: Uint8Array, width: number, height: number, x: number, y: number): number {
  let m10 = 0;
  let m01 = 0;
  const radius = PATCH_RADIUS;
  for (let dy = -radius; dy <= radius; dy += 1) {
    const yy = y + dy;
    if (yy < 0 || yy >= height) continue;
    for (let dx = -radius; dx <= radius; dx += 1) {
      if (dx * dx + dy * dy > radius * radius) continue;
      const xx = x + dx;
      if (xx < 0 || xx >= width) continue;
      const value = gray[yy * width + xx];
      m10 += dx * value;
      m01 += dy * value;
    }
  }
  if (m10 === 0 && m01 === 0) return 0;
  return Math.atan2(m01, m10);
}

function sample(gray: Uint8Array, width: number, height: number, x: number, y: number): number {
  const clampedX = Math.min(width - 1, Math.max(0, x));
  const clampedY = Math.min(height - 1, Math.max(0, y));
  const x0 = Math.floor(clampedX);
  const y0 = Math.floor(clampedY);
  const x1 = Math.min(x0 + 1, width - 1);
  const y1 = Math.min(y0 + 1, height - 1);
  const fx = clampedX - x0;
  const fy = clampedY - y0;
  const i00 = gray[y0 * width + x0];
  const i10 = gray[y0 * width + x1];
  const i01 = gray[y1 * width + x0];
  const i11 = gray[y1 * width + x1];
  return (i00 * (1 - fx) + i10 * fx) * (1 - fy) + (i01 * (1 - fx) + i11 * fx) * fy;
}

function describe(gray: Uint8Array, width: number, height: number, corners: { x: number; y: number; angle: number }[]): Uint8Array {
  const out = new Uint8Array(corners.length * 32);
  for (let k = 0; k < corners.length; k += 1) {
    const cos = Math.cos(corners[k].angle);
    const sin = Math.sin(corners[k].angle);
    const base = k * 32;
    for (let bit = 0; bit < BRIEF_BITS; bit += 1) {
      const at = bit * 4;
      const x1 = corners[k].x + cos * PATTERN[at] - sin * PATTERN[at + 1];
      const y1 = corners[k].y + sin * PATTERN[at] + cos * PATTERN[at + 1];
      const x2 = corners[k].x + cos * PATTERN[at + 2] - sin * PATTERN[at + 3];
      const y2 = corners[k].y + sin * PATTERN[at + 2] + cos * PATTERN[at + 3];
      if (sample(gray, width, height, x1, y1) < sample(gray, width, height, x2, y2)) out[base + (bit >> 3)] |= 1 << (bit & 7);
    }
  }
  return out;
}

export function colorGrid(rgb: Uint8Array, width: number, height: number): Uint8Array {
  const grid = COLOR_GRID;
  const out = new Uint8Array(COLOR_BYTES);
  for (let gy = 0; gy < grid; gy += 1) {
    const y0 = Math.floor((gy * height) / grid);
    const y1 = Math.max(y0 + 1, Math.min(height, Math.floor(((gy + 1) * height) / grid)));
    for (let gx = 0; gx < grid; gx += 1) {
      const x0 = Math.floor((gx * width) / grid);
      const x1 = Math.max(x0 + 1, Math.min(width, Math.floor(((gx + 1) * width) / grid)));
      let red = 0;
      let green = 0;
      let blue = 0;
      let count = 0;
      for (let y = y0; y < y1; y += 1) {
        for (let x = x0; x < x1; x += 1) {
          const at = (y * width + x) * 3;
          red += rgb[at];
          green += rgb[at + 1];
          blue += rgb[at + 2];
          count += 1;
        }
      }
      const dest = (gy * grid + gx) * 3;
      out[dest] = count ? Math.round(red / count) : 0;
      out[dest + 1] = count ? Math.round(green / count) : 0;
      out[dest + 2] = count ? Math.round(blue / count) : 0;
    }
  }
  return out;
}

function quantAngle(radians: number): number {
  const turns = radians / (Math.PI * 2);
  const wrapped = ((turns % 1) + 1) % 1;
  return Math.round(wrapped * 65536) & 65535;
}

function dequantAngle(stored: number): number {
  return (stored / 65536) * Math.PI * 2;
}

/** Corners of an RGB thumbnail, strongest first, at most 200. Empty when the image is flat. */
export function fastCorners(rgb: Uint8Array, width: number, height: number): FastCorner[] {
  if (rgb.length < width * height * 3) return [];
  return detect(grayImage(rgb, width, height), width, height);
}

export function packPhotoRecord(record: PhotoRecord): Uint8Array {
  const count = record.xs.length;
  const bytes = new Uint8Array(FEATURE_HEADER_BYTES + count * POINT_BYTES);
  const view = new DataView(bytes.buffer);
  view.setUint16(0, record.width, true);
  view.setUint16(2, record.height, true);
  view.setUint16(4, count, true);
  for (let i = 0; i < count; i += 1) {
    const at = FEATURE_HEADER_BYTES + i * POINT_BYTES;
    view.setUint16(at, record.xs[i], true);
    view.setUint16(at + 2, record.ys[i], true);
    view.setUint16(at + 4, quantAngle(record.angles[i]), true);
    bytes.set(record.descriptors.subarray(i * 32, i * 32 + 32), at + 6);
  }
  return bytes;
}

export function unpackPhotoRecord(features: Uint8Array, color: Uint8Array): PhotoRecord | null {
  if (color.length !== COLOR_BYTES) return null;
  if (features.length < MIN_FEATURE_BYTES || features.length > MAX_FEATURE_BYTES) return null;
  const view = new DataView(features.buffer, features.byteOffset, features.byteLength);
  const width = view.getUint16(0, true);
  const height = view.getUint16(2, true);
  const count = view.getUint16(4, true);
  if (count < MIN_KEYPOINTS || count > MAX_KEYPOINTS) return null;
  if (features.length !== FEATURE_HEADER_BYTES + count * POINT_BYTES) return null;
  const long = Math.max(width, height);
  if (width < 16 || height < 16 || long > 256 || long < 32) return null;
  const xs: number[] = [];
  const ys: number[] = [];
  const angles: number[] = [];
  const descriptors = new Uint8Array(count * 32);
  for (let i = 0; i < count; i += 1) {
    const at = FEATURE_HEADER_BYTES + i * POINT_BYTES;
    const x = view.getUint16(at, true);
    const y = view.getUint16(at + 2, true);
    if (x >= width || y >= height) return null;
    xs.push(x);
    ys.push(y);
    angles.push(dequantAngle(view.getUint16(at + 4, true)));
    descriptors.set(features.subarray(at + 6, at + 6 + 32), i * 32);
  }
  return { width, height, xs, ys, angles, descriptors, color: new Uint8Array(color) };
}

function recordFromCard(rgb: Uint8Array, width: number, height: number): PhotoRecord | null {
  const gray = grayImage(rgb, width, height);
  const points = pyramidPoints(gray, width, height);
  if (points.length < MIN_KEYPOINTS) return null;
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const angles = points.map((point) => dequantAngle(quantAngle(point.angle)));
  const descriptors = new Uint8Array(points.length * 32);
  for (let i = 0; i < points.length; i += 1) descriptors.set(points[i].descriptor, i * 32);
  const color = colorGrid(rgb, width, height);
  return unpackPhotoRecord(packPhotoRecord({ width, height, xs, ys, angles, descriptors, color }), color);
}

/**
 * The record for one RGB thumbnail of the whole photo. The card is found and pulled out first.
 * No card, or anything that throws: null. The scan keeps going on the old fingerprint.
 */
export function buildPhotoRecord(width: number, height: number, rgb: Uint8Array): PhotoRecord | null {
  try {
    if (width < 16 || height < 16 || rgb.length < width * height * 3) return null;
    const card = extractCard(rgb, width, height);
    if (!card) return null;
    return recordFromCard(card.rgb, card.width, card.height);
  } catch {
    return null;
  }
}

/** Three scales, so a photo taken a little closer still shares corners with one taken farther away. */
const PYRAMID = [1, 1.2, 1 / 1.2];

function resizeGray(gray: Uint8Array, width: number, height: number, factor: number): { gray: Uint8Array; width: number; height: number } {
  if (factor === 1) return { gray, width, height };
  const nextWidth = Math.max(16, Math.round(width / factor));
  const nextHeight = Math.max(16, Math.round(height / factor));
  const out = new Uint8Array(nextWidth * nextHeight);
  for (let y = 0; y < nextHeight; y += 1) {
    const sy = (y + 0.5) * factor - 0.5;
    for (let x = 0; x < nextWidth; x += 1) {
      const sx = (x + 0.5) * factor - 0.5;
      out[y * nextWidth + x] = Math.round(sample(gray, width, height, sx, sy));
    }
  }
  return { gray: out, width: nextWidth, height: nextHeight };
}

function pyramidPoints(gray: Uint8Array, width: number, height: number): { x: number; y: number; angle: number; descriptor: Uint8Array }[] {
  const found: { x: number; y: number; angle: number; score: number; descriptor: Uint8Array }[] = [];
  for (const factor of PYRAMID) {
    const level = resizeGray(gray, width, height, factor);
    if (level.width < 24 || level.height < 24) continue;
    const corners = detect(level.gray, level.width, level.height).slice(0, 80);
    if (corners.length === 0) continue;
    const smooth = blurGray(level.gray, level.width, level.height);
    const oriented = corners.map((corner) => ({ x: corner.x, y: corner.y, angle: orientation(smooth, level.width, level.height, corner.x, corner.y) }));
    const descriptors = describe(smooth, level.width, level.height, oriented);
    for (let i = 0; i < oriented.length; i += 1) {
      const x = Math.min(width - 1, Math.max(0, Math.round(oriented[i].x * factor)));
      const y = Math.min(height - 1, Math.max(0, Math.round(oriented[i].y * factor)));
      found.push({ x, y, angle: oriented[i].angle, score: corners[i].score, descriptor: descriptors.subarray(i * 32, i * 32 + 32) });
    }
  }
  found.sort((left, right) => right.score - left.score || left.y - right.y || left.x - right.x);
  return found.slice(0, MAX_KEYPOINTS).map((point) => ({ x: point.x, y: point.y, angle: point.angle, descriptor: new Uint8Array(point.descriptor) }));
}

/** Canvas pixels are RGBA. The record is built from the color, the same way a JPEG thumbnail is. */
export function recordFromRgba(data: ArrayLike<number>, width: number, height: number): PhotoRecord | null {
  if (width < 16 || height < 16 || data.length < width * height * 4) return null;
  const rgb = new Uint8Array(width * height * 3);
  for (let i = 0; i < width * height; i += 1) {
    const at = i * 4;
    rgb[i * 3] = data[at];
    rgb[i * 3 + 1] = data[at + 1];
    rgb[i * 3 + 2] = data[at + 2];
  }
  return buildPhotoRecord(width, height, rgb);
}

export const RECORD_VERSION = FEATURE_VERSION;
