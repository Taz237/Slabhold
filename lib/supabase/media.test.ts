import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { UPLOAD_CACHE_SECONDS, uploadMedia } from "./media";

type Upload = { bucket: string; path: string; options: Record<string, unknown> };

/** A stand-in Storage client that records what each upload asks for. */
function fakeStorage() {
  const uploads: Upload[] = [];
  const supabase = {
    storage: {
      from: (bucket: string) => ({
        upload: async (path: string, _bytes: Uint8Array, options: Record<string, unknown>) => {
          uploads.push({ bucket, path, options });
          return { error: null };
        },
        getPublicUrl: (path: string) => ({ data: { publicUrl: `https://store.test/${bucket}/${path}` } }),
      }),
    },
  } as unknown as SupabaseClient;
  return { supabase, uploads };
}

const PIXEL = "data:image/jpeg;base64,/9j/4AAQ";

describe("uploadMedia", () => {
  it("asks the store to let browsers keep an uploaded photo for a year", async () => {
    const { supabase, uploads } = fakeStorage();
    const result = await uploadMedia(supabase, "avatars", "user-1", PIXEL);
    assert.equal(uploads.length, 1);
    assert.equal(UPLOAD_CACHE_SECONDS, 60 * 60 * 24 * 365);
    assert.equal(uploads[0].options.cacheControl, String(UPLOAD_CACHE_SECONDS));
    assert.ok(result.url?.startsWith("https://store.test/avatars/user-1/"));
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
