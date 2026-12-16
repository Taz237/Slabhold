/**
 * Line the test photos up with the production compare and print the scores.
 *
 *   npx tsx scripts/photo-memory-eval.ts photos.json
 *
 * The JSON stays outside the repo. Each photo is already the thumbnail the phone draws
 * (whole photo, long side THUMB_LONG_SIDE):
 *
 *   { "photos": { "<id>": { "w": 160, "h": 200, "rgb": "<base64 of w*h*3 bytes>" } },
 *     "same_groups": { "<name>": ["<id>", "<id>"] },
 *     "lookalikes": [["<id>", "<id>"]] }
 *
 * First line is the thumbnail size, so the inputs can be made to match.
 */
import { readFileSync } from "node:fs";
import { THUMB_LONG_SIDE } from "@/lib/scan/photo-memory/constants";
import { evaluatePhotoMemory, formatPhotoMemoryReport, type EvalPhoto } from "@/lib/scan/photo-memory/eval";
import { decodeBase64 } from "@/lib/scan/photo-memory/wire";

function photosFrom(value: unknown): { photos: EvalPhoto[]; sameGroups: Record<string, string[]>; lookalikes: [string, string][] } {
  if (!value || typeof value !== "object") throw new Error("expected an object with photos, same_groups, and lookalikes");
  const row = value as Record<string, unknown>;
  if (!row.photos || typeof row.photos !== "object") throw new Error("photos must be an object");
  const photos: EvalPhoto[] = [];
  for (const [id, item] of Object.entries(row.photos as Record<string, unknown>)) {
    if (!item || typeof item !== "object") continue;
    const photo = item as Record<string, unknown>;
    const rgb = typeof photo.rgb === "string" ? decodeBase64(photo.rgb.replace(/\s/g, ""), 2_000_000) : null;
    if (typeof photo.w !== "number" || typeof photo.h !== "number" || !rgb) continue;
    photos.push({ id, w: photo.w, h: photo.h, rgb });
  }
  const sameGroups: Record<string, string[]> = {};
  if (row.same_groups && typeof row.same_groups === "object") {
    for (const [name, ids] of Object.entries(row.same_groups as Record<string, unknown>)) {
      if (Array.isArray(ids)) sameGroups[name] = ids.filter((id): id is string => typeof id === "string");
    }
  }
  const lookalikes: [string, string][] = [];
  if (Array.isArray(row.lookalikes)) {
    for (const pair of row.lookalikes) {
      if (Array.isArray(pair) && typeof pair[0] === "string" && typeof pair[1] === "string") lookalikes.push([pair[0], pair[1]]);
    }
  }
  return { photos, sameGroups, lookalikes };
}

const file = process.argv[2];
if (!file) {
  console.log(`THUMB_LONG_SIDE=${THUMB_LONG_SIDE}`);
  console.error("usage: npx tsx scripts/photo-memory-eval.ts <path-to-json>");
  process.exit(1);
}

try {
  const input = photosFrom(JSON.parse(readFileSync(file, "utf8")));
  console.log(formatPhotoMemoryReport(evaluatePhotoMemory(input)).trimEnd());
} catch (error) {
  console.log(`THUMB_LONG_SIDE=${THUMB_LONG_SIDE}`);
  console.error(error instanceof Error ? error.message : "could not read the photo file");
  process.exit(1);
}
