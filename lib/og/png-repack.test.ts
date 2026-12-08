import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { crc32, deflateSync, inflateSync } from "node:zlib";
import { repackOpaquePng } from "./png-repack";

function chunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, "latin1");
  const tail = Buffer.alloc(4);
  tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, tail]);
}

/** An unfiltered 8-bit RGBA PNG, as the image renderer writes them. */
function rgbaPng(width: number, height: number, pixel: (x: number, y: number) => [number, number, number, number]): Buffer {
  const raw = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) raw.set(pixel(x, y), y * (1 + width * 4) + 1 + x * 4);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw, { level: 1 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** Decode an 8-bit RGB PNG back to its pixels. */
function rgbPixels(png: Buffer): { width: number; height: number; colorType: number; pixels: Buffer } {
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  const parts: Buffer[] = [];
  for (let at = 8; at < png.length; ) {
    const length = png.readUInt32BE(at);
    if (png.toString("latin1", at + 4, at + 8) === "IDAT") parts.push(png.subarray(at + 8, at + 8 + length));
    at += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(parts));
  const stride = width * 3;
  const pixels = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)];
    for (let i = 0; i < stride; i += 1) {
      const left = i >= 3 ? pixels[y * stride + i - 3] : 0;
      const up = y > 0 ? pixels[(y - 1) * stride + i] : 0;
      const corner = y > 0 && i >= 3 ? pixels[(y - 1) * stride + i - 3] : 0;
      const p = left + up - corner;
      const [pa, pb, pc] = [Math.abs(p - left), Math.abs(p - up), Math.abs(p - corner)];
      const paeth = pa <= pb && pa <= pc ? left : pb <= pc ? up : corner;
      const predicted = [0, left, up, (left + up) >> 1, paeth][filter];
      pixels[y * stride + i] = (raw[y * (stride + 1) + 1 + i] + predicted) & 255;
    }
  }
  return { width, height, colorType: png[25], pixels };
}

const photo = (x: number, y: number): [number, number, number, number] => [(x * 7 + y * 3) & 255, (x * x + y) & 255, (x ^ (y * 5)) & 255, 255];

describe("repackOpaquePng", () => {
  it("writes a smaller RGB PNG with exactly the same pixels", () => {
    const source = rgbaPng(64, 48, photo);
    const packed = repackOpaquePng(source);
    assert.ok(packed.length < source.length, `${packed.length} < ${source.length}`);
    const decoded = rgbPixels(packed);
    assert.deepEqual([decoded.width, decoded.height, decoded.colorType], [64, 48, 2]);
    for (let y = 0; y < 48; y += 1) {
      for (let x = 0; x < 64; x += 1) {
        const at = (y * 64 + x) * 3;
        assert.deepEqual([...decoded.pixels.subarray(at, at + 3)], photo(x, y).slice(0, 3), `${x},${y}`);
      }
    }
  });

  it("returns the same bytes for a see-through image or anything it can't read", () => {
    const glass = rgbaPng(8, 8, (x, y) => [x, y, 0, x === 3 ? 128 : 255]);
    assert.equal(repackOpaquePng(glass), glass);
    const junk = Buffer.from("not a png at all, just some words in a row");
    assert.equal(repackOpaquePng(junk), junk);
    const cut = rgbaPng(8, 8, photo).subarray(0, 60);
    assert.equal(repackOpaquePng(cut), cut);
  });
});
