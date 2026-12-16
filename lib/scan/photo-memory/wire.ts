import { FEATURE_VERSION } from "./constants";
import { packPhotoRecord, unpackPhotoRecord, type PhotoRecord } from "./features";

/** What the phone sends and the confirmation stores. Base64, not the photo. */
export type PhotoMemoryWire = {
  version: 1;
  features: string;
  color: string;
};

const MAGIC = [0x53, 0x48, 0x50, 0x4d];

export function encodeBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

export function decodeBase64(value: string, maxChars = 12_000): Uint8Array | null {
  if (value.length === 0 || value.length > maxChars) return null;
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return null;
  const padded = value.length % 4 === 0 ? value : value + "=".repeat(4 - (value.length % 4));
  try {
    const binary = atob(padded);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

export function wireFromRecord(record: PhotoRecord): PhotoMemoryWire {
  return { version: FEATURE_VERSION, features: encodeBase64(packPhotoRecord(record)), color: encodeBase64(record.color) };
}

export function recordFromWire(wire: PhotoMemoryWire): PhotoRecord | null {
  const features = decodeBase64(wire.features);
  const color = decodeBase64(wire.color, 2_000);
  if (!features || !color) return null;
  return unpackPhotoRecord(features, color);
}

/** A request field. Null unless it is exactly a version-1 record. */
export function photoMemoryWireFrom(value: unknown): PhotoMemoryWire | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  if (row.version !== FEATURE_VERSION) return null;
  if (typeof row.features !== "string" || typeof row.color !== "string") return null;
  const record = recordFromWire({ version: FEATURE_VERSION, features: row.features, color: row.color });
  if (!record) return null;
  return wireFromRecord(record);
}

/** The JPEG comment payload: magic, version, feature length, features, color. */
export function jpegPayload(record: PhotoRecord): Uint8Array {
  const features = packPhotoRecord(record);
  const out = new Uint8Array(7 + features.length + record.color.length);
  out.set(MAGIC, 0);
  out[4] = FEATURE_VERSION;
  out[5] = features.length >> 8;
  out[6] = features.length & 255;
  out.set(features, 7);
  out.set(record.color, 7 + features.length);
  return out;
}

function sosIndex(jpeg: Uint8Array): number {
  if (jpeg.length < 4 || jpeg[0] !== 0xff || jpeg[1] !== 0xd8) return -1;
  let i = 2;
  while (i + 1 < jpeg.length) {
    if (jpeg[i] !== 0xff) return -1;
    while (i < jpeg.length && jpeg[i] === 0xff) i += 1;
    if (i >= jpeg.length) return -1;
    const marker = jpeg[i];
    const markerAt = i - 1;
    i += 1;
    if (marker === 0xd9) return -1;
    if (marker === 0xda) return markerAt;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (i + 1 >= jpeg.length) return -1;
    const length = (jpeg[i] << 8) | jpeg[i + 1];
    if (length < 2 || i + length > jpeg.length) return -1;
    i += length;
  }
  return -1;
}

/** Insert the record as a JPEG comment ahead of the image data. The original bytes come back unchanged when it cannot. */
export function embedPhotoMemory(jpeg: Uint8Array, payload: Uint8Array): Uint8Array {
  const sos = sosIndex(jpeg);
  if (sos < 0 || payload.length + 2 > 65535) return jpeg;
  const segment = new Uint8Array(4 + payload.length);
  segment[0] = 0xff;
  segment[1] = 0xfe;
  const length = payload.length + 2;
  segment[2] = length >> 8;
  segment[3] = length & 255;
  segment.set(payload, 4);
  const out = new Uint8Array(jpeg.length + segment.length);
  out.set(jpeg.subarray(0, sos), 0);
  out.set(segment, sos);
  out.set(jpeg.subarray(sos), sos + segment.length);
  return out;
}

function payloadFromComment(comment: Uint8Array): PhotoMemoryWire | null {
  if (comment.length < 7 + 32) return null;
  if (comment[0] !== MAGIC[0] || comment[1] !== MAGIC[1] || comment[2] !== MAGIC[2] || comment[3] !== MAGIC[3]) return null;
  if (comment[4] !== FEATURE_VERSION) return null;
  const length = (comment[5] << 8) | comment[6];
  if (length < 32 || 7 + length > comment.length) return null;
  const features = comment.subarray(7, 7 + length);
  const color = comment.subarray(7 + length);
  const record = unpackPhotoRecord(features, color);
  if (!record) return null;
  return { version: FEATURE_VERSION, features: encodeBase64(features), color: encodeBase64(color) };
}

/**
 * The JPEG with our comment taken back out. Null when there is no comment, so the caller keeps
 * the original bytes. The picture-match service must see the photo exactly as the phone drew it.
 */
export function jpegWithoutPhotoMemory(jpeg: Uint8Array): Uint8Array | null {
  if (jpeg.length < 4 || jpeg[0] !== 0xff || jpeg[1] !== 0xd8) return null;
  let i = 2;
  while (i + 4 < jpeg.length) {
    if (jpeg[i] !== 0xff) return null;
    const start = i;
    while (i < jpeg.length && jpeg[i] === 0xff) i += 1;
    if (i >= jpeg.length) return null;
    const marker = jpeg[i];
    i += 1;
    if (marker === 0xd9 || marker === 0xda) return null;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (i + 1 >= jpeg.length) return null;
    const length = (jpeg[i] << 8) | jpeg[i + 1];
    if (length < 2 || i + length > jpeg.length) return null;
    if (marker === 0xfe && payloadFromComment(jpeg.subarray(i + 2, i + length))) {
      const out = new Uint8Array(jpeg.length - (i + length - start));
      out.set(jpeg.subarray(0, start), 0);
      out.set(jpeg.subarray(i + length), start);
      return out;
    }
    i += length;
  }
  return null;
}

/** The record tucked into the JPEG the phone already uploads. Null when there isn't one. */
export function readPhotoMemory(jpeg: Uint8Array): PhotoMemoryWire | null {
  if (jpeg.length < 4 || jpeg[0] !== 0xff || jpeg[1] !== 0xd8) return null;
  let i = 2;
  while (i + 4 < jpeg.length) {
    if (jpeg[i] !== 0xff) return null;
    while (i < jpeg.length && jpeg[i] === 0xff) i += 1;
    if (i >= jpeg.length) return null;
    const marker = jpeg[i];
    i += 1;
    if (marker === 0xd9 || marker === 0xda) return null;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (i + 1 >= jpeg.length) return null;
    const length = (jpeg[i] << 8) | jpeg[i + 1];
    if (length < 2 || i + length > jpeg.length) return null;
    if (marker === 0xfe) {
      const found = payloadFromComment(jpeg.subarray(i + 2, i + length));
      if (found) return found;
    }
    i += length;
  }
  return null;
}

/** Postgres bytea hex, the form the API accepts. */
export function byteaHex(bytes: Uint8Array): string {
  let hex = "\\x";
  for (let i = 0; i < bytes.length; i += 1) hex += bytes[i].toString(16).padStart(2, "0");
  return hex;
}

/** A bytea value as it comes back: `\x` hex, base64, or raw bytes. */
export function bytesFromUnknown(value: unknown): Uint8Array | null {
  if (value instanceof Uint8Array) return value;
  if (typeof value !== "string" || value.length === 0 || value.length > 2_000_000) return null;
  if (value.startsWith("\\x") || value.startsWith("\\X")) {
    const hex = value.slice(2);
    if (hex.length % 2 !== 0 || hex.length > 20_000) return null;
    const out = new Uint8Array(hex.length / 2);
    for (let i = 0; i < out.length; i += 1) {
      const byte = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
      if (Number.isNaN(byte)) return null;
      out[i] = byte;
    }
    return out;
  }
  return decodeBase64(value, 2_000_000);
}
