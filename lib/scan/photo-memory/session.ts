import { isPhotoHash } from "../photo-hash";
import { SESSION_CACHE } from "./constants";
import type { PhotoMemoryWire } from "./wire";

/**
 * The phone keeps the record it just built, keyed by the photo's fingerprint, until the
 * collector confirms. The confirmation screen already posts that fingerprint; the record
 * rides along. A later scan of a different photo does not see it.
 */

const prepared = new Map<string, PhotoMemoryWire>();

export function notePhotoMemory(hash: string, wire: PhotoMemoryWire): void {
  if (!isPhotoHash(hash)) return;
  prepared.delete(hash);
  prepared.set(hash, wire);
  while (prepared.size > SESSION_CACHE) {
    const oldest = prepared.keys().next().value;
    if (oldest === undefined) break;
    prepared.delete(oldest);
  }
}

export function memoryForHash(hash: string): PhotoMemoryWire | null {
  return prepared.get(hash) ?? null;
}

export function clearPhotoMemoryCache(): void {
  prepared.clear();
}
