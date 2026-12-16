import { grayOf } from "../photo-hash";
import { THUMB_LONG_SIDE } from "./constants";

/**
 * The card in a photo. The corners of the picture are the desk. The card is the one solid
 * rectangle that is not that color. The keyboard, the hand and the desk stay outside it.
 * No rectangle we trust: nothing is stored and nothing is compared.
 */

export type CardCrop = { rgb: Uint8Array; width: number; height: number };

function cornerColor(rgb: Uint8Array, width: number, height: number): [number, number, number] {
  const samples: [number, number, number][] = [];
  const take = (x0: number, y0: number) => {
    for (let y = y0; y < y0 + 6 && y < height; y += 1) {
      for (let x = x0; x < x0 + 6 && x < width; x += 1) {
        const at = (y * width + x) * 3;
        samples.push([rgb[at], rgb[at + 1], rgb[at + 2]]);
      }
    }
  };
  take(0, 0);
  take(width - 6, 0);
  take(0, height - 6);
  take(width - 6, height - 6);
  samples.sort((left, right) => grayOf(left[0], left[1], left[2]) - grayOf(right[0], right[1], right[2]));
  const mid = samples[Math.floor(samples.length / 2)] ?? [0, 0, 0];
  return mid;
}

function closeMask(rgb: Uint8Array, width: number, height: number, background: [number, number, number]): Uint8Array {
  const mask = new Uint8Array(width * height);
  for (let i = 0; i < mask.length; i += 1) {
    const at = i * 3;
    const distance = Math.hypot(rgb[at] - background[0], rgb[at + 1] - background[1], rgb[at + 2] - background[2]);
    if (distance > 34) mask[i] = 1;
  }
  return mask;
}

type Blob = { area: number; pixels: number[] };

function components(mask: Uint8Array, width: number): Blob[] {
  const seen = new Uint8Array(mask.length);
  const blobs: Blob[] = [];
  const stack: number[] = [];
  for (let start = 0; start < mask.length; start += 1) {
    if (!mask[start] || seen[start]) continue;
    stack.push(start);
    seen[start] = 1;
    const pixels: number[] = [];
    while (stack.length) {
      const at = stack.pop() as number;
      pixels.push(at);
      const x = at % width;
      const y = (at - x) / width;
      const neighbors = [at - 1, at + 1, at - width, at + width];
      for (const next of neighbors) {
        if (next < 0 || next >= mask.length || seen[next] || !mask[next]) continue;
        const nx = next % width;
        if (Math.abs(nx - x) + Math.abs((next - nx) / width - y) !== 1) continue;
        seen[next] = 1;
        stack.push(next);
      }
    }
    if (pixels.length > 80) blobs.push({ area: pixels.length, pixels });
  }
  blobs.sort((left, right) => right.area - left.area);
  return blobs.slice(0, 6);
}

type Bounds = { cx: number; cy: number; cos: number; sin: number; minX: number; maxX: number; minY: number; maxY: number };

function rotatedBounds(pixels: number[], width: number): Bounds | null {
  let sx = 0;
  let sy = 0;
  for (const at of pixels) {
    sx += at % width;
    sy += Math.floor(at / width);
  }
  const cx = sx / pixels.length;
  const cy = sy / pixels.length;
  let mu20 = 0;
  let mu02 = 0;
  let mu11 = 0;
  for (const at of pixels) {
    const dx = (at % width) - cx;
    const dy = Math.floor(at / width) - cy;
    mu20 += dx * dx;
    mu02 += dy * dy;
    mu11 += dx * dy;
  }
  const angle = 0.5 * Math.atan2(2 * mu11, mu20 - mu02);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const at of pixels) {
    const dx = (at % width) - cx;
    const dy = Math.floor(at / width) - cy;
    const xp = dx * cos + dy * sin;
    const yp = -dx * sin + dy * cos;
    minX = Math.min(minX, xp);
    maxX = Math.max(maxX, xp);
    minY = Math.min(minY, yp);
    maxY = Math.max(maxY, yp);
  }
  if (!Number.isFinite(minX) || maxX - minX < 20 || maxY - minY < 20) return null;
  return { cx, cy, cos, sin, minX, maxX, minY, maxY };
}

function sampleRgb(rgb: Uint8Array, width: number, height: number, x: number, y: number): [number, number, number] {
  const xx = Math.min(width - 1, Math.max(0, x));
  const yy = Math.min(height - 1, Math.max(0, y));
  const x0 = Math.floor(xx);
  const y0 = Math.floor(yy);
  const x1 = Math.min(x0 + 1, width - 1);
  const y1 = Math.min(y0 + 1, height - 1);
  const fx = xx - x0;
  const fy = yy - y0;
  const mix = (channel: number) => {
    const i00 = rgb[(y0 * width + x0) * 3 + channel];
    const i10 = rgb[(y0 * width + x1) * 3 + channel];
    const i01 = rgb[(y1 * width + x0) * 3 + channel];
    const i11 = rgb[(y1 * width + x1) * 3 + channel];
    return (i00 * (1 - fx) + i10 * fx) * (1 - fy) + (i01 * (1 - fx) + i11 * fx) * fy;
  };
  return [mix(0), mix(1), mix(2)];
}

/** The card, pulled out and stood up. Null when no card rectangle is there. */
export function extractCard(rgb: Uint8Array, width: number, height: number): CardCrop | null {
  if (width < 32 || height < 32 || rgb.length < width * height * 3) return null;
  const background = cornerColor(rgb, width, height);
  const mask = closeMask(rgb, width, height, background);
  const imageArea = width * height;
  for (const blob of components(mask, width)) {
    if (blob.area < imageArea * 0.08 || blob.area > imageArea * 0.9) {
      continue;
    }
    const bounds = rotatedBounds(blob.pixels, width);
    if (!bounds) continue;
    const spanX = bounds.maxX - bounds.minX;
    const spanY = bounds.maxY - bounds.minY;
    const ratio = Math.max(spanX, spanY) / Math.min(spanX, spanY);
    if (ratio < 1.15 || ratio > 2.2) continue;
    const boxArea = spanX * spanY;
    if (blob.area / boxArea < 0.55) continue;
    const insetX = spanX * 0.04;
    const insetY = spanY * 0.04;
    const x0 = bounds.minX + insetX;
    const x1 = bounds.maxX - insetX;
    const y0 = bounds.minY + insetY;
    const y1 = bounds.maxY - insetY;
    const long = Math.max(x1 - x0, y1 - y0);
    if (long < 24) continue;
    let cropW = Math.max(32, Math.round(((x1 - x0) * THUMB_LONG_SIDE) / long));
    let cropH = Math.max(32, Math.round(((y1 - y0) * THUMB_LONG_SIDE) / long));
    if (cropW >= cropH) cropW = THUMB_LONG_SIDE;
    else cropH = THUMB_LONG_SIDE;
    const out = new Uint8Array(cropW * cropH * 3);
    for (let y = 0; y < cropH; y += 1) {
      const yp = y0 + ((y + 0.5) / cropH) * (y1 - y0);
      for (let x = 0; x < cropW; x += 1) {
        const xp = x0 + ((x + 0.5) / cropW) * (x1 - x0);
        const sx = bounds.cx + xp * bounds.cos - yp * bounds.sin;
        const sy = bounds.cy + xp * bounds.sin + yp * bounds.cos;
        const [r, g, b] = sampleRgb(rgb, width, height, sx, sy);
        const at = (y * cropW + x) * 3;
        out[at] = Math.round(r);
        out[at + 1] = Math.round(g);
        out[at + 2] = Math.round(b);
      }
    }
    return { rgb: out, width: cropW, height: cropH };
  }
  return null;
}
