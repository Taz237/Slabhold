import { THUMB_LONG_SIDE } from "./constants";

/**
 * The card in a photo, found from its edges. A slab, a tilt, a dim room and a hand on one
 * corner are allowed. The crop steps in from those edges so the case and the desk drop off.
 * No rectangle we trust: nothing is stored and nothing is compared.
 */

export type CardCrop = { rgb: Uint8Array; width: number; height: number };

type Side = { at: number; strength: number };
type Found = { angle: number; x0: number; x1: number; y0: number; y1: number; score: number };

/** Color edges, not brightness. A gold card on a gray desk is an edge even when the grays match. */
function magnitude(rgb: Uint8Array, width: number, height: number): Uint16Array {
  const mag = new Uint16Array(width * height);
  const stride = width * 3;
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      let total = 0;
      const base = (y * width + x) * 3;
      for (let channel = 0; channel < 3; channel += 1) {
        const at = base + channel;
        const gx = -rgb[at - stride - 3] + rgb[at - stride + 3] - 2 * rgb[at - 3] + 2 * rgb[at + 3] - rgb[at + stride - 3] + rgb[at + stride + 3];
        const gy = -rgb[at - stride - 3] - 2 * rgb[at - stride] - rgb[at - stride + 3] + rgb[at + stride - 3] + 2 * rgb[at + stride] + rgb[at + stride + 3];
        total += Math.abs(gx) + Math.abs(gy);
      }
      mag[y * width + x] = Math.min(65535, total);
    }
  }
  return mag;
}

/**
 * Low enough that a dim card and a card the same brightness as the desk still count.
 * Capped so a busy keyboard cannot raise it past the card.
 */
function edgeCut(mag: Uint16Array): number {
  const sample: number[] = [];
  for (let i = 0; i < mag.length; i += 7) if (mag[i] > 0) sample.push(mag[i]);
  sample.sort((left, right) => left - right);
  const pct = sample[Math.min(sample.length - 1, Math.floor(sample.length * 0.35))] ?? 20;
  return Math.max(20, Math.min(80, pct));
}

/** Lines that are one long edge, not a row of keys. The value is the longest unbroken run. */
function edgeRuns(
  mag: Uint16Array,
  width: number,
  height: number,
  angle: number,
  diag: number,
  bins: number,
  cut: number,
  frame: { minX: number; maxX: number; minY: number; maxY: number },
): { row: Float64Array; col: Float64Array } {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const row = new Float64Array(bins);
  const col = new Float64Array(bins);
  const x0 = Math.max(0, frame.minX - 2);
  const x1 = Math.min(bins - 1, frame.maxX + 2);
  const y0 = Math.max(0, frame.minY - 2);
  const y1 = Math.min(bins - 1, frame.maxY + 2);
  for (let yp = y0; yp <= y1; yp += 1) {
    let run = 0;
    let best = 0;
    for (let xp = x0; xp <= x1; xp += 1) {
      const x = (xp - diag) * cos - (yp - diag) * sin;
      const y = (xp - diag) * sin + (yp - diag) * cos;
      if (sampleMag(mag, width, height, x, y) >= cut) {
        run += 1;
        if (run > best) best = run;
      } else run = 0;
    }
    row[yp] = best;
  }
  for (let xp = x0; xp <= x1; xp += 1) {
    let run = 0;
    let best = 0;
    for (let yp = y0; yp <= y1; yp += 1) {
      const x = (xp - diag) * cos - (yp - diag) * sin;
      const y = (xp - diag) * sin + (yp - diag) * cos;
      if (sampleMag(mag, width, height, x, y) >= cut) {
        run += 1;
        if (run > best) best = run;
      } else run = 0;
    }
    col[xp] = best;
  }
  return { row, col };
}

/** The longest edges, then the pairs among them that could be two sides of a card. */
function longPairs(runs: Float64Array, minLen: number, minSep: number, maxSep: number): [Side, Side][] {
  const peaks: number[] = [];
  for (let i = 2; i < runs.length - 2; i += 1) {
    if (runs[i] < minLen) continue;
    if (runs[i] >= runs[i - 1] && runs[i] >= runs[i + 1]) peaks.push(i);
  }
  peaks.sort((left, right) => runs[right] - runs[left]);
  const kept = peaks.slice(0, 8).sort((left, right) => left - right);
  const found: [Side, Side][] = [];
  for (let i = 0; i < kept.length; i += 1) {
    for (let j = i + 1; j < kept.length; j += 1) {
      const gap = kept[j] - kept[i];
      if (gap < minSep || gap > maxSep) continue;
      found.push([
        { at: kept[i], strength: runs[kept[i]] },
        { at: kept[j], strength: runs[kept[j]] },
      ]);
    }
  }
  return found;
}

function sampleMag(mag: Uint16Array, width: number, height: number, x: number, y: number): number {
  const xx = Math.round(x);
  const yy = Math.round(y);
  if (xx < 0 || yy < 0 || xx >= width || yy >= height) return 0;
  return mag[yy * width + xx];
}

function frameOf(angle: number, width: number, height: number, diag: number): { minX: number; maxX: number; minY: number; maxY: number } {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [x, y] of [
    [0, 0],
    [width - 1, 0],
    [width - 1, height - 1],
    [0, height - 1],
  ]) {
    minX = Math.min(minX, Math.round(x * cos + y * sin) + diag);
    maxX = Math.max(maxX, Math.round(x * cos + y * sin) + diag);
    minY = Math.min(minY, Math.round(-x * sin + y * cos) + diag);
    maxY = Math.max(maxY, Math.round(-x * sin + y * cos) + diag);
  }
  return { minX, maxX, minY, maxY };
}

function findRectangle(mag: Uint16Array, width: number, height: number): Found | null {
  const cut = edgeCut(mag);
  const diag = Math.ceil(Math.hypot(width, height));
  const bins = diag * 2 + 8;
  const minSide = Math.min(width, height) * 0.22;
  const maxSide = Math.max(width, height) * 0.96;
  // A key is a short edge. A card side is a long one, even with a hand on a corner.
  const minLen = Math.min(width, height) * 0.16;
  let best: Found | null = null;
  for (let step = 0; step < 45; step += 1) {
    const angle = (step * 2 * Math.PI) / 180;
    const frame = frameOf(angle, width, height, diag);
    const runs = edgeRuns(mag, width, height, angle, diag, bins, cut, frame);
    for (const across of longPairs(runs.col, minLen, minSide, maxSide)) {
      for (const down of longPairs(runs.row, minLen, minSide, maxSide)) {
        const spanX = across[1].at - across[0].at;
        const spanY = down[1].at - down[0].at;
        const ratio = Math.max(spanX, spanY) / Math.min(spanX, spanY);
        // A raw card is about 1.4. A slab, case included, is a little longer.
        if (ratio < 1.15 || ratio > 2.2) continue;
        const coverX = spanX / Math.max(1, frame.maxX - frame.minX);
        const coverY = spanY / Math.max(1, frame.maxY - frame.minY);
        if (coverX > 0.94 && coverY > 0.94) continue;
        // The side has to be the edge. A loose box only clips the card and fails this.
        const fitX = Math.min(across[0].strength, across[1].strength) / spanY;
        const fitY = Math.min(down[0].strength, down[1].strength) / spanX;
        const fit = Math.min(fitX, fitY);
        // A clipped or tilted edge is not perfect. A row of keys never gets close.
        if (fit < 0.32) continue;
        const area = spanX * spanY;
        // A clean little block inside the card is a perfect fit and a small area. The card wins.
        const score = area * fit;
        if (!best || score > best.score) best = { angle, x0: across[0].at, x1: across[1].at, y0: down[0].at, y1: down[1].at, score };
      }
    }
  }
  return best;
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

/** The card, pulled in from its edges and stood up. Null when no card rectangle is there. */
export function extractCard(rgb: Uint8Array, width: number, height: number): CardCrop | null {
  if (width < 32 || height < 32 || rgb.length < width * height * 3) return null;
  const mag = magnitude(rgb, width, height);
  const found = findRectangle(mag, width, height);
  if (!found) return null;
  const diag = Math.ceil(Math.hypot(width, height));
  // Inside the slab case and off the desk that sits against the edge.
  const inset = 0.09;
  const x0 = found.x0 + (found.x1 - found.x0) * inset;
  const x1 = found.x1 - (found.x1 - found.x0) * inset;
  const y0 = found.y0 + (found.y1 - found.y0) * inset;
  const y1 = found.y1 - (found.y1 - found.y0) * inset;
  const spanX = x1 - x0;
  const spanY = y1 - y0;
  const long = Math.max(spanX, spanY);
  if (long < 20) return null;
  let cropW = Math.max(32, Math.round((spanX * THUMB_LONG_SIDE) / long));
  let cropH = Math.max(32, Math.round((spanY * THUMB_LONG_SIDE) / long));
  if (cropW >= cropH) cropW = THUMB_LONG_SIDE;
  else cropH = THUMB_LONG_SIDE;
  const cos = Math.cos(found.angle);
  const sin = Math.sin(found.angle);
  const out = new Uint8Array(cropW * cropH * 3);
  for (let y = 0; y < cropH; y += 1) {
    const yp = y0 + ((y + 0.5) / cropH) * (y1 - y0);
    for (let x = 0; x < cropW; x += 1) {
      const xp = x0 + ((x + 0.5) / cropW) * (x1 - x0);
      const sx = (xp - diag) * cos - (yp - diag) * sin;
      const sy = (xp - diag) * sin + (yp - diag) * cos;
      const [r, g, b] = sampleRgb(rgb, width, height, sx, sy);
      const at = (y * cropW + x) * 3;
      out[at] = Math.round(r);
      out[at + 1] = Math.round(g);
      out[at + 2] = Math.round(b);
    }
  }
  return { rgb: out, width: cropW, height: cropH };
}
