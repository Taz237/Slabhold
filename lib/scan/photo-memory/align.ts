import { COLOR_BYTES, COLOR_CELLS, COLOR_GRID, COLOR_VETO, MATCH_MIN_INLIERS, MIN_BOX_PX, RANSAC_PX, RATIO_DENOMINATOR, RATIO_NUMERATOR } from "./constants";
import type { PhotoRecord } from "./features";

/**
 * Line two records up and decide. The score is how many corners agree after a rotation,
 * scale, and shift. Color can only refuse. It never makes a match on its own.
 */

export type PointPair = { qx: number; qy: number; cx: number; cy: number };

export type Similarity = {
  scale: number;
  angle: number;
  tx: number;
  ty: number;
  inliers: number;
  inlierPairs: PointPair[];
};

function pop32(value: number): number {
  let bits = value;
  bits = bits - ((bits >>> 1) & 0x55555555);
  bits = (bits & 0x33333333) + ((bits >>> 2) & 0x33333333);
  bits = (bits + (bits >>> 4)) & 0x0f0f0f0f;
  return (Math.imul(bits, 0x01010101) >>> 24);
}

function descriptorWords(bytes: Uint8Array): Uint32Array {
  if (bytes.byteOffset % 4 === 0 && bytes.byteLength % 4 === 0) {
    return new Uint32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength >>> 2);
  }
  const copy = new Uint8Array(bytes);
  return new Uint32Array(copy.buffer);
}

export type RatioMatch = { queryIndex: number; trainIndex: number; distance: number };

/** Corners whose nearest neighbor is clearly nearer than the second. */
export function ratioMatches(query: PhotoRecord, train: PhotoRecord): RatioMatch[] {
  const matches: RatioMatch[] = [];
  const queryCount = query.xs.length;
  const trainCount = train.xs.length;
  if (queryCount === 0 || trainCount < 2) return matches;
  const queryWords = descriptorWords(query.descriptors);
  const trainWords = descriptorWords(train.descriptors);
  for (let i = 0; i < queryCount; i += 1) {
    let best = 257;
    let second = 257;
    let bestAt = -1;
    const queryAt = i * 8;
    const q0 = queryWords[queryAt];
    const q1 = queryWords[queryAt + 1];
    const q2 = queryWords[queryAt + 2];
    const q3 = queryWords[queryAt + 3];
    const q4 = queryWords[queryAt + 4];
    const q5 = queryWords[queryAt + 5];
    const q6 = queryWords[queryAt + 6];
    const q7 = queryWords[queryAt + 7];
    for (let j = 0; j < trainCount; j += 1) {
      const trainAt = j * 8;
      let distance = pop32(q0 ^ trainWords[trainAt]);
      if (distance > second) continue;
      distance += pop32(q1 ^ trainWords[trainAt + 1]);
      if (distance > second) continue;
      distance += pop32(q2 ^ trainWords[trainAt + 2]);
      if (distance > second) continue;
      distance += pop32(q3 ^ trainWords[trainAt + 3]);
      if (distance > second) continue;
      distance += pop32(q4 ^ trainWords[trainAt + 4]);
      if (distance > second) continue;
      distance += pop32(q5 ^ trainWords[trainAt + 5]);
      if (distance > second) continue;
      distance += pop32(q6 ^ trainWords[trainAt + 6]);
      if (distance > second) continue;
      distance += pop32(q7 ^ trainWords[trainAt + 7]);
      if (distance > second) continue;
      if (distance < best) {
        second = best;
        best = distance;
        bestAt = j;
      } else if (distance < second) second = distance;
    }
    if (bestAt >= 0 && best * RATIO_NUMERATOR < second * RATIO_DENOMINATOR) {
      matches.push({ queryIndex: i, trainIndex: bestAt, distance: best });
    }
  }
  return matches;
}

type Model = { scos: number; ssin: number; scale: number; angle: number; tx: number; ty: number };

function fromTwo(left: PointPair, right: PointPair): Model | null {
  const dx = right.qx - left.qx;
  const dy = right.qy - left.qy;
  const du = right.cx - left.cx;
  const dv = right.cy - left.cy;
  const denom = dx * dx + dy * dy;
  if (denom < 16) return null;
  const scos = (dx * du + dy * dv) / denom;
  const ssin = (dx * dv - dy * du) / denom;
  const scale = Math.hypot(scos, ssin);
  if (!Number.isFinite(scale) || scale < 0.4 || scale > 2.5) return null;
  return {
    scos,
    ssin,
    scale,
    angle: Math.atan2(ssin, scos),
    tx: left.cx - (scos * left.qx - ssin * left.qy),
    ty: left.cy - (ssin * left.qx + scos * left.qy),
  };
}

function solve4(matrix: number[], target: number[]): number[] | null {
  const m = matrix.slice();
  const y = target.slice();
  for (let col = 0; col < 4; col += 1) {
    let pivot = col;
    let best = Math.abs(m[col * 4 + col]);
    for (let row = col + 1; row < 4; row += 1) {
      const value = Math.abs(m[row * 4 + col]);
      if (value > best) {
        best = value;
        pivot = row;
      }
    }
    if (best < 1e-9) return null;
    if (pivot !== col) {
      for (let k = 0; k < 4; k += 1) {
        const swap = m[col * 4 + k];
        m[col * 4 + k] = m[pivot * 4 + k];
        m[pivot * 4 + k] = swap;
      }
      const swap = y[col];
      y[col] = y[pivot];
      y[pivot] = swap;
    }
    const div = m[col * 4 + col];
    for (let k = col; k < 4; k += 1) m[col * 4 + k] /= div;
    y[col] /= div;
    for (let row = 0; row < 4; row += 1) {
      if (row === col) continue;
      const factor = m[row * 4 + col];
      if (factor === 0) continue;
      for (let k = col; k < 4; k += 1) m[row * 4 + k] -= factor * m[col * 4 + k];
      y[row] -= factor * y[col];
    }
  }
  return y;
}

function fitPairs(pairs: readonly PointPair[]): Model | null {
  if (pairs.length < 2) return null;
  const xtx = new Array<number>(16).fill(0);
  const xty = new Array<number>(4).fill(0);
  const add = (row: number[], value: number) => {
    for (let i = 0; i < 4; i += 1) {
      xty[i] += row[i] * value;
      for (let j = 0; j < 4; j += 1) xtx[i * 4 + j] += row[i] * row[j];
    }
  };
  for (const pair of pairs) {
    add([pair.qx, -pair.qy, 1, 0], pair.cx);
    add([pair.qy, pair.qx, 0, 1], pair.cy);
  }
  const solved = solve4(xtx, xty);
  if (!solved) return null;
  const [scos, ssin, tx, ty] = solved;
  const scale = Math.hypot(scos, ssin);
  if (!Number.isFinite(scale) || scale < 0.4 || scale > 2.5) return null;
  return { scos, ssin, scale, angle: Math.atan2(ssin, scos), tx, ty };
}

function inlierCount(model: Model, pairs: readonly PointPair[]): number {
  const { scos, ssin, tx, ty } = model;
  const limit = RANSAC_PX * RANSAC_PX;
  let count = 0;
  for (let i = 0; i < pairs.length; i += 1) {
    const pair = pairs[i];
    const x = scos * pair.qx - ssin * pair.qy + tx - pair.cx;
    const y = ssin * pair.qx + scos * pair.qy + ty - pair.cy;
    if (x * x + y * y <= limit) count += 1;
  }
  return count;
}

function inlierIndexes(model: Model, pairs: readonly PointPair[]): number[] {
  const { scos, ssin, tx, ty } = model;
  const limit = RANSAC_PX * RANSAC_PX;
  const indexes: number[] = [];
  for (let i = 0; i < pairs.length; i += 1) {
    const pair = pairs[i];
    const x = scos * pair.qx - ssin * pair.qy + tx - pair.cx;
    const y = ssin * pair.qx + scos * pair.qy + ty - pair.cy;
    if (x * x + y * y <= limit) indexes.push(i);
  }
  return indexes;
}

function rngOf(pairs: readonly PointPair[]): () => number {
  let seed = 2166136261 ^ pairs.length;
  const mix = (value: number) => {
    seed ^= value | 0;
    seed = Math.imul(seed, 16777619);
  };
  const step = Math.max(1, Math.floor(pairs.length / 8));
  for (let i = 0; i < pairs.length; i += step) {
    mix(Math.round(pairs[i].qx * 10));
    mix(Math.round(pairs[i].qy * 10));
    mix(Math.round(pairs[i].cx * 10));
    mix(Math.round(pairs[i].cy * 10));
  }
  let state = seed >>> 0 || 1;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function similarityFrom(model: Model, inliers: number, pairs: PointPair[]): Similarity {
  return { scale: model.scale, angle: model.angle, tx: model.tx, ty: model.ty, inliers, inlierPairs: pairs };
}

/** The similarity that lines the query points up with the candidate, plus how many agree. */
export function recoverSimilarity(pairs: readonly PointPair[]): Similarity | null {
  if (pairs.length < 3) return null;
  const rng = rngOf(pairs);
  let bestModel: Model | null = null;
  let best: number[] = [];
  const iterations = Math.min(200, Math.max(48, pairs.length * 3));
  for (let attempt = 0; attempt < iterations; attempt += 1) {
    const i = Math.floor(rng() * pairs.length);
    let j = Math.floor(rng() * (pairs.length - 1));
    if (j >= i) j += 1;
    const model = fromTwo(pairs[i], pairs[j]);
    if (!model) continue;
    const count = inlierCount(model, pairs);
    if (count > best.length) {
      best = inlierIndexes(model, pairs);
      bestModel = model;
      if (count >= MATCH_MIN_INLIERS && count > pairs.length * 0.8) break;
    }
  }
  if (!bestModel || best.length < 3) return bestModel ? similarityFrom(bestModel, best.length, best.map((index) => pairs[index])) : null;
  const refit = fitPairs(best.map((index) => pairs[index])) ?? bestModel;
  let refined = inlierIndexes(refit, pairs);
  const finalFit = fitPairs(refined.map((index) => pairs[index])) ?? refit;
  refined = inlierIndexes(finalFit, pairs);
  return similarityFrom(finalFit, refined.length, refined.map((index) => pairs[index]));
}

function pivot(channel: number): number {
  const value = channel / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function labAB(red: number, green: number, blue: number): [number, number] {
  const r = pivot(red);
  const g = pivot(green);
  const b = pivot(blue);
  const x = (r * 0.4124564 + g * 0.3575761 + b * 0.1804375) / 0.95047;
  const y = r * 0.2126729 + g * 0.7151522 + b * 0.072175;
  const z = (r * 0.0193339 + g * 0.119192 + b * 0.9503041) / 1.08883;
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(x);
  const fy = f(y);
  const fz = f(z);
  return [500 * (fx - fy), 200 * (fy - fz)];
}

function gridSample(grid: Uint8Array, width: number, height: number, x: number, y: number): [number, number, number] {
  const gx = (x / width) * COLOR_GRID - 0.5;
  const gy = (y / height) * COLOR_GRID - 0.5;
  const x0 = Math.max(0, Math.min(COLOR_GRID - 1, Math.floor(gx)));
  const y0 = Math.max(0, Math.min(COLOR_GRID - 1, Math.floor(gy)));
  const x1 = Math.min(COLOR_GRID - 1, x0 + 1);
  const y1 = Math.min(COLOR_GRID - 1, y0 + 1);
  const fx = Math.max(0, Math.min(1, gx - Math.floor(gx)));
  const fy = Math.max(0, Math.min(1, gy - Math.floor(gy)));
  const at = (yy: number, xx: number, channel: number) => grid[(yy * COLOR_GRID + xx) * 3 + channel];
  const mix = (channel: number) => {
    const top = at(y0, x0, channel) * (1 - fx) + at(y0, x1, channel) * fx;
    const bottom = at(y1, x0, channel) * (1 - fx) + at(y1, x1, channel) * fx;
    return top * (1 - fy) + bottom * fy;
  };
  return [mix(0), mix(1), mix(2)];
}

/** Average Lab a/b distance over a 4 by 4 grid on the inlier box. Null when the box is too small to trust. */
export function colorDistance(query: PhotoRecord, train: PhotoRecord, pairs: readonly PointPair[]): number | null {
  if (pairs.length < 4) return null;
  let qx0 = Infinity;
  let qy0 = Infinity;
  let qx1 = -Infinity;
  let qy1 = -Infinity;
  let cx0 = Infinity;
  let cy0 = Infinity;
  let cx1 = -Infinity;
  let cy1 = -Infinity;
  for (const pair of pairs) {
    qx0 = Math.min(qx0, pair.qx);
    qy0 = Math.min(qy0, pair.qy);
    qx1 = Math.max(qx1, pair.qx);
    qy1 = Math.max(qy1, pair.qy);
    cx0 = Math.min(cx0, pair.cx);
    cy0 = Math.min(cy0, pair.cy);
    cx1 = Math.max(cx1, pair.cx);
    cy1 = Math.max(cy1, pair.cy);
  }
  if (qx1 - qx0 < MIN_BOX_PX || qy1 - qy0 < MIN_BOX_PX || cx1 - cx0 < MIN_BOX_PX || cy1 - cy0 < MIN_BOX_PX) return null;
  const queryScale = channelScales(query.color);
  const trainScale = channelScales(train.color);
  let total = 0;
  for (let j = 0; j < COLOR_CELLS; j += 1) {
    for (let i = 0; i < COLOR_CELLS; i += 1) {
      const queryColor = gridSample(query.color, query.width, query.height, qx0 + ((qx1 - qx0) * (i + 0.5)) / COLOR_CELLS, qy0 + ((qy1 - qy0) * (j + 0.5)) / COLOR_CELLS);
      const trainColor = gridSample(train.color, train.width, train.height, cx0 + ((cx1 - cx0) * (i + 0.5)) / COLOR_CELLS, cy0 + ((cy1 - cy0) * (j + 0.5)) / COLOR_CELLS);
      const queryLab = labChannels(queryColor[0], queryColor[1], queryColor[2], queryScale);
      const trainLab = labChannels(trainColor[0], trainColor[1], trainColor[2], trainScale);
      total += Math.hypot(queryLab[0] - trainLab[0], queryLab[1] - trainLab[1]);
    }
  }
  return total / (COLOR_CELLS * COLOR_CELLS);
}

/** Skip the outer rim. Slab glare and the plastic edge sit there. */
const COLOR_RIM = 2;

/**
 * Scale each channel of the card's middle so its average is the same.
 * Brightness and a warm or cool cast drop out. A printed color that changes across the card stays.
 */
function channelScales(grid: Uint8Array): [number, number, number] {
  let red = 0;
  let green = 0;
  let blue = 0;
  let count = 0;
  for (let y = COLOR_RIM; y < COLOR_GRID - COLOR_RIM; y += 1) {
    for (let x = COLOR_RIM; x < COLOR_GRID - COLOR_RIM; x += 1) {
      const at = (y * COLOR_GRID + x) * 3;
      red += grid[at];
      green += grid[at + 1];
      blue += grid[at + 2];
      count += 1;
    }
  }
  const scale = (sum: number) => 128 / Math.max(10, count ? sum / count : 128);
  return [scale(red), scale(green), scale(blue)];
}

function labChannels(red: number, green: number, blue: number, scales: [number, number, number]): [number, number] {
  const clamp = (value: number) => Math.max(0, Math.min(255, value));
  return labAB(clamp(red * scales[0]), clamp(green * scales[1]), clamp(blue * scales[2]));
}

/** Which cell the other card's grid uses after a quarter turn. The crop's "up" is not the card's up. */
function turnedIndex(index: number, turn: number): number {
  const x = index % COLOR_GRID;
  const y = Math.floor(index / COLOR_GRID);
  const last = COLOR_GRID - 1;
  if (turn === 1) return x * COLOR_GRID + (last - y);
  if (turn === 2) return (last - y) * COLOR_GRID + (last - x);
  if (turn === 3) return (last - x) * COLOR_GRID + y;
  return index;
}

/**
 * How far the two cropped cards are in color, over the middle of the card, trying each quarter turn.
 * The rim is left out. Brightness and white balance are scaled off. Color never creates a match.
 */
export function cardColorDistance(query: Uint8Array, train: Uint8Array): number | null {
  if (query.length !== COLOR_BYTES || train.length !== COLOR_BYTES) return null;
  const queryScale = channelScales(query);
  const trainScale = channelScales(train);
  let best = Infinity;
  let count = 0;
  for (let y = COLOR_RIM; y < COLOR_GRID - COLOR_RIM; y += 1) {
    for (let x = COLOR_RIM; x < COLOR_GRID - COLOR_RIM; x += 1) count += 1;
  }
  for (let turn = 0; turn < 4; turn += 1) {
    let total = 0;
    for (let y = COLOR_RIM; y < COLOR_GRID - COLOR_RIM; y += 1) {
      for (let x = COLOR_RIM; x < COLOR_GRID - COLOR_RIM; x += 1) {
        const index = y * COLOR_GRID + x;
        const left = labChannels(query[index * 3], query[index * 3 + 1], query[index * 3 + 2], queryScale);
        const rightIndex = turnedIndex(index, turn);
        const right = labChannels(train[rightIndex * 3], train[rightIndex * 3 + 1], train[rightIndex * 3 + 2], trainScale);
        total += Math.hypot(left[0] - right[0], left[1] - right[1]);
      }
    }
    best = Math.min(best, total / count);
  }
  return best;
}

export type PhotoScore = { inliers: number; color: number | null; match: boolean };

export function comparePhotos(query: PhotoRecord, train: PhotoRecord): PhotoScore {
  const matches = ratioMatches(query, train);
  const pairs = matches.map((match) => ({
    qx: query.xs[match.queryIndex],
    qy: query.ys[match.queryIndex],
    cx: train.xs[match.trainIndex],
    cy: train.ys[match.trainIndex],
  }));
  const fit = recoverSimilarity(pairs);
  const inliers = fit?.inliers ?? 0;
  // Color can only refuse a pair that already lined up. Below the line it is not a match.
  if (inliers < MATCH_MIN_INLIERS) return { inliers, color: null, match: false };
  const face = cardColorDistance(query.color, train.color);
  const box = colorDistance(query, train, fit?.inlierPairs ?? []);
  const match = face !== null && face <= COLOR_VETO && (box === null || box <= COLOR_VETO);
  return { inliers, color: face, match };
}
