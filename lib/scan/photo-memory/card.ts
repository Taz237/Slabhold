import { THUMB_LONG_SIDE } from "./constants";

/**
 * The card in a photo, found from its edges. A raw card is about 2.5 by 3.5. A slab is about
 * 3 by 5.3. All four sides have to be edges. A tilt, a dim room and a hand on one side are
 * allowed. The crop steps in from those edges and is turned portrait.
 * No rectangle we trust: nothing is stored and nothing is compared.
 */

/** Long side over short side. A raw card, then a slab. */
const CARD_ASPECT = 3.5 / 2.5;
const SLAB_ASPECT = 5.3 / 3;
/** A strip thinner than about half a card's width for its height. */
const THIN_ASPECT = CARD_ASPECT * 2;

export type CardCrop = { rgb: Uint8Array; width: number; height: number; angle: number };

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
  stride: number,
): { row: Float64Array; col: Float64Array } {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const row = new Float64Array(bins);
  const col = new Float64Array(bins);
  const x0 = Math.max(0, frame.minX - 2);
  const x1 = Math.min(bins - 1, frame.maxX + 2);
  const y0 = Math.max(0, frame.minY - 2);
  const y1 = Math.min(bins - 1, frame.maxY + 2);
  const stepX = cos * stride;
  const stepY = sin * stride;
  for (let yp = y0; yp <= y1; yp += stride) {
    let run = 0;
    let best = 0;
    let x = (x0 - diag) * cos - (yp - diag) * sin;
    let y = (x0 - diag) * sin + (yp - diag) * cos;
    for (let xp = x0; xp <= x1; xp += stride) {
      if (sampleMag(mag, width, height, x, y) >= cut) {
        run += stride;
        if (run > best) best = run;
      } else run = 0;
      x += stepX;
      y += stepY;
    }
    row[yp] = best;
  }
  for (let xp = x0; xp <= x1; xp += stride) {
    let run = 0;
    let best = 0;
    let x = (xp - diag) * cos - (y0 - diag) * sin;
    let y = (xp - diag) * sin + (y0 - diag) * cos;
    const downX = -sin * stride;
    const downY = cos * stride;
    for (let yp = y0; yp <= y1; yp += stride) {
      if (sampleMag(mag, width, height, x, y) >= cut) {
        run += stride;
        if (run > best) best = run;
      } else run = 0;
      x += downX;
      y += downY;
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
  if (peaks.length === 0) return [];
  peaks.sort((left, right) => runs[right] - runs[left]);
  const kept = peaks.slice(0, 8);
  // The outermost long edges are the card, even when a printed line inside is longer.
  for (const edge of [Math.min(...peaks), Math.max(...peaks)]) {
    if (!kept.includes(edge)) kept.push(edge);
  }
  kept.sort((left, right) => left - right);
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

/**
 * How much of one side is a single unbroken edge, measured on the side itself.
 * Samples that fall outside the photo are skipped: the frame cut the card off, and that is not a gap.
 */
function segmentRun(mag: Uint16Array, width: number, height: number, angle: number, diag: number, x0: number, y0: number, x1: number, y1: number, cut: number): number {
  const samples = Math.max(8, Math.round(Math.hypot(x1 - x0, y1 - y0)));
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  let run = 0;
  let best = 0;
  let inside = 0;
  for (let i = 0; i < samples; i += 2) {
    const t = samples === 1 ? 0.5 : i / (samples - 1);
    const xp = x0 + (x1 - x0) * t;
    const yp = y0 + (y1 - y0) * t;
    const x = (xp - diag) * cos - (yp - diag) * sin;
    const y = (xp - diag) * sin + (yp - diag) * cos;
    if (x < 0 || y < 0 || x >= width || y >= height) continue;
    inside += 1;
    if (sampleMag(mag, width, height, x, y) >= cut) {
      run += 1;
      if (run > best) best = run;
    } else run = 0;
  }
  return inside < 8 ? 0 : best / inside;
}

/** A blank slab label is one flat color. A card has light and dark inside it. */
function toneSpread(rgb: Uint8Array, width: number, height: number, angle: number, diag: number, x0: number, y0: number, x1: number, y1: number): number {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  let sum = 0;
  let sumSq = 0;
  let count = 0;
  for (let j = 0; j <= 6; j += 1) {
    for (let i = 0; i <= 4; i += 1) {
      const xp = x0 + (x1 - x0) * (0.06 + (0.88 * i) / 4);
      const yp = y0 + (y1 - y0) * (0.06 + (0.88 * j) / 6);
      const x = Math.round((xp - diag) * cos - (yp - diag) * sin);
      const y = Math.round((xp - diag) * sin + (yp - diag) * cos);
      if (x < 0 || y < 0 || x >= width || y >= height) continue;
      const at = (y * width + x) * 3;
      const gray = 0.299 * rgb[at] + 0.587 * rgb[at + 1] + 0.114 * rgb[at + 2];
      sum += gray;
      sumSq += gray * gray;
      count += 1;
    }
  }
  if (count < 8) return 0;
  const mean = sum / count;
  return Math.sqrt(Math.max(0, sumSq / count - mean * mean));
}

function searchAngle(mag: Uint16Array, rgb: Uint8Array, width: number, height: number, angle: number, stride: number, diag: number, bins: number, cut: number): Found | null {
  const frame = frameOf(angle, width, height, diag);
  const runs = edgeRuns(mag, width, height, angle, diag, bins, cut, frame, stride);
  const minSide = Math.min(width, height) * 0.22;
  const maxSide = Math.max(width, height) * 0.96;
  const minLen = Math.min(width, height) * 0.16;
  const passed: Found[] = [];
  let best: Found | null = null;
  for (const across of longPairs(runs.col, minLen, minSide, maxSide)) {
    for (const down of longPairs(runs.row, minLen, minSide, maxSide)) {
      const spanX = across[1].at - across[0].at;
      const spanY = down[1].at - down[0].at;
      const ratio = Math.max(spanX, spanY) / Math.min(spanX, spanY);
      if (ratio > THIN_ASPECT) continue;
      const shape = Math.min(Math.abs(ratio - CARD_ASPECT), Math.abs(ratio - SLAB_ASPECT));
      // Near 2.5:3.5 or 3:5.3. Farther than that is a strip or a box that swallowed the desk.
      if (shape > 0.22) continue;
      const coverX = spanX / Math.max(1, frame.maxX - frame.minX);
      const coverY = spanY / Math.max(1, frame.maxY - frame.minY);
      if (coverX > 0.94 && coverY > 0.94) continue;
      // A short side is not a card edge. Skip it before walking the four sides.
      const weakLine = Math.min(across[0].strength, across[1].strength, down[0].strength, down[1].strength);
      if (weakLine < Math.min(spanX, spanY) * 0.28) continue;
      const sides = [
        segmentRun(mag, width, height, angle, diag, across[0].at, down[0].at, across[1].at, down[0].at, cut),
        segmentRun(mag, width, height, angle, diag, across[0].at, down[1].at, across[1].at, down[1].at, cut),
        segmentRun(mag, width, height, angle, diag, across[0].at, down[0].at, across[0].at, down[1].at, cut),
        segmentRun(mag, width, height, angle, diag, across[1].at, down[0].at, across[1].at, down[1].at, cut),
      ].sort((left, right) => right - left);
      // Three sides are one line. The fourth can be partly under a hand. A stripe breaks two sides.
      if (sides[2] < 0.45 || sides[3] < 0.25) continue;
      // A label is a flat cream block. The card under it is not.
      if (toneSpread(rgb, width, height, angle, diag, across[0].at, down[0].at, across[1].at, down[1].at) < 12) continue;
      const area = spanX * spanY;
      // The whole card beats a cleaner strip of it. A weak side still pulls the score down.
      const score = area * (0.35 + sides[3]) ** 2 * (1 - shape * 0.5);
      const found: Found = { angle, x0: across[0].at, x1: across[1].at, y0: down[0].at, y1: down[1].at, score };
      passed.push(found);
      if (!best || score > best.score) best = found;
    }
  }
  // An inner printed border can outscore the card around it. Step out once, not out to the desk.
  if (best) {
    const seed = best;
    for (const other of passed) {
      const contains = other.x0 <= seed.x0 + 3 && other.x1 >= seed.x1 - 3 && other.y0 <= seed.y0 + 3 && other.y1 >= seed.y1 - 3;
      const growX = (other.x1 - other.x0) / Math.max(1, seed.x1 - seed.x0);
      const growY = (other.y1 - other.y0) / Math.max(1, seed.y1 - seed.y0);
      const bigger = (other.x1 - other.x0) * (other.y1 - other.y0);
      const chosen = (best.x1 - best.x0) * (best.y1 - best.y0);
      if (contains && bigger > chosen && growX <= 1.22 && growY <= 1.22 && Math.abs(growX - growY) < 0.12) best = other;
    }
  }
  return best;
}

function findRectangle(mag: Uint16Array, rgb: Uint8Array, width: number, height: number): Found | null {
  const cut = edgeCut(mag);
  const diag = Math.ceil(Math.hypot(width, height));
  const bins = diag * 2 + 8;
  // Coarse every 9°, then a fine pass around the top three angles.
  const coarse: Found[] = [];
  for (let step = 0; step < 10; step += 1) {
    const found = searchAngle(mag, rgb, width, height, (step * 9 * Math.PI) / 180, 2, diag, bins, cut);
    if (found) coarse.push(found);
  }
  coarse.sort((left, right) => right.score - left.score);
  // The best coarse angle can be the desk. Keep the next ones so a real tilt is still refined.
  const seeds = coarse.slice(0, 3);
  let best: Found | null = seeds[0] ?? null;
  for (const seed of seeds) {
    const center = (seed.angle * 180) / Math.PI;
    for (let delta = -6; delta <= 6; delta += 2) {
      let degrees = center + delta;
      degrees = ((degrees % 90) + 90) % 90;
      const found = searchAngle(mag, rgb, width, height, (degrees * Math.PI) / 180, 2, diag, bins, cut);
      if (found && (!best || found.score > best.score)) best = found;
    }
  }
  return best;
}

/** Landscape crops are turned so the long side is vertical. A sideways photo then matches an upright one. */
function toPortrait(rgb: Uint8Array, width: number, height: number, angle: number): CardCrop {
  if (height >= width) return { rgb, width, height, angle };
  const out = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const nx = y;
      const ny = width - 1 - x;
      const from = (y * width + x) * 3;
      const to = (ny * height + nx) * 3;
      out[to] = rgb[from];
      out[to + 1] = rgb[from + 1];
      out[to + 2] = rgb[from + 2];
    }
  }
  return { rgb: out, width: height, height: width, angle };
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
  const found = findRectangle(mag, rgb, width, height);
  if (!found) return null;
  const diag = Math.ceil(Math.hypot(width, height));
  // Inside the slab case and off the desk that sits against the edge.
  const inset = 0.12;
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
  return toPortrait(out, cropW, cropH, found.angle);
}
