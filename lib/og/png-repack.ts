import { crc32, deflateSync, inflateSync } from "node:zlib";

/**
 * The image renderer writes loosely packed RGBA PNGs. For a picture with no
 * see-through pixels, this writes the same pixels again as RGB, with PNG row
 * filters and full compression: about a third smaller, nothing lost. Anything
 * else (see-through, another PNG layout, bad bytes) comes back untouched.
 */

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function chunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, "latin1");
  const tail = Buffer.alloc(4);
  tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, tail]);
}

function paeth(left: number, up: number, corner: number): number {
  const p = left + up - corner;
  const pa = Math.abs(p - left);
  const pb = Math.abs(p - up);
  const pc = Math.abs(p - corner);
  return pa <= pb && pa <= pc ? left : pb <= pc ? up : corner;
}

/** The renderer's own layout only: 8-bit RGBA, not interlaced, every row unfiltered or filtered. */
function readRgba(png: Buffer): { width: number; height: number; rgba: Buffer } | null {
  if (png.length < 33 || !png.subarray(0, 8).equals(SIGNATURE)) return null;
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  if (png[24] !== 8 || png[25] !== 6 || png[28] !== 0 || !width || !height) return null;
  const data: Buffer[] = [];
  for (let at = 8; at + 12 <= png.length; ) {
    const length = png.readUInt32BE(at);
    if (at + 12 + length > png.length) return null;
    if (png.toString("latin1", at + 4, at + 8) === "IDAT") data.push(png.subarray(at + 8, at + 8 + length));
    at += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(data));
  const stride = width * 4;
  if (raw.length !== height * (stride + 1)) return null;
  const rgba = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)];
    if (filter > 4) return null;
    const row = y * stride;
    for (let i = 0; i < stride; i += 1) {
      const left = i >= 4 ? rgba[row + i - 4] : 0;
      const up = y > 0 ? rgba[row - stride + i] : 0;
      const corner = y > 0 && i >= 4 ? rgba[row - stride + i - 4] : 0;
      const predicted =
        filter === 0 ? 0 : filter === 1 ? left : filter === 2 ? up : filter === 3 ? (left + up) >> 1 : paeth(left, up, corner);
      rgba[row + i] = (raw[y * (stride + 1) + 1 + i] + predicted) & 255;
    }
  }
  return { width, height, rgba };
}

export function repackOpaquePng(png: Buffer): Buffer {
  try {
    const image = readRgba(png);
    if (!image) return png;
    const { width, height, rgba } = image;
    for (let i = 3; i < rgba.length; i += 4) if (rgba[i] !== 255) return png;
    const stride = width * 3;
    const rgb = Buffer.alloc(height * stride);
    for (let from = 0, to = 0; from < rgba.length; from += 4, to += 3) {
      rgb[to] = rgba[from];
      rgb[to + 1] = rgba[from + 1];
      rgb[to + 2] = rgba[from + 2];
    }
    // Each row keeps the filter that leaves the smallest numbers to compress.
    const out = Buffer.alloc(height * (stride + 1));
    const tries = [0, 1, 2, 3, 4].map(() => Buffer.alloc(stride));
    for (let y = 0; y < height; y += 1) {
      const row = y * stride;
      const sums = [0, 0, 0, 0, 0];
      for (let i = 0; i < stride; i += 1) {
        const value = rgb[row + i];
        const left = i >= 3 ? rgb[row + i - 3] : 0;
        const up = y > 0 ? rgb[row - stride + i] : 0;
        const corner = y > 0 && i >= 3 ? rgb[row - stride + i - 3] : 0;
        const predictions = [0, left, up, (left + up) >> 1, paeth(left, up, corner)];
        for (let filter = 0; filter < 5; filter += 1) {
          const delta = (value - predictions[filter]) & 255;
          tries[filter][i] = delta;
          sums[filter] += delta < 128 ? delta : 256 - delta;
        }
      }
      const pick = sums.indexOf(Math.min(...sums));
      out[y * (stride + 1)] = pick;
      tries[pick].copy(out, y * (stride + 1) + 1);
    }
    const header = Buffer.alloc(13);
    header.writeUInt32BE(width, 0);
    header.writeUInt32BE(height, 4);
    header.set([8, 2, 0, 0, 0], 8);
    const packed = Buffer.concat([
      SIGNATURE,
      chunk("IHDR", header),
      chunk("IDAT", deflateSync(out, { level: 9 })),
      chunk("IEND", Buffer.alloc(0)),
    ]);
    return packed.length < png.length ? packed : png;
  } catch {
    return png;
  }
}
