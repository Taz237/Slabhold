import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { AVATAR_SMALL_PX, smallAvatarUrl } from "@/lib/social/avatar-sizes";
import { uploadAvatar } from "./avatar-upload";

type Upload = { bucket: string; path: string; bytes: number; options: Record<string, unknown> };

function fakeStorage(failOn?: (path: string) => boolean) {
  const uploads: Upload[] = [];
  const removed: string[] = [];
  const supabase = {
    storage: {
      from: (bucket: string) => ({
        upload: async (path: string, bytes: Uint8Array, options: Record<string, unknown>) => {
          if (failOn?.(path)) return { error: { message: "Upload failed." } };
          uploads.push({ bucket, path, bytes: bytes.length, options });
          return { error: null };
        },
        remove: async (paths: string[]) => {
          removed.push(...paths);
          return { error: null };
        },
        getPublicUrl: (path: string) => ({ data: { publicUrl: `https://store.test/storage/v1/object/public/${bucket}/${path}` } }),
      }),
    },
  } as unknown as SupabaseClient;
  return { supabase, uploads, removed };
}

const FULL = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ";
const SMALL = "data:image/jpeg;base64,/9j/4AAQ";
const shrink = async (value: string, size: number) => {
  assert.equal(value, FULL);
  assert.equal(size, AVATAR_SMALL_PX);
  return SMALL;
};

describe("uploadAvatar", () => {
  it("stores a small copy beside the full photo, under names that pair up", async () => {
    const { supabase, uploads } = fakeStorage();
    const result = await uploadAvatar(supabase, "user-1", FULL, shrink);
    assert.equal(uploads.length, 2);
    assert.ok(uploads.every((upload) => upload.bucket === "avatars" && upload.path.startsWith("user-1/")));
    const full = uploads.find((upload) => upload.path.endsWith("-480.jpg"));
    const small = uploads.find((upload) => upload.path.endsWith(`-${AVATAR_SMALL_PX}.jpg`));
    assert.ok(full && small);
    assert.ok(small.bytes < full.bytes);
    assert.ok(result.url?.endsWith(full.path));
    assert.ok(smallAvatarUrl(result.url)?.endsWith(small.path));
    // The same year-long cache and no overwrite as every other upload.
    assert.ok(uploads.every((upload) => upload.options.cacheControl === "31536000" && upload.options.upsert === false));
  });

  it("when the small copy can't be made, saves the photo the old way with no pair", async () => {
    const { supabase, uploads } = fakeStorage();
    const result = await uploadAvatar(supabase, "user-1", FULL, async () => null);
    assert.equal(uploads.length, 1);
    assert.ok(result.url);
    assert.equal(smallAvatarUrl(result.url), null);
  });

  it("when the small copy won't upload, saves the photo the old way with no pair", async () => {
    const { supabase, uploads } = fakeStorage((path) => path.endsWith(`-${AVATAR_SMALL_PX}.jpg`));
    const result = await uploadAvatar(supabase, "user-1", FULL, shrink);
    assert.equal(uploads.length, 1);
    assert.equal(result.error, undefined);
    assert.equal(smallAvatarUrl(result.url), null);
  });

  it("when the full photo won't upload, reports it and removes the small copy", async () => {
    const { supabase, removed } = fakeStorage((path) => path.endsWith("-480.jpg"));
    const result = await uploadAvatar(supabase, "user-1", FULL, shrink);
    assert.equal(result.url, null);
    assert.equal(result.error, "Upload failed.");
    assert.equal(removed.length, 1);
    assert.ok(removed[0].endsWith(`-${AVATAR_SMALL_PX}.jpg`));
  });

  it("an avatar that isn't new uploads nothing, and removing it clears it", async () => {
    const { supabase, uploads } = fakeStorage();
    const kept = "https://store.test/storage/v1/object/public/avatars/user-1/a.jpg";
    assert.deepEqual(await uploadAvatar(supabase, "user-1", kept, shrink), { url: kept });
    assert.deepEqual(await uploadAvatar(supabase, "user-1", null, shrink), { url: null });
    assert.equal(uploads.length, 0);
  });
});
