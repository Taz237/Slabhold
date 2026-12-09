import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { smallAvatarUrl } from "@/lib/social/avatar-small";
import { UPLOAD_CACHE_SECONDS, uploadAvatar, uploadMedia } from "./media";

type Upload = { bucket: string; path: string; options: Record<string, unknown> };

const STORE = "https://store.test/storage/v1/object/public";

/** A stand-in Storage client that records what each upload asks for. `refuse` fails matching paths. */
function fakeStorage(refuse: (path: string) => boolean = () => false) {
  const uploads: Upload[] = [];
  const removed: string[] = [];
  const supabase = {
    storage: {
      from: (bucket: string) => ({
        upload: async (path: string, _bytes: Uint8Array, options: Record<string, unknown>) => {
          if (refuse(path)) return { error: { message: "refused" } };
          uploads.push({ bucket, path, options });
          return { error: null };
        },
        remove: async (paths: string[]) => {
          removed.push(...paths);
          return { error: null };
        },
        getPublicUrl: (path: string) => ({ data: { publicUrl: `${STORE}/${bucket}/${path}` } }),
      }),
    },
  } as unknown as SupabaseClient;
  return { supabase, uploads, removed };
}

const PIXEL = "data:image/jpeg;base64,/9j/4AAQ";

describe("uploadMedia", () => {
  it("asks the store to let browsers keep an uploaded photo for a year", async () => {
    const { supabase, uploads } = fakeStorage();
    const result = await uploadMedia(supabase, "avatars", "user-1", PIXEL);
    assert.equal(uploads.length, 1);
    assert.equal(UPLOAD_CACHE_SECONDS, 60 * 60 * 24 * 365);
    assert.equal(uploads[0].options.cacheControl, String(UPLOAD_CACHE_SECONDS));
    assert.ok(result.url?.startsWith(`${STORE}/avatars/user-1/`));
  });

  it("gives every upload a new path and never overwrites, so the long cache is safe", async () => {
    const { supabase, uploads } = fakeStorage();
    await uploadMedia(supabase, "card-photos", "user-1", PIXEL);
    await uploadMedia(supabase, "card-photos", "user-1", PIXEL);
    assert.notEqual(uploads[0].path, uploads[1].path);
    assert.ok(uploads.every((upload) => upload.options.upsert === false));
  });

  it("leaves a hosted url alone and uploads nothing", async () => {
    const { supabase, uploads } = fakeStorage();
    const result = await uploadMedia(supabase, "avatars", "user-1", "https://store.test/avatars/a.jpg");
    assert.deepEqual(result, { url: "https://store.test/avatars/a.jpg" });
    assert.equal(uploads.length, 0);
  });
});

const SMALL = "data:image/jpeg;base64,/9j/4AAR";
const shrink = async () => SMALL;

describe("uploadAvatar", () => {
  it("stores a small copy where the full picture's url leads, with the same year-long cache", async () => {
    const { supabase, uploads } = fakeStorage();
    const result = await uploadAvatar(supabase, "user-1", PIXEL, shrink);
    assert.equal(uploads.length, 2);
    assert.ok(uploads.every((upload) => upload.bucket === "avatars" && upload.path.startsWith("user-1/")));
    assert.ok(uploads.every((upload) => upload.options.cacheControl === String(UPLOAD_CACHE_SECONDS)));
    assert.ok(uploads.every((upload) => upload.options.upsert === false));
    const [small, full] = uploads;
    assert.equal(result.url, `${STORE}/avatars/${full.path}`);
    assert.equal(result.createdPath, full.path);
    assert.equal(smallAvatarUrl(result.url), `${STORE}/avatars/${small.path}`);
    assert.equal(small.options.contentType, "image/jpeg");
  });

  it("saves the avatar the plain way when no small copy can be made", async () => {
    for (const failing of [async () => null, async () => Promise.reject(new Error("no canvas"))]) {
      const { supabase, uploads } = fakeStorage();
      const result = await uploadAvatar(supabase, "user-1", PIXEL, failing);
      assert.equal(uploads.length, 1);
      assert.equal(smallAvatarUrl(result.url), null);
      assert.equal(result.error, undefined);
    }
  });

  it("saves the avatar the plain way when the small copy won't store", async () => {
    const { supabase, uploads } = fakeStorage((path) => path.endsWith("-small.jpg"));
    const result = await uploadAvatar(supabase, "user-1", PIXEL, shrink);
    assert.equal(uploads.length, 1);
    assert.ok(result.url);
    assert.equal(smallAvatarUrl(result.url), null);
  });

  it("reports the error and cleans up the small copy when the full picture won't store", async () => {
    const { supabase, uploads, removed } = fakeStorage((path) => path.includes("-full"));
    const result = await uploadAvatar(supabase, "user-1", PIXEL, shrink);
    assert.deepEqual(result, { url: null, error: "refused" });
    assert.deepEqual(removed, uploads.map((upload) => upload.path));
  });

  it("leaves a hosted url alone, and null clears the avatar, without making a copy", async () => {
    const { supabase, uploads } = fakeStorage();
    const hosted = `${STORE}/avatars/user-1/old.jpg`;
    assert.deepEqual(await uploadAvatar(supabase, "user-1", hosted, shrink), { url: hosted });
    assert.deepEqual(await uploadAvatar(supabase, "user-1", null, shrink), { url: null });
    assert.equal(uploads.length, 0);
  });
});
