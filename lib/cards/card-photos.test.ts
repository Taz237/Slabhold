import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  CARD_PHOTO_LABELS,
  CARD_PHOTO_LIMIT_ERROR,
  CARD_PHOTO_MAX_EDGE,
  MAX_CARD_EXTRA_PHOTOS,
  addCardPhoto,
  cardPhotoLabelName,
  cardPhotoStoragePath,
  cardPhotosFull,
  cardPhotosTableMissing,
  isCardPhotoLabel,
  loadCardPhotos,
  removeCardPhoto,
  resetCardPhotosSupport,
  setCardPhotoLabel,
  type CardPhoto,
} from "@/lib/cards/card-photos";

/** Made-up ids. Test data only: no real user or card. */
const USER = "11111111-1111-4111-8111-111111111111";
const CARD = "22222222-2222-4222-8222-222222222222";
const BASE = "https://fixture.supabase.co/storage/v1/object/public/card-photos";
const file = (n: number) => `${BASE}/${USER}/0000000${n}-0000-4000-8000-000000000000.jpg`;
const row = (n: number, position: number, label: string | null = null) => ({
  id: `photo-${n}`,
  card_id: CARD,
  user_id: USER,
  url: file(n),
  label,
  position,
});
const photo = (n: number, position: number): CardPhoto => ({ id: `photo-${n}`, cardId: CARD, url: file(n), label: null, position });

type Reply = { data?: unknown; error?: { code?: string; message?: string } | null };

/** A stand-in for the Supabase client: records what was asked, answers from `replies`. */
function fakeSupabase(replies: { select?: Reply; insert?: Reply; update?: Reply; delete?: Reply; upload?: Reply }) {
  const calls: { op: string; args: unknown[] }[] = [];
  const builder = (op: "select" | "insert" | "update" | "delete") => {
    const reply = { data: null, error: null, ...(replies[op] ?? {}) };
    const chain: Record<string, unknown> = {
      select: () => chain,
      eq: () => chain,
      order: () => chain,
      limit: () => chain,
      single: () => Promise.resolve(reply),
      maybeSingle: () => Promise.resolve(reply),
      then: (resolve: (value: Reply) => unknown) => Promise.resolve(reply).then(resolve),
    };
    return chain;
  };
  const client = {
    from(table: string) {
      return {
        select: (...args: unknown[]) => (calls.push({ op: "select", args: [table, ...args] }), builder("select")),
        insert: (...args: unknown[]) => (calls.push({ op: "insert", args: [table, ...args] }), builder("insert")),
        update: (...args: unknown[]) => (calls.push({ op: "update", args: [table, ...args] }), builder("update")),
        delete: (...args: unknown[]) => (calls.push({ op: "delete", args: [table, ...args] }), builder("delete")),
      };
    },
    storage: {
      from(bucket: string) {
        return {
          upload: async (path: string) => {
            calls.push({ op: "upload", args: [bucket, path] });
            return { error: replies.upload?.error ?? null };
          },
          getPublicUrl: (path: string) => ({ data: { publicUrl: `${BASE}/${path}` } }),
          remove: async (paths: string[]) => {
            calls.push({ op: "remove", args: [bucket, ...paths] });
            return { error: null };
          },
        };
      },
    },
  };
  return { client: client as unknown as SupabaseClient, calls, ops: () => calls.map((call) => call.op) };
}

const JPEG = "data:image/jpeg;base64,/9j/4AAQ";
const MISSING = { code: "PGRST205", message: "Could not find the table 'public.card_photos' in the schema cache" };

describe("extra card photos: the rules", () => {
  it("allows 4 extras and says so in plain words", () => {
    assert.equal(MAX_CARD_EXTRA_PHOTOS, 4);
    assert.equal(CARD_PHOTO_LIMIT_ERROR, "You can add up to 4 more photos.");
    assert.equal(cardPhotosFull(3), false);
    assert.equal(cardPhotosFull(4), true);
  });

  it("names the three labels, and nothing else is a label", () => {
    assert.deepEqual([...CARD_PHOTO_LABELS], ["back", "corners", "other"]);
    assert.deepEqual(CARD_PHOTO_LABELS.map(cardPhotoLabelName), ["Back", "Corners", "Other"]);
    assert.equal(cardPhotoLabelName(null), null);
    assert.equal(isCardPhotoLabel("back"), true);
    assert.equal(isCardPhotoLabel("front"), false);
    assert.equal(isCardPhotoLabel(null), false);
  });

  it("reads close-ups at 1600px, through the same reader as every other photo", () => {
    assert.equal(CARD_PHOTO_MAX_EDGE, 1600);
    const src = readFileSync(join(process.cwd(), "lib/cards/card-photos.ts"), "utf8");
    assert.match(src, /readPhotoFile\(file, CARD_PHOTO_MAX_EDGE/);
    // No image transformations and no new service.
    assert.doesNotMatch(src, /render\/image|transform|next\/image/);
  });
});

describe("extra card photos: loading", () => {
  it("returns a card's extras in position order, labels cleaned", async () => {
    resetCardPhotosSupport();
    const { client } = fakeSupabase({ select: { data: [row(3, 2, "corners"), row(1, 0, "back"), row(2, 1, "sideways")] } });
    const loaded = await loadCardPhotos(client, CARD);
    assert.equal(loaded.available, true);
    assert.deepEqual(loaded.photos.map((p) => p.id), ["photo-1", "photo-2", "photo-3"]);
    assert.deepEqual(loaded.photos.map((p) => p.label), ["back", null, "corners"]);
  });

  it("never shows more than 4, or a photo that is not in card-photos storage", async () => {
    resetCardPhotosSupport();
    const rows = [row(1, 0), row(2, 1), row(3, 2), row(4, 3), row(5, 4), { ...row(6, 5), url: "https://elsewhere.test/x.jpg" }];
    const loaded = await loadCardPhotos(fakeSupabase({ select: { data: rows } }).client, CARD);
    assert.equal(loaded.photos.length, 4);
    const odd = await loadCardPhotos(
      fakeSupabase({ select: { data: [{ ...row(1, 0), url: `${BASE}/${USER}/../x.jpg` }, { ...row(2, 1), url: "javascript:alert(1)" }] } }).client,
      CARD,
    );
    assert.deepEqual(odd.photos, []);
  });

  it("hides the feature, without throwing, while the table is missing", async () => {
    resetCardPhotosSupport();
    assert.equal(cardPhotosTableMissing(MISSING), true);
    assert.equal(cardPhotosTableMissing({ code: "42P01", message: 'relation "public.card_photos" does not exist' }), true);
    assert.equal(cardPhotosTableMissing({ code: "23505", message: "duplicate key" }), false);
    assert.equal(cardPhotosTableMissing(null), false);

    const first = fakeSupabase({ select: { error: MISSING } });
    assert.deepEqual(await loadCardPhotos(first.client, CARD), { available: false, photos: [] });
    // Once known missing, later loads don't ask again.
    const second = fakeSupabase({ select: { data: [row(1, 0)] } });
    assert.deepEqual(await loadCardPhotos(second.client, CARD), { available: false, photos: [] });
    assert.deepEqual(second.calls, []);
    resetCardPhotosSupport();
  });

  it("treats any other failure as no extras, not as a crash", async () => {
    resetCardPhotosSupport();
    const failing = fakeSupabase({ select: { error: { code: "500", message: "boom" } } });
    assert.deepEqual(await loadCardPhotos(failing.client, CARD), { available: true, photos: [] });
    const throwing = { from: () => { throw new Error("offline"); } } as unknown as SupabaseClient;
    assert.deepEqual(await loadCardPhotos(throwing, CARD), { available: true, photos: [] });
  });
});

describe("extra card photos: adding", () => {
  it("refuses a 5th photo with the limit message, before uploading anything", async () => {
    const fake = fakeSupabase({});
    const current = [photo(1, 0), photo(2, 1), photo(3, 2), photo(4, 3)];
    const result = await addCardPhoto(fake.client, { cardId: CARD, userId: USER, dataUrl: JPEG, current });
    assert.equal(result.error, CARD_PHOTO_LIMIT_ERROR);
    assert.equal(result.photo, undefined);
    assert.deepEqual(fake.calls, []);
  });

  it("uploads into the owner's card-photos folder, then saves the row after the last one", async () => {
    const fake = fakeSupabase({ insert: { data: { ...row(9, 6), url: "" } } });
    const result = await addCardPhoto(fake.client, { cardId: CARD, userId: USER, dataUrl: JPEG, current: [photo(1, 0), photo(2, 5)] });
    assert.deepEqual(fake.ops(), ["upload", "insert"]);
    const [bucket, path] = fake.calls[0].args as string[];
    assert.equal(bucket, "card-photos");
    assert.match(path, new RegExp(`^${USER}/[0-9a-f-]{36}\\.jpg$`));
    const [table, values] = fake.calls[1].args as [string, Record<string, unknown>];
    assert.equal(table, "card_photos");
    assert.deepEqual(values, { card_id: CARD, user_id: USER, url: `${BASE}/${path}`, label: null, position: 6 });
    assert.equal(result.error, undefined);
    assert.equal(result.photo?.url, `${BASE}/${path}`);
    assert.equal(result.photo?.position, 6);
  });

  it("shows the limit message when the database refuses the 5th row, and removes the upload", async () => {
    const fake = fakeSupabase({ insert: { error: { code: "23514", message: "A card can have up to 4 extra photos" } } });
    const result = await addCardPhoto(fake.client, { cardId: CARD, userId: USER, dataUrl: JPEG, current: [] });
    assert.equal(result.error, CARD_PHOTO_LIMIT_ERROR);
    assert.deepEqual(fake.ops(), ["upload", "insert", "remove"]);
  });

  it("reports a missing table as missing, and cleans up the file", async () => {
    resetCardPhotosSupport();
    const fake = fakeSupabase({ insert: { error: MISSING } });
    const result = await addCardPhoto(fake.client, { cardId: CARD, userId: USER, dataUrl: JPEG, current: [] });
    assert.equal(result.missing, true);
    assert.ok(result.error);
    assert.deepEqual(fake.ops(), ["upload", "insert", "remove"]);
    resetCardPhotosSupport();
  });

  it("only takes a freshly read photo", async () => {
    const fake = fakeSupabase({});
    const result = await addCardPhoto(fake.client, { cardId: CARD, userId: USER, dataUrl: "https://elsewhere.test/x.jpg", current: [] });
    assert.ok(result.error);
    assert.deepEqual(fake.calls, []);
  });
});

describe("extra card photos: removing and labelling", () => {
  it("deletes the row first, then the file from the owner's folder", async () => {
    const fake = fakeSupabase({});
    const result = await removeCardPhoto(fake.client, photo(1, 0), USER);
    assert.equal(result.error, undefined);
    assert.deepEqual(fake.ops(), ["delete", "remove"]);
    assert.deepEqual(fake.calls[1].args, ["card-photos", `${USER}/00000001-0000-4000-8000-000000000000.jpg`]);
  });

  it("keeps the file when the row could not be deleted", async () => {
    const fake = fakeSupabase({ delete: { error: { code: "42501", message: "denied" } } });
    const result = await removeCardPhoto(fake.client, photo(1, 0), USER);
    assert.ok(result.error);
    assert.deepEqual(fake.ops(), ["delete"]);
  });

  it("never deletes a file outside the owner's own folder", () => {
    assert.equal(cardPhotoStoragePath(file(1), USER), `${USER}/00000001-0000-4000-8000-000000000000.jpg`);
    assert.equal(cardPhotoStoragePath(file(1), "33333333-3333-4333-8333-333333333333"), null);
    assert.equal(cardPhotoStoragePath(`${BASE}/${USER}/../other/x.jpg`, USER), null);
    assert.equal(cardPhotoStoragePath("https://elsewhere.test/x.jpg", USER), null);
  });

  it("saves a label, or clears it", async () => {
    const fake = fakeSupabase({});
    assert.deepEqual(await setCardPhotoLabel(fake.client, "photo-1", "corners"), {});
    assert.deepEqual(await setCardPhotoLabel(fake.client, "photo-1", null), {});
    assert.deepEqual(fake.calls.map((call) => call.args[1]), [{ label: "corners" }, { label: null }]);
  });
});
